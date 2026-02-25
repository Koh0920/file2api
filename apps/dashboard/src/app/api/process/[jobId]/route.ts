import { readJobStatus, toFinalResult } from "../_job";

export const runtime = "nodejs";

type Params = {
  params: Promise<{ jobId: string }>;
};

export async function GET(_request: Request, context: Params): Promise<Response> {
  const { jobId } = await context.params;
  const job = await readJobStatus(jobId);
  if (!job) {
    return new Response("job not found", { status: 404 });
  }

  if (job.status === "succeeded" && job.result) {
    return Response.json({
      job_id: job.job_id,
      tenant_id: job.tenant_id,
      status: job.status,
      created_at: job.created_at,
      updated_at: job.updated_at,
      result: toFinalResult(job.result),
    });
  }

  return Response.json({
    job_id: job.job_id,
    tenant_id: job.tenant_id,
    status: job.status,
    created_at: job.created_at,
    updated_at: job.updated_at,
    error: job.error ?? null,
  });
}
