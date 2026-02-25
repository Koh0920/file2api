export interface ResourceEntry {
  name: string;
  description?: string;
  primary_key: string;
  r2_key: string;
  item_count: number;
  schema_hash: string;
}

export interface FileEntry {
  file_id: string;
  r2_key: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  public: boolean;
  sha256: string;
  uploaded_at: string;
}

export interface TenantManifest {
  tenant_id: string;
  updated_at: string;
  public?: boolean;
  llms_url?: string;
  base_url?: string;
  openapi_url?: string;
  index_status?: "not_public" | "pending" | "indexed" | "failed";
  index_updated_at?: string | null;
  resources: ResourceEntry[];
  files?: FileEntry[];
}

export interface TenantSearchDoc {
  tenant_id: string;
  tenant_name: string;
  llms_url: string;
  base_url: string;
  openapi_url: string;
  summary: string;
  updated_at: string;
  public: boolean;
}

interface AiBinding {
  run(model: string, input: unknown): Promise<unknown>;
}

interface VectorizeBinding {
  upsert(vectors: Array<{ id: string; values: number[]; metadata?: Record<string, unknown> }>): Promise<unknown>;
  query(
    vector: number[],
    options: { topK: number; returnMetadata?: "none" | "indexed" | "all"; returnValues?: boolean },
  ): Promise<{ matches?: unknown[] }>;
  deleteByIds(ids: string[]): Promise<unknown>;
}

interface SearchResultItem {
  tenant_id: string;
  llms_url: string;
  base_url: string;
  openapi_url: string;
  score: number;
}

export interface Env {
  DBNEXUS_KV: KVNamespace;
  DBNEXUS_DATA: R2Bucket;
  RATE_LIMIT_KV: KVNamespace;
  AI: AiBinding;
  VECTORIZE: VectorizeBinding;
  INDEX_ADMIN_TOKEN?: string;
  RATE_LIMIT_MAX?: string;
  RATE_LIMIT_WINDOW_SEC?: string;
  SEARCH_MIN_SCORE?: string;
  SEARCH_DEFAULT_LIMIT?: string;
}

interface ErrorPayload {
  error: {
    code: string;
    message: string;
    request_id: string;
  };
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-index-admin-token",
};

const EMBEDDING_MODEL = "@hf/sentence-transformers/paraphrase-multilingual-minilm-l12-v2";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestId = makeRequestId(request);

    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }));
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const parts = path.split("/").filter(Boolean);

    if (request.method === "POST" && path === "/internal/index/upsert") {
      try {
        return await handleInternalUpsert(request, env, requestId);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unexpected error";
        return jsonError(500, "internal_error", message, requestId);
      }
    }
    if (request.method === "POST" && path === "/internal/index/delete") {
      try {
        return await handleInternalDelete(request, env, requestId);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unexpected error";
        return jsonError(500, "internal_error", message, requestId);
      }
    }

    if (request.method !== "GET") {
      return jsonError(405, "method_not_allowed", "Only GET/POST are supported", requestId);
    }

    if (parts[0] !== "v1") {
      return jsonError(404, "not_found", "Route not found", requestId);
    }

    if (parts.length === 2 && parts[1] === "search") {
      const rl = await enforceRateLimit(request, env, "_search", requestId);
      if (rl) return rl;
      try {
        return await serveSearch(url, env, requestId);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unexpected error";
        return jsonError(500, "internal_error", message, requestId);
      }
    }

    if (parts.length < 3) {
      return jsonError(404, "not_found", "Route not found", requestId);
    }

    const tenant = parts[1];
    const rateLimited = await enforceRateLimit(request, env, tenant, requestId);
    if (rateLimited) {
      return rateLimited;
    }

    try {
      if (parts.length === 3 && parts[2] === "openapi.json") {
        return await serveOpenApi(tenant, env, requestId);
      }

      if (parts.length === 3 && parts[2] === "llms.txt") {
        return await serveLlms(tenant, env, requestId);
      }

      if (parts.length === 4 && parts[2] === "files") {
        const fileId = decodeURIComponent(parts[3]);
        return await serveFile(tenant, fileId, env, requestId);
      }

      if (parts.length === 3) {
        return await serveList(tenant, parts[2], url, env, requestId);
      }

      if (parts.length === 4) {
        const id = decodeURIComponent(parts[3]);
        return await serveDetail(tenant, parts[2], id, env, requestId);
      }

      return jsonError(404, "not_found", "Route not found", requestId);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unexpected error";
      return jsonError(500, "internal_error", message, requestId);
    }
  },
} satisfies ExportedHandler<Env>;

