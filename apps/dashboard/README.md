# DB-Nexus Dashboard

最小管理画面（pdf/txt/md/rtf アップロード + public切替）です。

## 必須環境変数（Modal連携）

- `MODAL_WEBHOOK_URL`
- `PROCESS_CALLBACK_TOKEN`
- `DASHBOARD_PUBLIC_BASE_URL`
- `R2_ENDPOINT`
- `R2_BUCKET`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`

任意:
- `MODAL_WEBHOOK_SECRET`
- `ADMIN_PASSWORD`
- `PUBLIC_API_BASE`

## 起動手順

```bash
npm install
npm run dev
```

## 画面機能

- tenant_id / title / description 入力
- PDFドラッグ&ドロップ
- public=true/false 切替
- 実行時は即時 `202 Accepted` で `job_id` を払い出し
- `GET /api/process/{job_id}` をポーリングして完了後に `llms.txt`, `openapi.json`, `/search` URLを表示
- `POST /api/process/callback` で外部ワーカー（Modal）から `running/succeeded/failed` を更新
