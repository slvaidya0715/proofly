import logging
import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.database import check_db_health, init_db

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("podflow.api")


class SlidingWindowRateLimiter:
    """Lightweight per-IP sliding window limiter for auth and public upload endpoints."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, limit: int, window_seconds: int = 60) -> bool:
        now = time.monotonic()
        bucket = self._hits[key]
        cutoff = now - window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            return False
        bucket.append(now)
        return True


rate_limiter = SlidingWindowRateLimiter()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.validate_production_safety()
    init_db()
    if settings.AUTO_SEED_DEMO:
        from app.core.database import SessionLocal
        from app.seed_demo import seed_demo_data

        with SessionLocal() as db:
            seed_demo_data(db)
    logger.info("PODFlow API started (env=%s, storage=%s)", settings.APP_ENV, settings.STORAGE_BACKEND)
    yield
    logger.info("PODFlow API shutting down")


def create_app() -> FastAPI:
    app = FastAPI(
        title="PODFlow API",
        version="1.0.0",
        description="Multi-Tenant Logistics Proof of Delivery (POD) Reconciliation SaaS API",
        docs_url="/docs" if settings.APP_ENV != "production" else None,
        redoc_url="/redoc" if settings.APP_ENV != "production" else None,
        lifespan=lifespan,
    )

    @app.middleware("http")
    async def production_guard_middleware(request: Request, call_next) -> Response:
        request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        forwarded_for = request.headers.get("X-Forwarded-For", "")
        if forwarded_for:
            client_ip = forwarded_for.split(",")[0].strip() or "unknown"
        else:
            client_ip = request.client.host if request.client else "unknown"
        path = request.url.path

        # Apply sliding-window rate limits to sensitive public/auth paths (skip CORS preflight)
        if request.method != "OPTIONS":
            if path.startswith("/api/v1/auth"):
                if not rate_limiter.allow(f"auth:{client_ip}", settings.RATE_LIMIT_AUTH_PER_MINUTE):
                    return JSONResponse(
                        status_code=429,
                        content={"detail": "Too many authentication requests. Please retry in a minute."},
                        headers={"X-Request-ID": request_id},
                    )
            elif path.startswith("/api/v1/public"):
                if not rate_limiter.allow(f"public:{client_ip}", settings.RATE_LIMIT_UPLOAD_PER_MINUTE):
                    return JSONResponse(
                        status_code=429,
                        content={"detail": "Upload rate limit exceeded. Please retry shortly."},
                        headers={"X-Request-ID": request_id},
                    )

        started = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - started) * 1000.0

        # Standard security & observability headers
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.1f}"
        response.headers["X-Content-Type-Options"] = "nosniff"
        # Allow signed PDF/image previews to render inside frontend iframe/img viewers
        if not path.startswith("/api/v1/pod-documents/local-preview/"):
            response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=()"

        logger.info(
            "%s %s -> %s (%.1fms) req=%s",
            request.method,
            path,
            response.status_code,
            elapsed_ms,
            request_id[:8],
        )
        return response

    # Register CORSMiddleware LAST so it wraps production_guard_middleware (outermost)
    # ensuring CORS headers are present even on 429 rate-limit or error responses.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_origin_regex=settings.CORS_ORIGIN_REGEX,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health", tags=["system"])
    def health_check() -> dict[str, str]:
        return {"status": "ok", "service": "podflow-api", "env": settings.APP_ENV}

    @app.get("/ready", tags=["system"])
    def readiness_check():
        db_ok = check_db_health()
        if not db_ok:
            return JSONResponse(
                status_code=503,
                content={"status": "degraded", "database": "unreachable"},
            )
        return {"status": "ready", "database": "ok"}

    app.include_router(api_router, prefix="/api/v1")
    return app


app = create_app()
