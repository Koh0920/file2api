# DB-Nexus MVP

PDFを投入すると、`job_id` を即時発行し、完了後に公開API (`/{tenant}/...`) と `llms.txt`/OpenAPI を提供します。

## 構成

- `apps/control-plane`: Python CLI（抽出・生成・保存・インデックス同期）
- `apps/data-plane-worker`: Cloudflare Worker（公開API + 検索 + 内部インデックスAPI）
- `apps/dashboard`: Next.js + Tailwind（最小アップロードUI）
- `schemas/`: 抽出結果/Manifest/OpenAPI/llms/search_docの検証スキーマ
- `docs/`: セットアップ・運用手順

## 公開エンドポイント

- `GET /v1/search?q=...&limit=...`
- `GET /v1/{tenant}/llms.txt`
- `GET /v1/{tenant}/openapi.json`
- `GET /v1/{tenant}/{resource}?limit&offset`
- `GET /v1/{tenant}/{resource}/{id}`
- `GET /v1/{tenant}/files/{file_id}`

## 内部エンドポイント

- `POST /internal/index/upsert` (`x-index-admin-token` 必須)
- `POST /internal/index/delete` (`x-index-admin-token` 必須)

## 主要ドキュメント

- [セットアップ](docs/setup.md)
- [公開API防御](docs/security.md)
- [llms.txt テンプレート仕様](docs/llms-template.md)
- [デモチェックリスト](docs/demo-checklist.md)
- [Modal連携仕様](docs/modal-integration.md)

## 最短手順（ユーザーが実行する部分のみ）

1. `apps/data-plane-worker` をCloudflareへデプロイ（KV/R2/VectorizeのIDを設定）
2. `apps/control-plane` をModal等にデプロイし、`/webhook` を公開
3. `apps/dashboard` に `MODAL_WEBHOOK_URL` / `PROCESS_CALLBACK_TOKEN` / R2接続情報を設定
4. DashboardからPDFを投入し、`/api/process/{job_id}` で完了を確認
