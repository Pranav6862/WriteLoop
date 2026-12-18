from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.routes import agent, analytics, auth, content, templates, users, videos
from app.core.config import settings
from app.db.database import SessionLocal, engine
from app.db import models
from app.db.migrate import ensure_schema
from seed import seed_db

# Tables (incl. the new video_jobs / video_assets), light schema guard, templates.
ensure_schema()
try:
    seed_db()
except Exception as e:
    print(f"Error seeding database: {e}")

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    description=(
        "WriteLoop - free AI video studio (open video models on Hugging Face ZeroGPU) "
        "with a supporting free text writer for scripts, emails and captions."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup() -> None:
    """A render whose worker died with the process must not hang forever."""
    from app.services.video_jobs import reap_stale

    db = SessionLocal()
    try:
        reaped = reap_stale(db)
        if reaped:
            print(f"[video] marked {reaped} orphaned render(s) as timed out")
    finally:
        db.close()


@app.get("/")
def read_root() -> dict:
    return {
        "name": settings.PROJECT_NAME,
        "product": "free AI video studio",
        "features": {
            "video_studio": settings.VIDEO_ENABLED,
            "agent_widget": settings.AGENT_ENABLED,
            "text_writer": True,
        },
        "docs": f"{settings.API_V1_STR}/openapi.json",
    }


@app.get("/api/health")
def health() -> dict:
    """Includes whether the free render path is actually usable right now."""
    from app.services.video_engines import engines_snapshot

    engines = engines_snapshot()
    return {
        "status": "ok",
        "agent_enabled": settings.AGENT_ENABLED,
        "agent_rate_per_minute": settings.AGENT_RATE_PER_MINUTE,
        "video_enabled": settings.VIDEO_ENABLED,
        "hf_token_configured": bool(settings.HF_TOKEN),
        "stub_mode": bool(settings.VIDEO_STUB),
        "engines_online": [e["id"] for e in engines if e["online"]],
        "max_concurrent_renders": settings.VIDEO_MAX_CONCURRENCY,
    }


app.include_router(auth.router, prefix=f"{settings.API_V1_STR}/auth", tags=["auth"])
app.include_router(users.router, prefix=f"{settings.API_V1_STR}/users", tags=["users"])
app.include_router(templates.router, prefix=f"{settings.API_V1_STR}/templates", tags=["templates"])
app.include_router(content.router, prefix=f"{settings.API_V1_STR}/content", tags=["content (supporting)"])
app.include_router(analytics.router, prefix=f"{settings.API_V1_STR}/analytics", tags=["analytics"])
app.include_router(videos.router, prefix=f"{settings.API_V1_STR}/videos", tags=["video studio"])
app.include_router(agent.router, prefix=f"{settings.API_V1_STR}/agent", tags=["3d agent"])
