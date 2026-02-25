import { describe, expect, it } from "vitest";
import worker, { type Env } from "../src/index";

class InMemoryKV {
  private store = new Map<string, string>();

  async get(key: string, type?: "text" | "json" | "arrayBuffer" | "stream") {
    const value = this.store.get(key);
    if (value == null) return null;

    if (type === "json") return JSON.parse(value);
    if (type === "arrayBuffer") return new TextEncoder().encode(value).buffer;
    if (type === "stream") return new ReadableStream();
    return value;
  }

  async put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView | ReadableStream,
    _options?: KVNamespacePutOptions,
  ) {
    if (typeof value === "string") {
      this.store.set(key, value);
    } else if (value instanceof ArrayBuffer) {
      this.store.set(key, new TextDecoder().decode(value));
    } else if (ArrayBuffer.isView(value)) {
      this.store.set(key, new TextDecoder().decode(value));
    } else {
      throw new Error("stream not supported in test");
    }
  }

  async delete(key: string) {
    this.store.delete(key);
  }
}

class InMemoryR2 {
  private objects = new Map<string, string>();

  async get(key: string): Promise<R2ObjectBody | null> {
    const value = this.objects.get(key);
    if (value == null) return null;

    return {
      key,
      version: "",
      size: value.length,
      etag: "",
      checksums: { md5: undefined, sha1: undefined, sha256: undefined, sha384: undefined, sha512: undefined },
      httpEtag: '"test"',
      uploaded: new Date(),
      writeHttpMetadata: () => undefined,
      body: new ReadableStream(),
      bodyUsed: false,
      arrayBuffer: async () => new TextEncoder().encode(value).buffer,
      bytes: async () => new TextEncoder().encode(value),
      json: async <T>() => JSON.parse(value) as T,
      text: async () => value,
      blob: async () => new Blob([value]),
    } as R2ObjectBody;
  }

  async put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
    _options?: R2PutOptions,
  ): Promise<R2Object> {
    if (typeof value !== "string") throw new Error("string only in test");
    this.objects.set(key, value);
    return {
      key,
      version: "",
      size: value.length,
      etag: "",
      checksums: { md5: undefined, sha1: undefined, sha256: undefined, sha384: undefined, sha512: undefined },
      httpEtag: '"test"',
      uploaded: new Date(),
      writeHttpMetadata: () => undefined,
    };
  }
}

class FakeAI {
  async run(_model: string, input: { text: string[] }) {
    const text = input.text[0] ?? "";
    const vec = [text.length || 1, text.length % 7, 1];
    return { data: [vec] };
  }
}

class FakeVectorize {
  private vectors = new Map<string, { values: number[]; metadata?: Record<string, unknown> }>();

  async upsert(vectors: Array<{ id: string; values: number[]; metadata?: Record<string, unknown> }>) {
    for (const v of vectors) {
      this.vectors.set(v.id, { values: v.values, metadata: v.metadata });
    }
  }

  async query(_query: number[], options: { topK: number }) {
    const matches = [...this.vectors.entries()]
      .slice(0, options.topK)
      .map(([id, payload], idx) => ({
        id,
        score: 0.95 - idx * 0.01,
        metadata: payload.metadata,
      }));
    return { matches };
  }

  async deleteByIds(ids: string[]) {
    for (const id of ids) {
      this.vectors.delete(id);
    }
  }
}

async function buildEnv(): Promise<Env> {
  const kv = new InMemoryKV();
  const rateKv = new InMemoryKV();
  const r2 = new InMemoryR2();
  const ai = new FakeAI();
  const vectorize = new FakeVectorize();

  const manifest = {
    tenant_id: "tenant_a",
    updated_at: "2026-02-25T00:00:00Z",
    public: true,
    llms_url: "https://api.file2api.com/v1/tenant_a/llms.txt",
    base_url: "https://api.file2api.com/v1/tenant_a",
    openapi_url: "https://api.file2api.com/v1/tenant_a/openapi.json",
    index_status: "indexed",
    index_updated_at: "2026-02-25T00:00:00Z",
    resources: [
      {
        name: "products",
        primary_key: "id",
        r2_key: "tenant/tenant_a/data/products.json",
        item_count: 2,
        schema_hash: "abc",
      },
    ],
    files: [
      {
        file_id: "source-1",
        r2_key: "tenant/tenant_a/source/source-1.pdf",
        filename: "source.pdf",
        content_type: "application/pdf",
        size_bytes: 12,
        public: true,
        sha256: "a".repeat(64),
        uploaded_at: "2026-02-25T00:00:00Z",
      },
      {
        file_id: "private-1",
        r2_key: "tenant/tenant_a/source/private-1.pdf",
        filename: "private.pdf",
        content_type: "application/pdf",
        size_bytes: 12,
        public: false,
        sha256: "b".repeat(64),
        uploaded_at: "2026-02-25T00:00:00Z",
      },
    ],
  };

  await kv.put("tenant:tenant_a:manifest", JSON.stringify(manifest));
  await kv.put("tenant:tenant_a:spec", JSON.stringify({ openapi: "3.1.0", info: { title: "x", version: "1" }, paths: {} }));
  await r2.put("tenant/tenant_a/data/products.json", JSON.stringify([{ id: "p1", name: "A" }, { id: "p2", name: "B" }]));
  await r2.put("tenant/tenant_a/source/source-1.pdf", "PDFDATA");

  return {
    DBNEXUS_KV: kv as unknown as KVNamespace,
    DBNEXUS_DATA: r2 as unknown as R2Bucket,
    RATE_LIMIT_KV: rateKv as unknown as KVNamespace,
    AI: ai as unknown as Env["AI"],
    VECTORIZE: vectorize as unknown as Env["VECTORIZE"],
    INDEX_ADMIN_TOKEN: "secret",
    RATE_LIMIT_MAX: "100",
    RATE_LIMIT_WINDOW_SEC: "60",
    SEARCH_MIN_SCORE: "0.35",
    SEARCH_DEFAULT_LIMIT: "8",
  };
}