async function serveOpenApi(tenant: string, env: Env, requestId: string): Promise<Response> {
  const specText = await env.DBNEXUS_KV.get(`tenant:${tenant}:spec`);
  if (!specText) {
    return jsonError(404, "spec_not_found", "OpenAPI spec not found for tenant", requestId);
  }

  return withCors(
    new Response(specText, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
      },
    }),
  );
}

async function serveLlms(tenant: string, env: Env, requestId: string): Promise<Response> {
  const llmsText = await env.DBNEXUS_KV.get(`tenant:${tenant}:llms`);
  if (!llmsText) {
    return jsonError(404, "llms_not_found", "llms.txt not found for tenant", requestId);
  }

  return withCors(
    new Response(llmsText, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
      },
    }),
  );
}

async function serveList(
  tenant: string,
  resource: string,
  url: URL,
  env: Env,
  requestId: string,
): Promise<Response> {
  const manifest = await loadManifest(tenant, env, requestId);
  if (!manifest) {
    return jsonError(404, "manifest_not_found", "Tenant manifest not found", requestId);
  }

  const resourceEntry = manifest.resources.find((item) => item.name === resource);
  if (!resourceEntry) {
    return jsonError(404, "resource_not_found", "Resource not found", requestId);
  }

  const limit = parseIntParam(url.searchParams.get("limit"), 20, 1, 100, "limit", requestId);
  if (limit instanceof Response) return limit;

  const offset = parseIntParam(url.searchParams.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER, "offset", requestId);
  if (offset instanceof Response) return offset;

  const data = await loadResourceItems(resourceEntry.r2_key, env, requestId);
  if (data instanceof Response) return data;

  const sliced = data.slice(offset, offset + limit);
  return withCors(
    Response.json(sliced, {
      status: 200,
    }),
  );
}

async function serveDetail(
  tenant: string,
  resource: string,
  id: string,
  env: Env,
  requestId: string,
): Promise<Response> {
  const manifest = await loadManifest(tenant, env, requestId);
  if (!manifest) {
    return jsonError(404, "manifest_not_found", "Tenant manifest not found", requestId);
  }

  const resourceEntry = manifest.resources.find((item) => item.name === resource);
  if (!resourceEntry) {
    return jsonError(404, "resource_not_found", "Resource not found", requestId);
  }

  const data = await loadResourceItems(resourceEntry.r2_key, env, requestId);
  if (data instanceof Response) return data;

  const found = data.find((item) => String(item[resourceEntry.primary_key]) === id);
  if (!found) {
    return jsonError(404, "item_not_found", "Item not found", requestId);
  }

  return withCors(
    Response.json(found, {
      status: 200,
    }),
  );
}

async function serveFile(tenant: string, fileId: string, env: Env, requestId: string): Promise<Response> {
  const manifest = await loadManifest(tenant, env, requestId);
  if (!manifest) {
    return jsonError(404, "not_found", "Route not found", requestId);
  }

  if (!manifest.public) {
    return jsonError(404, "not_found", "Route not found", requestId);
  }

  const file = (manifest.files || []).find((item) => item.file_id === fileId);
  if (!file || !file.public) {
    return jsonError(404, "not_found", "Route not found", requestId);
  }

  const object = await env.DBNEXUS_DATA.get(file.r2_key);
  if (!object || !object.body) {
    return jsonError(404, "not_found", "Route not found", requestId);
  }

  const headers = new Headers();
  headers.set("Content-Type", file.content_type || "application/octet-stream");
  headers.set("Content-Length", String(object.size));
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=300");
  headers.set("Content-Disposition", `inline; filename=\"${safeContentDispositionFilename(file.filename)}\"`);

  return withCors(
    new Response(object.body, {
      status: 200,
      headers,
    }),
  );
}

