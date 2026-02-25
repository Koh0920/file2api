import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const DEFAULT_API_BASE = "https://api.file2api.com";

export type CliResult = {
  tenant_id: string;
  endpoints?: {
    openapi?: string;
    llms?: string;
    sample_list?: string | null;
    search?: string | null;
  };
  manifest?: {
    resources?: Array<{ name: string; primary_key: string }>;
    index_status?: "not_public" | "pending" | "indexed" | "failed";
    public?: boolean;
  };
  dry_run?: boolean;
};

export type FinalResult = {
  tenant_id: string;
  public: boolean;
  index_status: "not_public" | "pending" | "indexed" | "failed";
  openapi_url: string;
  llms_url: string;
  search_url: string;
  sample_list_url: string | null;
  sample_detail_url: string | null;
  resource_name: string | null;
  dry_run: boolean;
  raw_result: CliResult;
};

type JobStatus = "queued" | "running" | "succeeded" | "failed";

export type JobRecord = {
  job_id: string;
  tenant_id: string;
  status: JobStatus;
  created_at: string;
  updated_at: string;
  source_key?: string;
  error?: string;
  result?: CliResult;
};

export function jobsBaseDir(): string {
  return process.env.JOB_STATE_DIR ?? path.join(tmpdir(), "dbnexus-jobs");
}

export function statusPath(jobId: string): string {
  return path.join(jobsBaseDir(), "status", `${jobId}.json`);
}

export function sourceInputPath(jobId: string, filename: string): string {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "source.bin";
  return path.join(jobsBaseDir(), "pdf", `${jobId}-${safe}`);
}

export async function ensureJobDirs(): Promise<void> {
  const base = jobsBaseDir();
  await mkdir(path.join(base, "status"), { recursive: true });
  await mkdir(path.join(base, "pdf"), { recursive: true });
}

export async function writeJobStatus(record: JobRecord): Promise<void> {
  const target = statusPath(record.job_id);
  const tmp = `${target}.tmp`;
  await writeFile(tmp, JSON.stringify(record), "utf-8");
  await rename(tmp, target);
}

export async function readJobStatus(jobId: string): Promise<JobRecord | null> {
  try {
    const text = await readFile(statusPath(jobId), "utf-8");
    return JSON.parse(text) as JobRecord;
  } catch {
    return null;
  }
}

export function newJobRecord(tenantId: string): JobRecord {
  const now = new Date().toISOString();
  return {
    job_id: randomUUID(),
    tenant_id: tenantId,
    status: "queued",
    created_at: now,
    updated_at: now,
  };
}

export function toFinalResult(parsed: CliResult): FinalResult {
  const tenantId = parsed.tenant_id;
  const apiBase = (process.env.PUBLIC_API_BASE ?? DEFAULT_API_BASE).replace(/\/$/, "");

  const openapiPath = parsed.endpoints?.openapi ?? `/v1/${tenantId}/openapi.json`;
  const llmsPath = parsed.endpoints?.llms ?? `/v1/${tenantId}/llms.txt`;
  const sampleListPath = parsed.endpoints?.sample_list ?? null;
  const searchPath = parsed.endpoints?.search ?? `/v1/search?q=${encodeURIComponent(tenantId)}`;

  const firstResource = parsed.manifest?.resources?.[0] ?? null;
  const sampleDetailPath = firstResource ? `/v1/${tenantId}/${firstResource.name}/{id}` : null;

  return {
    tenant_id: tenantId,
    public: parsed.manifest?.public ?? true,
    index_status: parsed.manifest?.index_status ?? "pending",
    openapi_url: `${apiBase}${openapiPath}`,
    llms_url: `${apiBase}${llmsPath}`,
    search_url: `${apiBase}${searchPath}`,
    sample_list_url: sampleListPath ? `${apiBase}${sampleListPath}` : null,
    sample_detail_url: sampleDetailPath ? `${apiBase}${sampleDetailPath}` : null,
    resource_name: firstResource?.name ?? null,
    dry_run: Boolean(parsed.dry_run),
    raw_result: parsed,
  };
}
