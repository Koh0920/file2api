# DB-Nexus セットアップ（llms + Search対応）

## 1. Cloudflareリソース作成

```bash
# KV
wrangler kv namespace create DBNEXUS_KV
wrangler kv namespace create RATE_LIMIT_KV

# R2
wrangler r2 bucket create dbnexus-data --location=enam
```

### Vectorizeインデックス作成

1. 先に Worker を仮デプロイして `AI` バインディング経由で埋め込み次元を確認します。
2. 取得した次元で Vectorize を作成します。

```bash
wrangler vectorize create dbnexus-index --dimensions=<embedding-dim> --metric=cosine
wrangler vectorize create-metadata-index dbnexus-index --property-name=tenant_id --type=string
wrangler vectorize create-metadata-index dbnexus-index --property-name=public --type=boolean
```

`apps/data-plane-worker/wrangler.jsonc` の `id` / `bucket_name` / `index_name` を更新します。

## 2. Workerシークレット設定

```bash
cd apps/data-plane-worker
npx wrangler whoami
npx wrangler secret put INDEX_ADMIN_TOKEN
npx wrangler deploy
```

## 3. Control Plane 環境変数

```bash
export OPENAI_API_KEY=...
export CLOUDFLARE_ACCOUNT_ID=...
export CLOUDFLARE_API_TOKEN=...
export CLOUDFLARE_KV_NAMESPACE_ID=...
export CLOUDFLARE_R2_ACCESS_KEY_ID=...
export CLOUDFLARE_R2_SECRET_ACCESS_KEY=...
export CLOUDFLARE_R2_BUCKET=dbnexus-data

export API_PUBLIC_BASE_URL='https://api.file2api.com'
export DATA_PLANE_INTERNAL_BASE_URL='https://api.file2api.com'
export INDEX_ADMIN_TOKEN='same-as-worker-secret'
```

## 4. ファイル投入（CLI: pdf/txt/md/rtf）

```bash
cd apps/control-plane
python -m control_plane.cli \
  --tenant-id tenant_a \
  --input /path/to/input.pdf \
  --title "Tenant A Public API" \
  --public true
```

## 5. Dashboard 起動

```bash
cd apps/dashboard
export ADMIN_PASSWORD='change-me'
export PUBLIC_API_BASE='https://api.file2api.com'
export CONTROL_PLANE_DRY_RUN=false
npm run dev
```

UI上で `public=true/false` を切替可能です。
