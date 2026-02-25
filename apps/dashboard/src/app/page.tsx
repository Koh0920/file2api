import { UploadPanel } from "../components/upload-panel";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl items-center px-6 py-12">
      <section className="w-full rounded-3xl border border-cyan-400/30 bg-slate850/80 p-8 shadow-glow backdrop-blur">
        <p className="text-sm uppercase tracking-[0.3em] text-cyan400">DB-Nexus Control</p>
        <h1 className="mt-3 text-3xl font-semibold text-white">PDFを公開APIへ変換</h1>
        <p className="mt-2 text-sm text-slate-300">
          テナントIDとPDFを指定して実行すると、OpenAPI URLと公開エンドポイントが発行されます。
        </p>
        <div className="mt-6">
          <UploadPanel />
        </div>
      </section>
    </main>
  );
}
