from typing import Any
from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.api import deps
from app.db import models
from app.schemas import AnalyticsDataV2, VideoJobOut
from app.api.routes.videos import _to_out

router = APIRouter()


@router.get("/", response_model=AnalyticsDataV2)
def read_analytics(
    request: Request,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_user),
) -> Any:
    """Video-first usage overview, with the writer numbers kept alongside."""
    uid = current_user.id

    # ---- video (headline feature) ----
    total_videos = db.query(func.count(models.VideoJob.id)).filter(models.VideoJob.user_id == uid).scalar() or 0
    succeeded = db.query(func.count(models.VideoJob.id)).filter(
        models.VideoJob.user_id == uid, models.VideoJob.status == "succeeded"
    ).scalar() or 0
    rendered_seconds = float(db.query(func.coalesce(func.sum(models.VideoJob.duration_seconds), 0)).filter(
        models.VideoJob.user_id == uid, models.VideoJob.status == "succeeded"
    ).scalar() or 0)
    gpu_seconds = float(db.query(func.coalesce(func.sum(models.VideoJob.gpu_seconds), 0)).filter(
        models.VideoJob.user_id == uid
    ).scalar() or 0)
    queue_seconds = float(db.query(func.coalesce(func.sum(models.VideoJob.queue_seconds), 0)).filter(
        models.VideoJob.user_id == uid
    ).scalar() or 0)
    recent_videos = (
        db.query(models.VideoJob)
        .filter(models.VideoJob.user_id == uid)
        .order_by(models.VideoJob.created_at.desc())
        .limit(6)
        .all()
    )

    # ---- text (supporting feature) ----
    total_gens = db.query(models.Content).filter(models.Content.user_id == uid).count()
    total_tokens = db.query(func.sum(models.UsageLog.tokens)).filter(models.UsageLog.user_id == uid).scalar() or 0
    categories = (
        db.query(models.Content.category, func.count(models.Content.id))
        .filter(models.Content.user_id == uid)
        .group_by(models.Content.category)
        .all()
    )
    category_breakdown = {cat: count for cat, count in categories}
    recent = (
        db.query(models.Content)
        .filter(models.Content.user_id == uid)
        .order_by(models.Content.created_at.desc())
        .limit(5)
        .all()
    )

    return AnalyticsDataV2(
        total_generations=total_gens,
        total_tokens=total_tokens,
        category_breakdown=category_breakdown,
        recent_activity=recent,
        total_videos=total_videos,
        videos_succeeded=succeeded,
        videos_rendered_seconds=round(rendered_seconds, 1),
        videos_gpu_seconds=round(gpu_seconds, 1),
        videos_in_queue_seconds=round(queue_seconds, 1),
        recent_videos=[_to_out(job, request) for job in recent_videos],
    )
