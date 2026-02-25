# DB-Nexus Data Plane Worker

公開API、`llms.txt`、グローバル検索(`/search`)を提供するCloudflare Workerです。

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

## ローカル実行

```bash
npm install
npm run dev
```

Workers AI利用時は `wrangler dev --remote` 推奨。

## テスト

```bash
npm run test
```
