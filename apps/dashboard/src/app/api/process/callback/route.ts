import { type CliResult, readJobStatus, writeJobStatus } from "../_job";

export const runtime = "nodejs";

type CallbackPayload = {
  job_id?: string;
  status?: "running" | "succeeded" | "failed";
  result?: unknown;
  error?: string;
};

export async function POST(request: Request): Promise<Response> {
  const expectedToken = process.env.PROCESS_CALLBACK_TOKEN;
  if (!expectedToken) {
    return new Response("callback disabled", { status: 503 });
  }

  const provided = request.headers.get("x-process-callback-token");
  if (!provided || provided !== expectedToken) {
    return new Response("unauthorized", { status: 401 });
  }

  let payload: CallbackPayload;
  try {
    payload = (await request.json()) as CallbackPayload;
  } catch {
    return new Response("invalid json", { status: 400 });
  }

  const jobId = typeof payload.job_id === "string" ? payload.job_id.trim() : "";
  const status = payload.status;
  if (!jobId || !status) {
    return new Response("job_id and status are required", { status: 400 });
  }

  const current = await readJobStatus(jobId);
  if (!current) {
    return new Response("job not found", { status: 404 });
  }

  const updated = {
    ...current,
    status,
    updated_at: new Date().toISOString(),
  };

  if (status === "succeeded") {
    if (!isCliResult(payload.result)) {
      return new Response("result is required for succeeded", { status: 400 });
    }
    updated.result = payload.result;
    delete updated.error;
  } else if (status === "failed") {
    updated.error = payload.error || "processing failed";
  }

  await writeJobStatus(updated);
  return Response.json({ ok: true });
}

function isCliResult(value: unknown): value is CliResult {
  if (!value || typeof value !== "object") return false;
  const maybe = value as { tenant_id?: unknown };
  return typeof maybe.tenant_id === "string" && maybe.tenant_id.length > 0;
}