describe("worker", () => {
  it("returns openapi", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/v1/tenant_a/openapi.json");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ openapi: "3.1.0" });
  });

  it("returns list", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/v1/tenant_a/products?limit=1&offset=1");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>[];
    expect(json).toHaveLength(1);
    expect(json[0].id).toBe("p2");
  });

  it("returns detail", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/v1/tenant_a/products/p1");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.id).toBe("p1");
  });

  it("returns 404 for missing llms", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/v1/tenant_a/llms.txt");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(404);
  });

  it("returns llms text", async () => {
    const env = await buildEnv();
    await env.DBNEXUS_KV.put("tenant:tenant_a:llms", "# Tenant A Official AI API\n");

    const req = new Request("https://example.com/v1/tenant_a/llms.txt");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Official AI API");
  });

  it("returns source file", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/v1/tenant_a/files/source-1");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/pdf");
    expect(await res.text()).toBe("PDFDATA");
  });

  it("hides private source file", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/v1/tenant_a/files/private-1");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(404);
  });

  it("returns 404 for old non-v1 route", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/tenant_a/openapi.json");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(404);
  });

  it("returns 400 for invalid search q", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/v1/search?q=");
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(400);
  });

  it("internal upsert requires auth", async () => {
    const env = await buildEnv();
    const req = new Request("https://example.com/internal/index/upsert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: "tenant_a", llms_text: "x", search_doc: { public: true } }),
    });
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(401);
  });

  it("supports upsert -> search -> delete flow", async () => {
    const env = await buildEnv();

    const upsert = new Request("https://example.com/internal/index/upsert", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-index-admin-token": "secret",
      },
      body: JSON.stringify({
        tenant_id: "tenant_a",
        llms_text: "Coffee catalog and FAQ",
        search_doc: {
          tenant_id: "tenant_a",
          tenant_name: "Coffee Roasters",
          llms_url: "https://api.file2api.com/v1/tenant_a/llms.txt",
          base_url: "https://api.file2api.com/v1/tenant_a",
          openapi_url: "https://api.file2api.com/v1/tenant_a/openapi.json",
          summary: "Official coffee catalog API",
          updated_at: "2026-02-25T00:00:00Z",
          public: true,
        },
      }),
    });

    const upsertRes = await worker.fetch(upsert, env, {} as ExecutionContext);
    expect(upsertRes.status).toBe(202);

    const searchReq = new Request("https://example.com/v1/search?q=coffee");
    const searchRes = await worker.fetch(searchReq, env, {} as ExecutionContext);
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as { total: number; results: SearchResultItem[] };
    expect(searchJson.total).toBeGreaterThan(0);
    expect(searchJson.results[0].tenant_id).toBe("tenant_a");

    const del = new Request("https://example.com/internal/index/delete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-index-admin-token": "secret",
      },
      body: JSON.stringify({ tenant_id: "tenant_a" }),
    });
    const delRes = await worker.fetch(del, env, {} as ExecutionContext);
    expect(delRes.status).toBe(200);
  });

  it("returns 429 when rate-limited", async () => {
    const env = await buildEnv();
    env.RATE_LIMIT_MAX = "1";

    const req1 = new Request("https://example.com/v1/tenant_a/products", {
      headers: { "cf-connecting-ip": "1.1.1.1" },
    });
    const req2 = new Request("https://example.com/v1/tenant_a/products", {
      headers: { "cf-connecting-ip": "1.1.1.1" },
    });

    const res1 = await worker.fetch(req1, env, {} as ExecutionContext);
    const res2 = await worker.fetch(req2, env, {} as ExecutionContext);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(429);
  });
});

type SearchResultItem = {
  tenant_id: string;
  llms_url: string;
  base_url: string;
  openapi_url: string;
  score: number;
};
