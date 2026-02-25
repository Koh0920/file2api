# DB-Nexus Control Plane

pdf/txt/md/rtf から公開API用データ(JSON)・OpenAPI・llms.txt・検索用ドキュメントを生成し、Cloudflare KV/R2へ保存するCLIです。

## 必要環境変数

- `OPENAI_API_KEY`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_KV_NAMESPACE_ID`
- `CLOUDFLARE_R2_ACCESS_KEY_ID`
- `CLOUDFLARE_R2_SECRET_ACCESS_KEY`
- `CLOUDFLARE_R2_BUCKET`
- `API_PUBLIC_BASE_URL` (既定: `https://api.file2api.com`)
- `DATA_PLANE_INTERNAL_BASE_URL` (内部index API呼び出し先)
- `INDEX_ADMIN_TOKEN` (内部index APIトークン)
- `CLOUDFLARE_R2_ENDPOINT` (任意)

## Modal でWebhookを公開する場合（推奨）

```bash
modal deploy src/control_plane/modal_app.py
```

必要な追加環境変数（Modal側）:
- `MODAL_WEBHOOK_SECRET` (任意: Bearer認証)
- `OPENAI_API_KEY`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_KV_NAMESPACE_ID`
- `CLOUDFLARE_R2_ACCESS_KEY_ID`
- `CLOUDFLARE_R2_SECRET_ACCESS_KEY`
- `CLOUDFLARE_R2_BUCKET`
- `API_PUBLIC_BASE_URL`
- `DATA_PLANE_INTERNAL_BASE_URL`
- `INDEX_ADMIN_TOKEN`

ローカル検証だけなら:

```bash
uvicorn control_plane.modal_webhook:app --host 0.0.0.0 --port 8000
```

## 実行例

```bash
python -m control_plane.cli \
  --tenant-id tenant_a \
  --input ./sample.pdf \
  --title "Tenant A Public API" \
  --public true
```

## 動作

1. PDFテキスト抽出 (`pypdf`, 必要時OCRフォールバック)
2. LLMで正規化JSON生成（Schema強制）
3. LLMでOpenAPI 3.1生成（Schema強制）
4. LLMでllms blueprint生成（Schema強制）
5. deterministicに `llms.txt` / `search_doc` を生成
6. Cloudflare R2/KVへ保存
7. Worker内部APIへindex upsert/deleteを通知
