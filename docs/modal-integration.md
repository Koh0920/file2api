# Modal連携仕様（MVP）

## 1. Dashboard -> Modal Webhook

`POST {MODAL_WEBHOOK_URL}`

Headers:
- `Content-Type: application/json`
- `Authorization: Bearer {MODAL_WEBHOOK_SECRET}` (設定時のみ)

Body:

```json
{
  "job_id": "uuid",
  "tenant_id": "tenant_a",
  "title": "Tenant A Public API",
  "description": "Public API generated from uploaded document",
  "public": true,
  "source_key": "jobs/<job_id>/source/<filename>",
  "source_url": "https://...signed-url...",
  "source_filename": "source.pdf",
  "source_content_type": "application/pdf",
  "callback_url": "https://dashboard.example.com/api/process/callback",
  "callback_token": "secret-token"
}
```

## 2. Modal -> Dashboard callback

`POST {callback_url}`

Headers:
- `Content-Type: application/json`
- `x-process-callback-token: {callback_token}`

Body（running）:

```json
{
  "job_id": "uuid",
  "status": "running"
}
```

Body（succeeded）:

```json
{
  "job_id": "uuid",
  "status": "succeeded",
  "result": {
    "tenant_id": "tenant_a",
    "manifest": {},
    "endpoints": {}
  }
}
```

Body（failed）:

```json
{
  "job_id": "uuid",
  "status": "failed",
  "error": "error message"
}
```
