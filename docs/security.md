# 公開APIと検索インデックスの防御

## 公開エンドポイント防御
- Cloudflare WAFのマネージドルールを有効化
- Bot対策を有効化
- `RATE_LIMIT_KV` によるIP単位レート制限
  - 既定: `60 req / 60 sec`
  - 調整: `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_SEC`

## 検索インデックス内部API防御
- `/internal/index/upsert` と `/internal/index/delete` は `x-index-admin-token` 必須
- トークンは Worker secret (`INDEX_ADMIN_TOKEN`) で管理し、コード・wrangler varsに平文で置かない
- Control Plane 側も同一トークンで呼び出す

## データ公開ポリシー
- `public=true` のテナントのみ検索インデックス対象
- `public=false` は `search_doc` 非公開扱い + Vectorizeから削除
- 公開APIは無認証のため、レスポンス対象は公開可能データに限定
- 生ファイル配信 (`/v1/{tenant}/files/{file_id}`) は `manifest.public=true` かつ `files[].public=true` の場合のみ返却

## 運用上の注意
- Vectorize反映には数秒遅延（5〜10秒）がある
- `index_status` (`pending/indexed/failed/not_public`) をmanifestで監視
- `failed` が続く場合は内部APIトークン不一致、AI/Vectorizeバインディング、WAF誤遮断を確認
