"""Video job lifecycle: queue -> free ZeroGPU render -> stored MP4.

Rendering is slow (queue wait + 30-300s of shared GPU) so it never happens
inside the HTTP request. The API returns a job id, a worker thread owns the
render, and the frontend polls status. Only VIDEO_MAX_CONCURRENCY renders run at
once, because they all spend the *same* Hugging Face ZeroGPU quota.
"""

from __future__ import annotations

import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional

from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.database import SessionLocal
from app.db import models
from app.services import video_engines
from app.services.video_director import (
    DirectorBrief,
    ENGINE_SPECS,
    clamp_duration,
    estimate_quota_seconds,
    resolve_dimensions,
)

_slots = threading.BoundedSemaphore(max(1, settings.VIDEO_MAX_CONCURRENCY))


def _now() -> datetime:
    return datetime.utcnow()


def active_count(db: Session, user_id: int) -> int:
    return db.query(models.VideoJob).filter(
        models.VideoJob.user_id == user_id,
        models.VideoJob.status.in_(["queued", "running"]),
    ).count()


def enqueue(db: Session, user: models.User, brief: DirectorBrief, image_path: Optional[str], title: str) -> models.VideoJob:
    """Persist the request and hand it to a worker thread."""
    job = models.VideoJob(
        user_id=user.id,
        title=(title or "").strip()[:180] or "Untitled clip",
        mode=brief.mode,
        subject=brief.subject,
        prompt=brief.prompt,
        negative_prompt=brief.negative_prompt,
        camera_move=brief.camera_move,
        look=brief.look,
        lens=brief.lens,
        motion=brief.motion,
        subject_lock=brief.lock,
        image_path=image_path,
        aspect_ratio=brief.aspect_ratio,
        duration_seconds=brief.duration_seconds,
        audio=brief.audio,
        seed=brief.seed,
        steps=brief.steps,
        width=brief.width,
        height=brief.height,
        engine=brief.engine,
        space_id=video_engines.space_for(brief.engine),
        status="queued",
        phase="queued",
        progress=0.0,
        settings_snapshot={
            "warnings": brief.warnings,
            "estimated_gpu_seconds": estimate_quota_seconds(brief),
            "image_attached": bool(image_path),
        },
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    threading.Thread(target=_run_job, args=(job.id,), daemon=True).start()
    return job


def _set(job_id: int, **values) -> None:
    db = SessionLocal()
    try:
        job = db.get(models.VideoJob, job_id)
        if not job:
            return
        for key, value in values.items():
            setattr(job, key, value)
        db.commit()
    finally:
        db.close()


def _brief_from(job: models.VideoJob) -> DirectorBrief:
    return DirectorBrief(
        subject=job.subject,
        mode=job.mode,
        engine=job.engine or "ltx-2",
        camera_move=job.camera_move,
        look=job.look,
        lens=job.lens,
        motion=job.motion or "natural",
        lock=job.subject_lock,
        aspect_ratio=job.aspect_ratio or "16:9",
        duration_seconds=job.duration_seconds or 5.0,
        audio=bool(job.audio),
        negative_prompt=job.negative_prompt,
        seed=job.seed,
        steps=job.steps,
        width=job.width,
        height=job.height,
        prompt=job.prompt,
    )


def _run_job(job_id: int) -> None:
    db = SessionLocal()
    try:
        job = db.get(models.VideoJob, job_id)
        if not job:
            return
        brief = _brief_from(job)
        image_path = job.image_path
        has_image = bool(image_path and Path(image_path).exists())
        job_id_local = job.id
    finally:
        db.close()

    _set(job_id_local, phase="waiting for a free render slot")

    if not _slots.acquire(timeout=settings.VIDEO_JOB_TIMEOUT_SECONDS):
        _set(job_id_local, status="failed", phase="failed", error_code="busy",
             error_detail=f"No render slot freed up within {settings.VIDEO_JOB_TIMEOUT_SECONDS}s. "
                          "Other clips are using the shared free GPU - try again in a minute.")
        return

    try:
        _set(job_id_local, status="running", started_at=_now(),
             phase="opening a connection to the free GPU Space", progress=0.05)

        last: Optional[video_engines.RenderResult] = None
        plan = _attempt_order(brief, has_image)
        for index, engine_id in enumerate(plan):
            _apply_engine(brief, engine_id)
            _set(job_id_local, engine=engine_id, space_id=video_engines.space_for(engine_id),
                 duration_seconds=brief.duration_seconds, width=brief.width, height=brief.height,
                 audio=brief.audio, negative_prompt=brief.negative_prompt, steps=brief.steps)

            def on_progress(phase: str, pct: float, *, jid: int = job_id_local, engine: str = engine_id) -> None:
                _set(jid, phase=f"{engine} · {phase}", progress=round(pct, 2))

            last = video_engines.render(brief, image_path=image_path, progress=on_progress)

            if last.ok:
                _finish(job_id_local, last)
                return

            # User-facing problems (quota, bad input, changed Space API) are not
            # worth hammering a second engine with; infrastructure problems are.
            if last.error_code in {"quota", "input", "auth", "contract"}:
                break
            if not settings.VIDEO_FALLBACK_TO_NEXT_ENGINE or index + 1 >= len(plan):
                break
            _set(job_id_local, phase=f"{engine_id} could not serve it ({last.error_code}) – trying the next free engine")

        _fail(job_id_local, last)
    except Exception as exc:  # pragma: no cover - defensive
        _set(job_id_local, status="failed", phase="failed", error_code="unknown",
             error_detail=f"{exc}", finished_at=_now())
        raise
    finally:
        _slots.release()


def _apply_engine(brief: DirectorBrief, engine_id: str) -> None:
    """Re-clamp the brief to the limits of the engine we are about to use."""
    spec = ENGINE_SPECS[engine_id]
    brief.engine = engine_id
    brief.duration_seconds, _ = clamp_duration(engine_id, brief.duration_seconds)
    if spec["respects_aspect_ratio"]:
        brief.width, brief.height = resolve_dimensions(engine_id, brief.aspect_ratio)
    else:
        # Wan derives its frame size from the uploaded still.
        brief.width, brief.height = None, None
    brief.audio = bool(spec["audio"]) and brief.audio
    if engine_id == "wan-2.2":
        brief.steps = max(4, min(12, int(brief.steps or 6)))
        brief.negative_prompt = brief.negative_prompt or (
            "static image, no motion, warped anatomy, extra fingers, blurry, watermark, text"
        )
    else:
        brief.steps = None
    brief.prompt = _rebuild_prompt(brief)


def _rebuild_prompt(brief: DirectorBrief) -> str:
    from app.services.video_director import build_prompt

    return build_prompt(brief)


def _attempt_order(brief: DirectorBrief, has_image: bool = False) -> list[str]:
    order = [brief.engine, "wan-2.2" if brief.engine == "ltx-2" else "ltx-2"]
    out: list[str] = []
    for engine_id in order:
        spec = ENGINE_SPECS.get(engine_id)
        if not spec or engine_id in out:
            continue
        if brief.mode not in spec["modes"]:
            continue
        if spec["requires_image"] and not has_image:
            continue
        out.append(engine_id)
    return out or [brief.engine]


def _finish(job_id: int, result: video_engines.RenderResult) -> None:
    video_path = result.local_path
    filename = Path(video_path).name if video_path and Path(video_path).exists() else None
    _set(
        job_id,
        status="succeeded",
        phase="done",
        progress=1.0,
        video_path=video_path,
        video_filename=filename,
        remote_url=result.remote_url,
        seed=result.seed,
        queue_seconds=result.queue_seconds,
        gpu_seconds=result.gpu_seconds,
        simulated=bool(result.simulated),
        finished_at=_now(),
    )


def _fail(job_id: int, result: Optional[video_engines.RenderResult]) -> None:
    code = result.error_code if result else "unknown"
    detail = (result.error_detail if result else "") or ""
    message = video_engines.ERROR_MESSAGES.get(code, video_engines.ERROR_MESSAGES["unknown"])
    _set(job_id, status="failed", phase="failed", error_code=code, progress=0.0,
         error_detail=f"{message}\n\n{detail}".strip(), finished_at=_now())


def reap_stale(db: Session) -> int:
    """Fail jobs whose worker died with the process (e.g. server restart)."""
    cutoff = _now() - timedelta(seconds=settings.VIDEO_STALE_AFTER_SECONDS)
    stale = db.query(models.VideoJob).filter(
        models.VideoJob.status.in_(["queued", "running"]),
        models.VideoJob.created_at < cutoff,
    ).all()
    for job in stale:
        job.status = "failed"
        job.phase = "failed"
        job.error_code = "timeout"
        job.error_detail = (
            "This render never reported back - the server most likely restarted while the clip was "
            "on the GPU. Nothing was lost that you paid for: WriteLoop does not charge for renders."
        )
        job.finished_at = _now()
    if stale:
        db.commit()
    return len(stale)


def delete_files(job: models.VideoJob) -> None:
    for candidate in (job.video_path, job.image_path):
        if candidate:
            try:
                Path(candidate).unlink(missing_ok=True)
            except OSError:
                pass
