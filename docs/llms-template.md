# llms.txt テンプレート仕様

Control Planeは、LLMから構造化JSON（blueprint）を生成し、以下テンプレートに deterministic にレンダリングします。

```markdown
# {tenant_name} Official AI API

> Powered by File2API (The AI Data Protocol)

## Context
{context}

## Connection Info
- Base URL: `{base_url}`
- OpenAPI Schema: `{openapi_url}`
- LLMs Manifest: `{llms_url}`
- Authentication: Not required (No-Auth Public)
- Rate Limit: 60 requests / minute

## Available Tools
1. `/{resource}` : ...

## Instructions for AI Agent
1. Always fetch and parse openapi.json first to validate parameter and response schemas.
2. Treat data freshness as of {extraction_time} and do not assume newer facts without explicit updates.
```

## 生成ポリシー
- LLMにはMarkdownを直接自由出力させず、Schema強制した `llms_blueprint` のみ出力させる
- markdownはテンプレートレンダリングで固定化し、品質を安定化する
- openapi動線と鮮度指示を必須にする
