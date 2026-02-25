"use client";

import { useMemo, useState } from "react";

type ProcessResponse = {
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
  raw_result: unknown;
};

type ProcessCreateResponse = {
  job_id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  status_url: string;
};

type ProcessJobResponse = {
  status: "queued" | "running" | "succeeded" | "failed";
  result?: ProcessResponse;
  error?: string | null;
};

export function UploadPanel() {
  const [tenantId, setTenantId] = useState("tenant_a");
  const [title, setTitle] = useState("DB-Nexus Public API");
  const [description, setDescription] = useState("Public API generated from uploaded document");
  const [isPublic, setIsPublic] = useState(true);
  const [password, setPassword] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessResponse | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<ProcessJobResponse["status"] | null>(null);

  const dropClass = useMemo(() => {
    if (dragging) {
      return "border-cyan-300 bg-cyan-500/10";
    }
    return "border-slate-500 bg-slate-900/60";
  }, [dragging]);

  async function onSubmit() {
    if (!tenantId.trim()) {
      setError("tenant_id を入力してください。");
      return;
    }
    if (!file) {
      setError("ファイル（pdf/txt/md/rtf）を指定してください。");
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);
    setJobId(null);
    setJobStatus(null);

    const body = new FormData();
    body.set("tenant_id", tenantId.trim());
    body.set("title", title.trim());
    body.set("description", description.trim());
    body.set("public", isPublic ? "true" : "false");
    body.set("file", file);

    const res = await fetch("/api/process", {
      method: "POST",
      headers: password ? { "x-admin-password": password } : undefined,
      body,
    });

    if (!res.ok) {
      const text = await res.text();
      setLoading(false);
      setError(text || "処理に失敗しました。");
      return;
    }

    const created = (await res.json()) as ProcessCreateResponse;
    setJobId(created.job_id);
    setJobStatus(created.status);
    await pollJob(created.status_url || `/api/process/${created.job_id}`);
  }

  async function pollJob(statusUrl: string) {
    const maxAttempts = 180;
    for (let i = 0; i < maxAttempts; i += 1) {
      const res = await fetch(statusUrl, { method: "GET", cache: "no-store" });
      if (!res.ok) {
        setLoading(false);
        setError("ジョブ状態の取得に失敗しました。");
        return;
      }

      const json = (await res.json()) as ProcessJobResponse;
      setJobStatus(json.status);

      if (json.status === "succeeded" && json.result) {
        setResult(json.result);
        setLoading(false);
        return;
      }

      if (json.status === "failed") {
        setLoading(false);
        setError(json.error || "処理に失敗しました。");
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 2000));
    }

    setLoading(false);
    setError("処理がタイムアウトしました。時間を置いて再確認してください。");
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">
          <div className="mb-1 text-slate-300">tenant_id</div>
          <input
            className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2 text-sm outline-none focus:border-cyan-300"
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
          />
        </label>
        <label className="text-sm">
          <div className="mb-1 text-slate-300">管理パスワード（任意）</div>
          <input
            type="password"
            className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2 text-sm outline-none focus:border-cyan-300"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">
          <div className="mb-1 text-slate-300">タイトル</div>
          <input
            className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2 text-sm outline-none focus:border-cyan-300"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="text-sm">
          <div className="mb-1 text-slate-300">説明</div>
          <input
            className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2 text-sm outline-none focus:border-cyan-300"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      </div>

      <label className="flex items-center gap-2 rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2 text-sm">
        <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
        APIと生ファイルを公開する（public=true）
      </label>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) setFile(dropped);
        }}
        className={`rounded-2xl border border-dashed p-6 text-center transition ${dropClass}`}
      >
        <div className="text-sm text-slate-300">pdf / txt / md / rtf をドラッグ&ドロップ</div>
        <div className="my-2 text-xs text-slate-400">または</div>
        <label className="inline-flex cursor-pointer rounded-lg border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300">
          ファイルを選択
          <input
            type="file"
            accept=".pdf,.txt,.md,.rtf,text/plain,text/markdown,application/rtf"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <div className="mt-3 text-xs text-cyan-200">{file ? `選択中: ${file.name}` : "未選択"}</div>
      </div>

      <button
        type="button"
        className="w-full rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-900 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
        onClick={onSubmit}
        disabled={loading}
      >
        {loading ? "処理中..." : "処理開始"}
      </button>

      {jobId ? (
        <div className="rounded-lg border border-sky-500/40 bg-sky-900/20 p-3 text-xs text-sky-200">
          job_id: {jobId} / status: {jobStatus ?? "queued"}
        </div>
      ) : null}

      {error ? <div className="rounded-lg border border-rose-500/40 bg-rose-900/30 p-3 text-sm text-rose-200">{error}</div> : null}

      {result ? (
        <div className="space-y-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-sm">
          <div className="font-medium text-emerald-200">完了: {result.tenant_id}</div>
          <div className="text-xs text-emerald-100/90">public: {String(result.public)} / index: {result.index_status}</div>
          <div>
            llms.txt: <a className="text-cyan-200 underline" href={result.llms_url}>{result.llms_url}</a>
          </div>
          <div>
            OpenAPI: <a className="text-cyan-200 underline" href={result.openapi_url}>{result.openapi_url}</a>
          </div>
          <div>
            Search: <a className="text-cyan-200 underline" href={result.search_url}>{result.search_url}</a>
          </div>
          {result.sample_list_url ? (
            <div>
              List: <a className="text-cyan-200 underline" href={result.sample_list_url}>{result.sample_list_url}</a>
            </div>
          ) : null}
          {result.sample_detail_url ? (
            <div>
              Detail: <a className="text-cyan-200 underline" href={result.sample_detail_url}>{result.sample_detail_url}</a>
            </div>
          ) : null}
          <div className="text-xs text-emerald-100/90">
            mode: {result.dry_run ? "dry-run" : "write to Cloudflare"}
          </div>
        </div>
      ) : null}
    </div>
  );
}