async function serveSearch(url: URL, env: Env, requestId: string): Promise<Response> {
  const q = (url.searchParams.get("q") || "").trim();
  if (q.length < 2) {
    return jsonError(400, "invalid_query", "q must be at least 2 characters", requestId);
  }

  const defaultLimit = safeInt(env.SEARCH_DEFAULT_LIMIT, 8);
  const limit = parseIntParam(url.searchParams.get("limit"), defaultLimit, 1, 20, "limit", requestId);
  if (limit instanceof Response) return limit;

  const minScore = safeFloat(env.SEARCH_MIN_SCORE, 0.35);
  const queryVector = await embedText(q, env);

  const topK = Math.min(Math.max(limit * 4, 8), 100);
  const queried = await env.VECTORIZE.query(queryVector, {
    topK,
    returnMetadata: "indexed",
    returnValues: false,
  });

  const matches = Array.isArray((queried as { matches?: unknown[] }).matches)
    ? ((queried as { matches: unknown[] }).matches as Array<{ id: string; score: number }>)
    : [];

  const results: SearchResultItem[] = [];
  for (const match of matches) {
    if (typeof match?.id !== "string" || typeof match?.score !== "number") {
      continue;
    }
    if (match.score < minScore) {
      continue;
    }

    const tenantId = tenantIdFromVectorId(match.id);
    const searchDoc = await env.DBNEXUS_KV.get<TenantSearchDoc>(`tenant:${tenantId}:search_doc`, "json");
    if (!searchDoc || !searchDoc.public) {
      continue;
    }

    results.push({
      tenant_id: searchDoc.tenant_id,
      llms_url: searchDoc.llms_url,
      base_url: searchDoc.base_url,
      openapi_url: searchDoc.openapi_url,
      score: match.score,
    });

    if (results.length >= limit) {
      break;
    }
  }

  return withCors(
    Response.json(
      {
        query: q,
        total: results.length,
        results,
      },
      {
        status: 200,
      },
    ),
  );
}

async function handleInternalUpsert(request: Request, env: Env, requestId: string): Promise<Response> {
  const auth = authorizeInternal(request, env);
  if (auth) return auth;

  const body = await parseJsonBody(request, requestId);
  if (body instanceof Response) return body;

  const tenantId = typeof body.tenant_id === "string" ? body.tenant_id.trim() : "";
  const llmsText = typeof body.llms_text === "string" ? body.llms_text : "";
  const searchDoc = body.search_doc as Partial<TenantSearchDoc> | undefined;

  if (!tenantId || !llmsText || !searchDoc || typeof searchDoc !== "object") {
    return jsonError(400, "invalid_payload", "tenant_id, llms_text, search_doc are required", requestId);
  }

  const vector = await embedText(llmsText, env);
  const vectorId = `tenant:${tenantId}`;
  await env.VECTORIZE.upsert([
    {
      id: vectorId,
      values: vector,
      metadata: {
        tenant_id: tenantId,
        public: Boolean(searchDoc.public),
        updated_at: searchDoc.updated_at || new Date().toISOString(),
      },
    },
  ]);

  await env.DBNEXUS_KV.put(`tenant:${tenantId}:search_doc`, JSON.stringify(searchDoc));

  return withCors(
    Response.json(
      {
        status: "accepted",
        vector_id: vectorId,
      },
      { status: 202 },
    ),
  );
}

async function handleInternalDelete(request: Request, env: Env, requestId: string): Promise<Response> {
  const auth = authorizeInternal(request, env);
  if (auth) return auth;

  const body = await parseJsonBody(request, requestId);
  if (body instanceof Response) return body;

  const tenantId = typeof body.tenant_id === "string" ? body.tenant_id.trim() : "";
  if (!tenantId) {
    return jsonError(400, "invalid_payload", "tenant_id is required", requestId);
  }

  await env.VECTORIZE.deleteByIds([`tenant:${tenantId}`]);
  await env.DBNEXUS_KV.delete(`tenant:${tenantId}:search_doc`);

  return withCors(
    Response.json(
      {
        status: "deleted",
        tenant_id: tenantId,
      },
      { status: 200 },
    ),
  );
}

function authorizeInternal(request: Request, env: Env): Response | null {
  const expected = env.INDEX_ADMIN_TOKEN;
  const provided = request.headers.get("x-index-admin-token");
  if (!expected || !provided || provided !== expected) {
    return withCors(
      new Response(
        JSON.stringify({
          error: {
            code: "unauthorized",
            message: "invalid index admin token",
            request_id: crypto.randomUUID(),
          },
        }),
        {
          status: 401,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        },
      ),
    );
  }
  return null;
}

