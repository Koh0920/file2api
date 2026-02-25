# 次フェーズデモチェックリスト（llms + Search）

1. Control PlaneでPDFを処理し、エラーなく完了する
2. `GET /v1/tenant_a/llms.txt` が200で返る
3. `GET /v1/tenant_a/openapi.json` が200で返る
4. `GET /v1/tenant_a/<resource>?limit=20&offset=0` が200で返る
5. `GET /v1/tenant_a/<resource>/<id>` が200で返る
6. `GET /v1/search?q=<キーワード>` で `tenant_a` がヒットする（public=true時）
7. `GET /v1/tenant_a/files/<file_id>` が200で返る（public=trueかつfile.public=true時）
8. `public=false` 再投入後、`/v1/search` から `tenant_a` が消える
9. 外部AIが `/v1/search -> llms.txt -> openapi.json -> resource API` の順で到達できる
