import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureJobDirs, newJobRecord, sourceInputPath, statusPath, writeJobStatus } from "./_job";
import { signedGetUrl, uploadJobFile } from "./_r2";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (adminPassword) {
    const header = request.headers.get("x-admin-password");
    if (!header || header !== adminPassword) {
      return new Response("unauthorized", { status: 401 });
    }
  }

  const form = await request.formData();
  const tenantId = String(form.get("tenant_id") ?? "").trim();
  const title = String(form.get("title") ?? "DB-Nexus Public API").trim();
  const description = String(form.get("description") ?? "Public API generated from uploaded document").trim();
  const isPublic = String(form.get("public") ?? "true") === "true";
  const inputFile = form.get("file") ?? form.get("pdf");

  if (!tenantId) {
    return new Response("tenant_id is required", { status: 400 });
  }

  if (!(inputFile instanceof File)) {
    return new Response("file is required", { status: 400 });
  }
  if (!isSupportedFile(inputFile.name)) {
    return new Response("unsupported file type. allowed: .pdf, .txt, .md, .rtf", { status: 400 });
  }

  await ensureJobDirs();
  const job = newJobRecord(tenantId);
  const fileBytes = Buffer.from(await inputFile.arrayBuffer());
  await writeJobStatus(job);

  try {
    const modalWebhook = process.env.MODAL_WEBHOOK_URL;
    if (modalWebhook) {
      const sourceFilename = sanitizeFilename(inputFile.name);
      const sourceKey = await uploadJobFile(job.job_id, sourceFilename, fileBytes, inputFile.type || undefined);
      const sourceUrl = await signedGetUrl(sourceKey);
      await writeJobStatus({
        ...job,
        source_key: sourceKey,
        updated_at: new Date().toISOString(),
      });
      await triggerModalWebhook({
        request,
        webhookUrl: modalWebhook,
        jobId: job.job_id,
        tenantId,
        title,
        description,
        isPublic,
        sourceKey,
        sourceUrl,
        sourceFilename,
        sourceContentType: inputFile.type || undefined,
      });
    } else {
      const pdfPath = sourceInputPath(job.job_id, sanitizeFilename(inputFile.name));
      await writeFile(pdfPath, fileBytes);
      await spawnJobRunner({
        jobId: job.job_id,
        tenantId: tenantId,
        title,
        description,
        pdfPath,
        isPublic,
      });
    }

    return Response.json({
      job_id: job.job_id,
      tenant_id: job.tenant_id,
      status: "queued",
      status_url: `/api/process/${job.job_id}`,
      created_at: job.created_at,
      updated_at: job.updated_at,
      message: "Job accepted",
    }, { status: 202 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "failed to enqueue job";
    await writeJobStatus({
      ...job,
      status: "failed",
      updated_at: new Date().toISOString(),
      error: message,
    });
    return new Response(message, { status: 500 });
  }
}

async function spawnJobRunner(input: {
  jobId: string;
  tenantId: string;
  title: string;
  description: string;
  pdfPath: string;
  isPublic: boolean;
}): Promise<void> {
  const pythonBin = process.env.PYTHON_BIN ?? "python3";
  const controlPlaneDir = process.env.CONTROL_PLANE_DIR ?? path.resolve(process.cwd(), "../control-plane");
  const dryRun = (process.env.CONTROL_PLANE_DRY_RUN ?? "false").toLowerCase() !== "false";

  const args = [
    "-m",
    "control_plane.job_runner",
    "--job-id",
    input.jobId,
    "--tenant-id",
    input.tenantId,
    "--input",
    input.pdfPath,
    "--title",
    input.title,
    "--description",
    input.description,
    "--public",
    input.isPublic ? "true" : "false",
    "--status-path",
    statusPath(input.jobId),
  ];

  if (dryRun) {
    args.push("--dry-run");
  }

  const child = spawn(pythonBin, args, {
    cwd: controlPlaneDir,
    env: {
      ...process.env,
      PYTHONPATH: process.env.PYTHONPATH ?? "src",
    },
    detached: true,
    stdio: "ignore",
  });

  child.unref();
}

async function triggerModalWebhook(input: {
  request: Request;
  webhookUrl: string;
  jobId: string;
  tenantId: string;
  title: string;
  description: string;
  isPublic: boolean;
  sourceKey: string;
  sourceUrl: string;
  sourceFilename?: string;
  sourceContentType?: string;
}): Promise<void> {
  const callbackToken = process.env.PROCESS_CALLBACK_TOKEN;
  if (!callbackToken) {
    throw new Error("PROCESS_CALLBACK_TOKEN is required when MODAL_WEBHOOK_URL is set");
  }

  const dashboardPublicBase = (process.env.DASHBOARD_PUBLIC_BASE_URL ?? new URL(input.request.url).origin).replace(/\/$/, "");
  const callbackUrl = `${dashboardPublicBase}/api/process/callback`;
  const modalSecret = process.env.MODAL_WEBHOOK_SECRET;

  const resp = await fetch(input.webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(modalSecret ? { Authorization: `Bearer ${modalSecret}` } : {}),
    },
    body: JSON.stringify({
      job_id: input.jobId,
      tenant_id: input.tenantId,
      title: input.title,
      description: input.description,
      public: input.isPublic,
      source_key: input.sourceKey,
      source_url: input.sourceUrl,
      source_filename: input.sourceFilename,
      source_content_type: input.sourceContentType,
      callback_url: callbackUrl,
      callback_token: callbackToken,
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`modal webhook failed: status=${resp.status}, body=${text.slice(0, 500)}`);
  }
}

function sanitizeFilename(name: string): string {
  const trimmed = name.trim();
  const base = trimmed || "source.bin";
  return base.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function isSupportedFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(".pdf") || lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".rtf");
}