async function parseJsonBody(request: Request, requestId: string): Promise<Record<string, unknown> | Response> {
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object") {
      return jsonError(400, "invalid_payload", "JSON object is required", requestId);
    }
    return parsed as Record<string, unknown>;
  } catch {
    return jsonError(400, "invalid_payload", "Invalid JSON payload", requestId);
  }
}

async function embedText(text: string, env: Env): Promise<number[]> {
  const result = (await env.AI.run(EMBEDDING_MODEL, { text: [text] })) as {
    data?: unknown;
  };

  const vector = Array.isArray(result.data) ? result.data[0] : null;
  if (!Array.isArray(vector)) {
    throw new Error("Embedding model returned invalid vector payload");
  }

  const values = vector.filter((v): v is number => typeof v === "number");
  if (!values.length) {
    throw new Error("Embedding model returned empty vector");
  }
  return values;
}

async function loadManifest(tenant: string, env: Env, requestId: string): Promise<TenantManifest | null> {
  const manifest = await env.DBNEXUS_KV.get(`tenant:${tenant}:manifest`, "json");
  if (!manifest) {
    return null;
  }

  if (typeof manifest !== "object" || !("resources" in manifest)) {
    throw new Error(`Invalid manifest format for tenant=${tenant} request_id=${requestId}`);
  }

  return manifest as TenantManifest;
}

async function loadResourceItems(
  r2Key: string,
  env: Env,
  requestId: string,
): Promise<Record<string, unknown>[] | Response> {
  const object = await env.DBNEXUS_DATA.get(r2Key);
  if (!object) {
    return jsonError(404, "data_not_found", "Resource data not found", requestId);
  }

  const text = await object.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON in R2 key=${r2Key} request_id=${requestId}`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`Resource payload is not an array for key=${r2Key} request_id=${requestId}`);
  }

  return parsed as Record<string, unknown>[];
}

async function enforceRateLimit(
  request: Request,
  env: Env,
  tenant: string,
  requestId: string,
): Promise<Response | null> {
  try {
    const max = parseInt(env.RATE_LIMIT_MAX ?? "60", 10);
    const windowSec = parseInt(env.RATE_LIMIT_WINDOW_SEC ?? "60", 10);

    const ip = clientIp(request);
    const now = Math.floor(Date.now() / 1000);
    const window = Math.floor(now / windowSec);
    const key = `rl:${tenant}:${ip}:${window}`;

    const current = Number.parseInt((await env.RATE_LIMIT_KV.get(key)) ?? "0", 10);
    if (current >= max) {
      return jsonError(
        429,
        "rate_limited",
        "Too many requests",
        requestId,
        String(windowSec - (now % windowSec)),
      );
    }

    await env.RATE_LIMIT_KV.put(key, String(current + 1), {
      expirationTtl: windowSec + 5,
    });
  } catch {
    return null;
  }
  return null;
}

function parseIntParam(
  raw: string | null,
  fallback: number,
  min: number,
  max: number,
  name: string,
  requestId: string,
): number | Response {
  if (raw == null || raw === "") {
    return fallback;
  }
  if (!/^\d+$/.test(raw)) {
    return jsonError(400, "invalid_query", `${name} must be an integer`, requestId);
  }

  const value = Number.parseInt(raw, 10);
  if (value < min || value > max) {
    return jsonError(400, "invalid_query", `${name} must be between ${min} and ${max}`, requestId);
  }

  return value;
}

function makeRequestId(request: Request): string {
  const cfRay = request.headers.get("cf-ray");
  if (cfRay) return cfRay;
  return crypto.randomUUID();
}

function clientIp(request: Request): string {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const [first] = forwarded.split(",");
    if (first) return first.trim();
  }

  return "0.0.0.0";
}

function tenantIdFromVectorId(id: string): string {
  if (id.startsWith("tenant:")) {
    return id.slice("tenant:".length);
  }
  return id;
}

function safeFloat(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function safeInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function safeContentDispositionFilename(name: string): string {
  return name.replace(/[\r\n"]/g, "_");
}

function jsonError(
  status: number,
  code: string,
  message: string,
  requestId: string,
  retryAfter?: string,
): Response {
  const payload: ErrorPayload = {
    error: {
      code,
      message,
      request_id: requestId,
    },
  };

  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    ...CORS_HEADERS,
  });

  if (retryAfter) {
    headers.set("Retry-After", retryAfter);
  }

  return new Response(JSON.stringify(payload), {
    status,
    headers,
  });
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
