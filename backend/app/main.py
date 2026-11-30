import mimetypes
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from app.core.config import settings
from app.core.database import engine
from app.models.entities import Base
from app.routers.api_router import api_router, ws_router

# Ensure 3D WebGL2, PWA & audio binary MIME types resolve accurately on Railway Linux containers
mimetypes.add_type("model/gltf-binary", ".glb")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("audio/mpeg", ".mp3")
mimetypes.add_type("audio/wav", ".wav")
mimetypes.add_type("application/manifest+json", ".webmanifest")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.effective_cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "Idempotency-Key"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):  # type: ignore[no-untyped-def]
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.url.path.startswith("/api/"):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; frame-ancestors 'none';"
        )
    else:
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self' 'wasm-unsafe-eval'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; "
            "media-src 'self' data: blob:; "
            "connect-src 'self' ws: wss: https:; "
            "font-src 'self' data:; "
            "manifest-src 'self'; "
            "worker-src 'self' blob:; "
            "frame-ancestors 'none';"
        )
    return response


@app.exception_handler(Exception)
async def sanitized_unhandled_exception_handler(
    _request: Request, _exc: Exception
) -> JSONResponse:
    # Zero stack-trace / SQL error leakage in production API responses
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal tactical server error"},
    )


@app.get("/health")
@app.get("/api/v1/health")
async def health_check() -> dict[str, str]:
    return {"status": "ok", "environment": settings.environment}


app.include_router(api_router)
app.include_router(ws_router)

# Unified Single-Service Railway SPA Static Hosting (active when STATIC_DIR contains built frontend)
_static_root = Path(settings.static_dir).resolve() if settings.static_dir else None
if _static_root and (_static_root / "index.html").is_file():

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str) -> FileResponse:
        if full_path.startswith("api/") or full_path.startswith("ws/"):
            raise HTTPException(status_code=404, detail="Not found")

        requested = (_static_root / full_path).resolve()
        if full_path and requested.is_relative_to(_static_root) and requested.is_file():
            headers: dict[str, str] = {}
            if (
                full_path.startswith("assets/models/")
                or full_path.startswith("assets/textures/")
                or full_path.startswith("assets/audio/")
            ):
                headers["Cache-Control"] = "public, no-cache"
            elif full_path.startswith("assets/"):
                headers["Cache-Control"] = "public, max-age=2592000, immutable"
            elif full_path in {"sw.js", "manifest.webmanifest"}:
                headers["Cache-Control"] = "no-cache"
                if full_path == "sw.js":
                    headers["Service-Worker-Allowed"] = "/"
            return FileResponse(requested, headers=headers)

        return FileResponse(_static_root / "index.html")
