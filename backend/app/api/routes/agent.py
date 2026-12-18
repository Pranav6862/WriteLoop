"""Public endpoints for the embeddable 3D agent.

These are deliberately NOT authenticated: the whole point is that a site owner
drops an <iframe> on their marketing page and a visitor talks to it. That means
the free text provider behind it is shared, so every caller is rate limited by
IP and the answer length is capped before it reaches SpeechSynthesis.
"""

from __future__ import annotations

import threading
import time
import uuid
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api import deps
from app.core.config import settings
from app.db import models
from app.schemas import AgentPresetIn, AgentPresetOut, AgentPublicConfig
from app.services import agent as agent_service

router = APIRouter()


class AgentReply(BaseModel):
    persona: Optional[str] = None
    preset: Optional[str] = None   # public embed token; wins over `persona`
    message: str = Field(..., max_length=1200)
    history: List[dict[str, str]] = Field(default_factory=list, max_length=24)
    knowledge: Optional[str] = Field(default=None, max_length=6000)


class AgentReplyOut(BaseModel):
    reply: str
    provider: str
    tokens: int
    persona: str
    voice: dict[str, Any]
    suggestions: List[str] = []
    took_ms: int
    remaining_this_minute: int


class _Bucket:
    """Tiny in-process token bucket. Good enough for one server; use Redis if
    this deployment ever runs more than one worker."""

    def __init__(self) -> None:
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def take(self, key: str, limit: int, window: float = 60.0) -> tuple[bool, int]:
        now = time.time()
        with self._lock:
            stamps = [t for t in self._hits.get(key, []) if now - t < window]
            if len(stamps) >= limit:
                self._hits[key] = stamps
                return False, 0
            stamps.append(now)
            self._hits[key] = stamps
            return True, max(0, limit - len(stamps))


_limiter = _Bucket()


def check_origin(request: Request) -> None:
    """Optional hot-link guard.

    `AGENT_ALLOWED_ORIGINS` defaults to "*" because the whole point is that any
    site can embed the widget. Set it to a comma-separated list once you know
    where your agents live, and other domains stop getting your reply budget.
    """
    allowed = (settings.AGENT_ALLOWED_ORIGINS or "*").strip()
    if allowed == "*":
        return
    origin = (request.headers.get("origin") or "").rstrip("/").lower()
    allow_list = {o.strip().rstrip("/").lower() for o in allowed.split(",") if o.strip()}
    if not origin:
        return  # same-origin XHR / curl / server-to-server: no Origin header
    if origin not in allow_list:
        raise HTTPException(
            status_code=403,
            detail=f"This agent is not allowed to answer for {origin}. Add the domain to AGENT_ALLOWED_ORIGINS.",
        )


