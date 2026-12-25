from sqlalchemy import Column, Integer, String, Boolean, DateTime, Float, ForeignKey, Text, JSON
from sqlalchemy.orm import relationship
from datetime import datetime
from app.db.database import Base

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    full_name = Column(String)
    is_active = Column(Boolean, default=True)
    is_admin = Column(Boolean, default=False)
    is_verified = Column(Boolean, default=False)
    verification_token = Column(String, index=True, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    
    contents = relationship("Content", back_populates="user")
    usage_logs = relationship("UsageLog", back_populates="user")
    videos = relationship(
        "VideoJob",
        back_populates="user",
        cascade="all, delete-orphan",
        order_by="VideoJob.created_at.desc()",
    )

class Template(Base):
    __tablename__ = "templates"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    description = Column(String)
    category = Column(String, nullable=False) # e.g. Blogs, Emails, Social Media
    prompt_template = Column(Text, nullable=False)
    inputs = Column(JSON) # e.g. [{"name": "topic", "label": "Topic", "type": "text"}]
    is_active = Column(Boolean, default=True)

class Content(Base):
    __tablename__ = "contents"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    template_id = Column(Integer, ForeignKey("templates.id"), nullable=True)
    category = Column(String, nullable=False)
    title = Column(String)
    inputs = Column(JSON) # user inputs used for generation
    generated_text = Column(Text, nullable=False)
    tokens_used = Column(Integer, default=0)
    provider = Column(String, nullable=True)  # which free text engine answered: "g4f" | "openai"
    created_at = Column(DateTime, default=datetime.utcnow)
    
    user = relationship("User", back_populates="contents")

class UsageLog(Base):
    __tablename__ = "usage_logs"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    endpoint = Column(String)
    tokens = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)
    
    user = relationship("User", back_populates="usage_logs")


class VideoJob(Base):
    """A single free AI video render.

    The pixels are produced by an open-source video model running on a public
    Hugging Face ZeroGPU Space (called through its Gradio API) – WriteLoop only
    owns the direction layer (prompt/camera/look assembly), the queue, the
    history and the delivery.
    """

    __tablename__ = "video_jobs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)

    # ---- the brief ----
    title = Column(String, default="Untitled clip")
    mode = Column(String, nullable=False, default="text-to-video")  # or image-to-video
    subject = Column(Text, nullable=False)          # what the user typed
    prompt = Column(Text, nullable=False)           # director-expanded final prompt
    negative_prompt = Column(Text, nullable=True)
    camera_move = Column(String, nullable=True)     # id from the director catalog
    look = Column(String, nullable=True)            # id from the director catalog
    lens = Column(String, nullable=True)
    motion = Column(String, nullable=True)          # pacing / energy
    aspect_ratio = Column(String, default="16:9")
    duration_seconds = Column(Float, default=5.0)
    audio = Column(Boolean, default=True)           # LTX-2 renders native sound
    subject_lock = Column(String, nullable=True)    # identity/geometry lock id
    image_path = Column(String, nullable=True)      # uploaded first frame (i2v)
    seed = Column(Integer, nullable=True)
    steps = Column(Integer, nullable=True)
    width = Column(Integer, nullable=True)
    height = Column(Integer, nullable=True)

    # ---- the render ----
    engine = Column(String, nullable=True)          # "ltx-2" | "wan-2.2"
    space_id = Column(String, nullable=True)        # Hugging Face Space that served it
    status = Column(String, default="queued", index=True)  # queued|running|succeeded|failed|cancelled
    phase = Column(String, nullable=True)           # human readable queue/GPU stage
    progress = Column(Float, default=0.0)
    error_code = Column(String, nullable=True)      # quota|offline|timeout|rejected|unknown
    error_detail = Column(Text, nullable=True)
    remote_url = Column(String, nullable=True)      # file URL on the Space
    video_path = Column(String, nullable=True)      # absolute path on this server
    video_filename = Column(String, nullable=True)
    simulated = Column(Boolean, default=False)      # stub mode – no real pixels

    # ---- honest telemetry (shown in the UI, used for analytics) ----
    queue_seconds = Column(Float, nullable=True)
    gpu_seconds = Column(Float, nullable=True)
    fps = Column(Integer, nullable=True)
    settings_snapshot = Column(JSON, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)

    user = relationship("User", back_populates="videos")


class VideoAsset(Base):
    """An uploaded still used as the first frame for image-to-video."""

    __tablename__ = "video_assets"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    filename = Column(String, nullable=False)
    path = Column(String, nullable=False)
    content_type = Column(String, nullable=True)
    bytes = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User")


class AgentPreset(Base):
    """A saved 3D agent a site owner can embed.

    `knowledge` stays on the server: the public embed only carries the opaque
    `token`, so a owner's support notes never end up in their page source.
    """

    __tablename__ = "agent_presets"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    token = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=False, default="My agent")
    persona = Column(String, nullable=False, default="support-desk")
    knowledge = Column(Text, nullable=True)
    welcome = Column(Text, nullable=True)
    accent = Column(String, default="#9E6636")
    voice_lang = Column(String, default="en-US")
    voice_rate = Column(Float, default=1.0)
    voice_pitch = Column(Float, default=1.0)
    avatar_glb = Column(String, nullable=True)   # optional rigged GLB (ARKit blendshapes)
    is_public = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User")
