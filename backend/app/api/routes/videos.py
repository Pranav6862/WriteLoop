"""Free AI video studio endpoints.

`POST /api/v1/videos/` is the product: it takes a brief, runs it through the
Director layer, and queues a render on an open video model running on Hugging
Face ZeroGPU. Everything else here is the bookkeeping a creator expects: an
engine status board, the camera/look catalogue, the first-frame uploader, and a
personal library with the actual MP4.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, List, Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File
from fastapi.responses import FileResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api import deps
from app.core.config import settings
from app.db import models
from app.schemas import (
    EngineOut,
    QuotaOut,
    VideoAssetOut,
    VideoCatalogOut,
    VideoCreate,
    VideoJobOut,
)
from app.services import video_engines, video_jobs
from app.services.video_director import (
    ASPECT_RATIOS,
    CAMERA_MOVES,
    DEFAULT_NEGATIVE,
    ENGINE_SPECS,
    LENSES,
    LOOKS,
    MOTION_ENERGY,
    SUBJECT_LOCKS,
    catalog as director_catalog,
    make_brief,
)

router = APIRouter()

QUOTA_TIERS = [
    {"tier": "No Hugging Face account", "gpu_minutes_per_day": 2, "queue_priority": "low"},
    {"tier": "Free Hugging Face account", "gpu_minutes_per_day": 5, "queue_priority": "medium"},
    {"tier": "Hugging Face PRO", "gpu_minutes_per_day": 40, "queue_priority": "high",
     "beyond_quota": "$1 per 10 extra GPU-minutes from pre-paid credits"},
]

QUOTA_NOTES = [
    "The daily allowance resets 24 hours after your first GPU use, not at midnight.",
    "One LTX-2 clip asks the Space for up to 300 GPU-seconds, so a free account gets roughly one "
    "LTX-2 clip per day - or several short Wan 2.2 clips, which measured ~40s of GPU for a 3.5s shot.",
    "WriteLoop does not resell GPU. The compute is Hugging Face ZeroGPU's free tier and the weights "
    "are open (Wan 2.2 is Apache-2.0, LTX-2 is under the LTXW Open Weights License).",
    "Public Spaces can be busy, rate-limited or renamed by their owners; when that happens the "
    "studio says so instead of pretending the clip rendered.",
]


def _public_video_url(job: models.VideoJob, request: Optional[Request] = None, user_id: Optional[int] = None) -> Optional[str]:
    """Relative by default: the SPA runs on another origin (Vercel) and prefixes
    it with the API origin itself, so nothing ever points at localhost."""
    if job.video_filename:
        cache_bust = int(job.finished_at.timestamp()) if job.finished_at else int(time.time())
        path = f"{settings.API_V1_STR}/videos/{job.id}/file?v={job.id}-{cache_bust}"
        if user_id is not None:
            # the <video> element cannot send a Bearer header, so authenticate the URL
            path = f"{path}&mt={deps.create_media_token(user_id)}"
        base = (settings.VIDEO_PUBLIC_BASE_URL or "").rstrip("/")
        return f"{base}{path}" if base else path
    return job.remote_url


def _to_out(job: models.VideoJob, request: Optional[Request] = None, user_id: Optional[int] = None) -> VideoJobOut:
    data = VideoJobOut.model_validate(job)
    data.video_url = _public_video_url(job, request, user_id)
    data.has_video = bool(job.video_filename or job.remote_url)
    return data


@router.get("/catalog", response_model=VideoCatalogOut)
def read_catalog(
    request: Request,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    """Engines (with live Space status) + the director catalogue."""
    engines = [EngineOut.model_validate(e) for e in video_engines.engines_snapshot()]
    return VideoCatalogOut(
        engines=engines,
        catalog={**director_catalog(), "default_negative_prompt": DEFAULT_NEGATIVE},
        quota=QuotaOut(
            tiers=QUOTA_TIERS,
            notes=QUOTA_NOTES,
            configured_token=bool(settings.HF_TOKEN),
        ),
        video_enabled=bool(settings.VIDEO_ENABLED),
    )


@router.post("/assets", response_model=VideoAssetOut)
def upload_asset(
    file: UploadFile = File(...),
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    """Upload the still that image-to-video will animate."""
    content_type = (file.content_type or "").lower()
    if not content_type.startswith("image/"):
        raise HTTPException(status_code=415, detail="Upload a PNG or JPEG image to animate.")

    destination = settings.asset_dir / f"user_{current_user.id}_{Path(file.filename or 'frame.png').name}"
    written = 0
    limit = settings.VIDEO_MAX_UPLOAD_MB * 1024 * 1024
    with open(destination, "wb") as fh:
        while chunk := file.file.read(1 << 20):
            written += len(chunk)
            if written > limit:
                fh.close()
                destination.unlink(missing_ok=True)
                raise HTTPException(status_code=413, detail=f"Image is larger than {settings.VIDEO_MAX_UPLOAD_MB} MB.")
            fh.write(chunk)

    asset = models.VideoAsset(
        user_id=current_user.id,
        filename=file.filename or "frame.png",
        path=str(destination),
        content_type=content_type,
        bytes=written,
    )
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return VideoAssetOut(
        id=asset.id,
        filename=asset.filename,
        url=f"{settings.API_V1_STR}/videos/assets/{asset.id}/file?mt={deps.create_media_token(current_user.id)}",
        bytes=asset.bytes,
    )


@router.get("/assets/{asset_id}/file")
def read_asset_file(
    asset_id: int,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_media_user),
) -> Any:
    asset = db.get(models.VideoAsset, asset_id)
    if not asset or asset.user_id != current_user.id or not Path(asset.path).exists():
        raise HTTPException(status_code=404, detail="Image not found")
    return FileResponse(asset.path, media_type=asset.content_type or "image/png")


def _resolve_frame(db: Session, user: models.User, payload: VideoCreate) -> Optional[str]:
    """Return a local path for the first frame, from an upload or a URL."""
    if payload.asset_id:
        asset = db.get(models.VideoAsset, payload.asset_id)
        if not asset or asset.user_id != user.id:
            raise HTTPException(status_code=404, detail="That uploaded image is not on your account any more.")
        if not Path(asset.path).exists():
            raise HTTPException(status_code=410, detail="The uploaded frame was deleted server-side. Upload it again.")
        return asset.path

    if payload.image_url:
        parsed = urlparse(payload.image_url)
        if parsed.scheme not in ("http", "https"):
            raise HTTPException(status_code=400, detail="image_url must be an http(s) URL.")
        host = (parsed.hostname or "").lower()
        if host in {"localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254"} or host.startswith("10.") or host.startswith("192.168."):
            raise HTTPException(status_code=400, detail="Private network URLs are not fetched.")
        try:
            import requests

            resp = requests.get(payload.image_url, timeout=25, stream=True,
                                headers={"User-Agent": "WriteLoop/1.0 (video studio)"})
            resp.raise_for_status()
            ctype = (resp.headers.get("content-type") or "").lower()
            if not ctype.startswith("image/"):
                raise HTTPException(status_code=415, detail="That URL is not an image.")
            destination = settings.asset_dir / f"url_{abs(hash(payload.image_url))}.img"
            written = 0
            limit = settings.VIDEO_MAX_UPLOAD_MB * 1024 * 1024
            with open(destination, "wb") as fh:
                for chunk in resp.iter_content(chunk_size=1 << 20):
                    written += len(chunk)
                    if written > limit:
                        fh.close()
                        destination.unlink(missing_ok=True)
                        raise HTTPException(status_code=413, detail="That image is larger than the upload limit.")
                    fh.write(chunk)
            return str(destination)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Could not download that image: {exc}")

    return None


@router.post("/", response_model=VideoJobOut)
def create_video(
    *,
    request: Request,
    db: Session = Depends(deps.get_db),
    payload: VideoCreate,
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    if not settings.VIDEO_ENABLED:
        raise HTTPException(status_code=503, detail=video_engines.ERROR_MESSAGES["disabled"])

    subject = (payload.subject or "").strip()
    if len(subject) < 3:
        raise HTTPException(status_code=422, detail="Describe the shot in a few words first.")
    if len(subject) > 2500:
        raise HTTPException(status_code=422, detail="That brief is too long - keep the shot description under 2500 characters.")

    if payload.mode not in ("text-to-video", "image-to-video"):
        raise HTTPException(status_code=422, detail="mode must be text-to-video or image-to-video")
    if payload.engine and payload.engine not in ENGINE_SPECS:
        raise HTTPException(status_code=422, detail=f"Unknown engine '{payload.engine}'.")
    if payload.aspect_ratio not in {a["id"] for a in ASPECT_RATIOS}:
        raise HTTPException(status_code=422, detail=f"Unsupported aspect ratio. Use one of: {', '.join(a['id'] for a in ASPECT_RATIOS)}.")

    image_path = _resolve_frame(db, current_user, payload)
    mode = "image-to-video" if image_path and payload.mode == "image-to-video" else payload.mode

    if not image_path and (payload.engine == "wan-2.2" or mode == "image-to-video"):
        if payload.engine == "wan-2.2":
            raise HTTPException(
                status_code=422,
                detail="Wan 2.2 animates an existing still. Upload a first frame, or use LTX-2 which can start from text alone.",
            )

    if video_jobs.active_count(db, current_user.id) >= settings.VIDEO_MAX_ACTIVE_PER_USER:
        raise HTTPException(
            status_code=429,
            detail=(
                "You already have a clip rendering. Free ZeroGPU time is shared, so WriteLoop lets one "
                "clip run at a time per account - wait for it to finish (usually under 2 minutes)."
            ),
        )

    brief = make_brief(
        subject=subject,
        mode=mode,
        engine=payload.engine,
        camera_move=payload.camera_move,
        look=payload.look if payload.look is not None else "cinematic_kodak",
        lens=payload.lens,
        motion=payload.motion or "natural",
        lock=payload.lock,
        aspect_ratio=payload.aspect_ratio,
        duration_seconds=payload.duration_seconds,
        audio=payload.audio,
        negative_prompt=payload.negative_prompt,
        seed=payload.seed,
        steps=payload.steps,
        has_image=bool(image_path),
    )

    if not image_path and brief.mode == "image-to-video":
        brief = make_brief(
            subject=subject, mode="text-to-video", engine="ltx-2", camera_move=payload.camera_move,
            look=payload.look, lens=payload.lens, motion=payload.motion, lock=payload.lock,
            aspect_ratio=payload.aspect_ratio, duration_seconds=payload.duration_seconds,
            audio=payload.audio, negative_prompt=payload.negative_prompt, seed=payload.seed,
        )

    job = video_jobs.enqueue(db, current_user, brief, image_path, payload.title or subject[:60])
    out = _to_out(job, request, current_user.id)
    if out.settings_snapshot is None:
        out.settings_snapshot = {}
    out.settings_snapshot = {
        **(out.settings_snapshot or {}),
        "warnings": brief.warnings,
        "estimated_gpu_seconds": (job.settings_snapshot or {}).get("estimated_gpu_seconds"),
    }
    return out


@router.get("/", response_model=List[VideoJobOut])
def list_videos(
    request: Request,
    db: Session = Depends(deps.get_db),
    skip: int = 0,
    limit: int = 50,
    status_filter: Optional[str] = None,
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    query = db.query(models.VideoJob).filter(models.VideoJob.user_id == current_user.id)
    if status_filter:
        query = query.filter(models.VideoJob.status == status_filter)
    jobs = query.order_by(models.VideoJob.created_at.desc()).offset(skip).limit(min(limit, 200)).all()
    return [_to_out(job, request, current_user.id) for job in jobs]


@router.get("/stats")
def video_stats(
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    uid = current_user.id
    succeeded = db.query(func.count(models.VideoJob.id)).filter(
        models.VideoJob.user_id == uid, models.VideoJob.status == "succeeded").scalar() or 0
    total = db.query(func.count(models.VideoJob.id)).filter(models.VideoJob.user_id == uid).scalar() or 0
    seconds = db.query(func.coalesce(func.sum(models.VideoJob.duration_seconds), 0)).filter(
        models.VideoJob.user_id == uid, models.VideoJob.status == "succeeded").scalar() or 0
    gpu = db.query(func.coalesce(func.sum(models.VideoJob.gpu_seconds), 0)).filter(
        models.VideoJob.user_id == uid).scalar() or 0
    return {
        "total_jobs": total,
        "succeeded": succeeded,
        "clip_seconds": float(seconds),
        "gpu_seconds": float(gpu),
        "active": video_jobs.active_count(db, uid),
        "stub_mode": bool(settings.VIDEO_STUB),
        "authenticated": bool(settings.HF_TOKEN),
    }


@router.get("/{job_id}", response_model=VideoJobOut)
def read_video(
    job_id: int,
    request: Request,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    job = db.get(models.VideoJob, job_id)
    if not job or job.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Render not found")
    return _to_out(job, request, current_user.id)


@router.get("/{job_id}/file")
def read_video_file(
    job_id: int,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_media_user),
) -> Any:
    job = db.get(models.VideoJob, job_id)
    if not job or job.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Render not found")
    if not job.video_path or not Path(job.video_path).exists():
        raise HTTPException(status_code=410, detail="The finished clip is no longer stored on this server.")
    return FileResponse(job.video_path, media_type="video/mp4", filename=job.video_filename or f"writeloop-{job.id}.mp4")


@router.delete("/{job_id}")
def delete_video(
    job_id: int,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    job = db.get(models.VideoJob, job_id)
    if not job or job.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Render not found")
    if job.status in ("queued", "running"):
        job.status = "cancelled"
        job.phase = "cancelled"
        job.finished_at = video_jobs._now()
        video_jobs.delete_files(job)
        db.commit()
        return {"ok": True, "status": "cancelled"}
    video_jobs.delete_files(job)
    db.delete(job)
    db.commit()
    return {"ok": True, "status": "deleted"}