def _client_key(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


@router.get("/personas")
def read_personas() -> Any:
    """Public: what the site owner can pick for their embedded agent."""
    return {
        "personas": agent_service.catalogue(),
        "enabled": bool(settings.AGENT_ENABLED),
        "stub": bool(settings.AGENT_STUB),
        "rate_limit_per_minute": settings.AGENT_RATE_PER_MINUTE,
        "voice": {
            "engine": "Web Speech API (window.speechSynthesis)",
            "cost": "free, runs in the visitor's browser, no voices are billed",
            "notes": [
                "Speech synthesis works in current Chrome, Edge, Safari and Firefox, desktop and mobile.",
                "Speech recognition (the mic) is Chromium + Safari today, and Firefox only from v160 on desktop - "
                "the widget always keeps a typed fallback.",
                "Recognition streams audio to the browser vendor (Google/Microsoft/Apple) unless it is running "
                "on-device, so the widget says that out loud before it opens the mic.",
            ],
        },
    }


# ---------------------------------------------------------------------------
# Saved agents (authed) + the public config the iframe reads
# ---------------------------------------------------------------------------

def _with_embed(preset: models.AgentPreset) -> AgentPresetOut:
    out = AgentPresetOut.model_validate(preset)
    out.embed_path = f"/widget/agent?p={preset.token}"
    return out


@router.get("/presets", response_model=List[AgentPresetOut])
def list_presets(
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    presets = (
        db.query(models.AgentPreset)
        .filter(models.AgentPreset.user_id == current_user.id)
        .order_by(models.AgentPreset.created_at.desc())
        .all()
    )
    return [_with_embed(p) for p in presets]


@router.post("/presets", response_model=AgentPresetOut)
def create_preset(
    *,
    payload: AgentPresetIn,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    if payload.persona not in agent_service.PERSONAS_BY_ID:
        raise HTTPException(status_code=422, detail=f"Unknown persona '{payload.persona}'.")
    if not payload.name.strip():
        raise HTTPException(status_code=422, detail="Give the agent a name.")

    preset = models.AgentPreset(
        user_id=current_user.id,
        token=uuid.uuid4().hex[:16],
        **payload.model_dump(),
    )
    db.add(preset)
    db.commit()
    db.refresh(preset)
    return _with_embed(preset)


@router.put("/presets/{preset_id}", response_model=AgentPresetOut)
def update_preset(
    preset_id: int,
    *,
    payload: AgentPresetIn,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    preset = db.get(models.AgentPreset, preset_id)
    if not preset or preset.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Agent not found")
    if payload.persona not in agent_service.PERSONAS_BY_ID:
        raise HTTPException(status_code=422, detail=f"Unknown persona '{payload.persona}'.")
    for key, value in payload.model_dump().items():
        setattr(preset, key, value)
    db.commit()
    db.refresh(preset)
    return _with_embed(preset)


@router.delete("/presets/{preset_id}")
def delete_preset(
    preset_id: int,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    preset = db.get(models.AgentPreset, preset_id)
    if not preset or preset.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Agent not found")
    db.delete(preset)
    db.commit()
    return {"ok": True}


@router.get("/config/{token}", response_model=AgentPublicConfig, dependencies=[Depends(check_origin)])
def public_config(token: str, db: Session = Depends(deps.get_db)) -> Any:
    """The widget calls this. It returns what the avatar needs to look and talk
    like - never the owner's knowledge text."""
    preset = db.query(models.AgentPreset).filter(models.AgentPreset.token == token).first()
    if not preset or not preset.is_public:
        raise HTTPException(status_code=404, detail="No embedded agent at this link.")
    persona = agent_service.PERSONAS_BY_ID.get(preset.persona, agent_service.PERSONAS[0])
    return AgentPublicConfig(
        name=preset.name,
        persona={k: v for k, v in persona.items() if k != "system"},
        welcome=preset.welcome,
        accent=preset.accent,
        voice_lang=preset.voice_lang,
        voice_rate=preset.voice_rate,
        voice_pitch=preset.voice_pitch,
        avatar_glb=preset.avatar_glb,
        provider_note=(
            "Stub mode is on: these replies are scripted, not generated."
            if settings.AGENT_STUB
            else "Replies come from WriteLoop's free text provider, rate limited to "
            f"{settings.AGENT_RATE_PER_MINUTE} messages a minute per visitor."
        ),
    )


@router.post("/reply", response_model=AgentReplyOut, dependencies=[Depends(check_origin)])
def reply(
    payload: AgentReply,
    request: Request,
    db: Session = Depends(deps.get_db),
) -> Any:
    if not settings.AGENT_ENABLED:
        raise HTTPException(status_code=503, detail="The 3D agent is disabled on this server (AGENT_ENABLED=false).")

    message = (payload.message or "").strip()
    if len(message) < 1:
        raise HTTPException(status_code=422, detail="Say something first.")
    if len(message) > settings.AGENT_MAX_INPUT_CHARS:
        raise HTTPException(
            status_code=413,
            detail=f"Keep visitor messages under {settings.AGENT_MAX_INPUT_CHARS} characters.",
        )

    allowed, remaining = _limiter.take(
        _client_key(request), settings.AGENT_RATE_PER_MINUTE
    )
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=(
                f"This agent answers at most {settings.AGENT_RATE_PER_MINUTE} messages a minute per visitor, "
                "because the free text provider behind it is shared. Give it a few seconds."
            ),
        )

    preset = None
    if payload.preset:
        preset = db.query(models.AgentPreset).filter(models.AgentPreset.token == payload.preset).first()
        if not preset or not preset.is_public:
            raise HTTPException(status_code=404, detail="That embedded agent is not published any more.")

    if preset:
        persona_id = preset.persona
    else:
        # Unauthenticated ad-hoc chat from the studio preview: allow it, but only
        # with the server's own personas and no caller-supplied knowledge, so the
        # rate limiter is the only thing a visitor can move.
        persona_id = payload.persona if payload.persona in agent_service.PERSONAS_BY_ID else settings.AGENT_DEFAULT_PERSONA
    persona = agent_service.PERSONAS_BY_ID[persona_id]

    knowledge = preset.knowledge if preset else None
    started = time.time()
    try:
        spoken, tokens, provider = agent_service.answer(
            persona_id=persona_id,
            message=message,
            history=payload.history[-settings.AGENT_MAX_HISTORY_MESSAGES :],
            knowledge=knowledge,
            max_history=settings.AGENT_MAX_HISTORY_MESSAGES,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    took_ms = int((time.time() - started) * 1000)

    try:
        db.add(models.UsageLog(endpoint=f"/api/v1/agent/reply:{provider}", tokens=tokens))
        db.commit()
    except Exception:
        db.rollback()

    return AgentReplyOut(
        reply=spoken,
        provider=provider,
        tokens=tokens,
        persona=persona_id,
        # the saved preset's own voice wins over the persona default
        voice={
            "lang": preset.voice_lang if preset else persona["voice"]["lang"],
            "rate": preset.voice_rate if preset else persona["voice"]["rate"],
            "pitch": preset.voice_pitch if preset else persona["voice"]["pitch"],
        },
        suggestions=persona["starters"],
        took_ms=took_ms,
        remaining_this_minute=remaining,
    )
