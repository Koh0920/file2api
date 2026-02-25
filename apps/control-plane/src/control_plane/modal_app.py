from __future__ import annotations

import modal


image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "boto3>=1.35.0",
        "fastapi>=0.116.0",
        "jsonschema>=4.23.0",
        "openai>=1.51.0",
        "pypdf>=5.0.0",
        "requests>=2.32.0",
        "uvicorn>=0.35.0",
    )
)

app = modal.App("file2api-control-plane")

secrets = [modal.Secret.from_name("file2api-secrets")]


@app.function(image=image, timeout=60 * 30, cpu=2, secrets=secrets)
@modal.asgi_app()
def fastapi_app():
    from control_plane.modal_webhook import app as webhook_app

    return webhook_app
