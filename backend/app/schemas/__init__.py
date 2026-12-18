from pydantic import BaseModel, EmailStr
from typing import Optional, List, Any, Dict
from datetime import datetime

class Token(BaseModel):
    access_token: str
    token_type: str

class TokenPayload(BaseModel):
    sub: Optional[int] = None

class UserBase(BaseModel):
    email: EmailStr
    full_name: Optional[str] = None

class UserCreate(UserBase):
    password: str

class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    password: Optional[str] = None

class User(UserBase):
    id: int
    is_active: bool
    is_admin: bool
    is_verified: bool = True
    created_at: datetime
    class Config:
        from_attributes = True

class TemplateBase(BaseModel):
    name: str
    description: Optional[str] = None
    category: str
    prompt_template: str
    inputs: List[Dict[str, Any]]

class TemplateCreate(TemplateBase):
    pass

class Template(TemplateBase):
    id: int
    is_active: bool
    class Config:
        from_attributes = True

class ContentCreate(BaseModel):
    template_id: Optional[int] = None
    category: str
    title: Optional[str] = None
    inputs: Dict[str, Any]
    prompt: Optional[str] = None

class Content(BaseModel):
    id: int
    user_id: int
    template_id: Optional[int] = None
    category: str
    title: Optional[str] = None
    inputs: Dict[str, Any]
    generated_text: str
    tokens_used: int
    provider: Optional[str] = None
    created_at: datetime
    class Config:
        from_attributes = True

class AnalyticsData(BaseModel):
    total_generations: int
    total_tokens: int
    category_breakdown: Dict[str, int]
    recent_activity: List[Content]


# ---------------------------------------------------------------------------
# Video studio (the headline feature)
# ---------------------------------------------------------------------------

class VideoCreate(BaseModel):
    subject: str
    title: Optional[str] = None
    mode: str = "text-to-video"          # text-to-video | image-to-video
    engine: Optional[str] = None          # ltx-2 | wan-2.2 (auto when omitted)
    camera_move: Optional[str] = None
    look: Optional[str] = None
    lens: Optional[str] = None
    motion: str = "natural"
    lock: Optional[str] = None
    aspect_ratio: str = "16:9"
    duration_seconds: float = 5.0
    audio: bool = True
    negative_prompt: Optional[str] = None
    seed: Optional[int] = None
    steps: Optional[int] = None
    asset_id: Optional[int] = None        # uploaded first frame
    image_url: Optional[str] = None       # or a public URL to use as the frame


class VideoJobOut(BaseModel):
    id: int
    title: str
    mode: str
    subject: str
    prompt: str
    engine: Optional[str] = None
    space_id: Optional[str] = None
    status: str
    phase: Optional[str] = None
    progress: float = 0.0
    camera_move: Optional[str] = None
    look: Optional[str] = None
    lens: Optional[str] = None
    motion: Optional[str] = None
    subject_lock: Optional[str] = None
    aspect_ratio: Optional[str] = None
    duration_seconds: Optional[float] = None
    audio: bool = True
    width: Optional[int] = None
    height: Optional[int] = None
    fps: Optional[int] = None
    seed: Optional[int] = None
    steps: Optional[int] = None
    negative_prompt: Optional[str] = None
    error_code: Optional[str] = None
    error_detail: Optional[str] = None
    video_url: Optional[str] = None
    remote_url: Optional[str] = None
    has_video: bool = False
    simulated: bool = False
    queue_seconds: Optional[float] = None
    gpu_seconds: Optional[float] = None
    settings_snapshot: Optional[Dict[str, Any]] = None
    created_at: datetime
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class VideoAssetOut(BaseModel):
    id: int
    filename: str
    url: str
    bytes: int


class EngineOut(BaseModel):
    id: str
    label: str
    space_id: str
    space_url: Optional[str] = None
    modes: List[str]
    min_duration: float
    max_duration: float
    fps: int
    audio: bool
    respects_aspect_ratio: bool
    requires_image: bool
    online: bool
    stage: str
    replicas: Optional[int] = None
    hardware: Optional[str] = None
    authenticated: bool = False
    stub: bool = False
    quota_note: Optional[str] = None


class QuotaOut(BaseModel):
    """The honest answer to 'how much of this is actually free?'."""
    model: str = "Hugging Face ZeroGPU"
    tiers: List[Dict[str, Any]]
    notes: List[str]
    configured_token: bool = False


class VideoCatalogOut(BaseModel):
    engines: List[EngineOut]
    catalog: Dict[str, Any]
    quota: QuotaOut
    video_enabled: bool = True


class AnalyticsDataV2(BaseModel):
    total_generations: int
    total_tokens: int
    category_breakdown: Dict[str, int]
    recent_activity: List[Content]
    total_videos: int = 0
    videos_succeeded: int = 0
    videos_rendered_seconds: float = 0.0
    videos_gpu_seconds: float = 0.0
    videos_in_queue_seconds: float = 0.0
    recent_videos: List[VideoJobOut] = []


# ---------------------------------------------------------------------------
# Embeddable 3D agent
# ---------------------------------------------------------------------------

class AgentPresetIn(BaseModel):
    name: str
    persona: str = "support-desk"
    knowledge: Optional[str] = None
    welcome: Optional[str] = None
    accent: str = "#3563ff"
    voice_lang: str = "en-US"
    voice_rate: float = 1.0
    voice_pitch: float = 1.0
    avatar_glb: Optional[str] = None


class AgentPresetOut(AgentPresetIn):
    id: int
    token: str
    is_public: bool
    created_at: datetime
    embed_path: Optional[str] = None

    class Config:
        from_attributes = True


class AgentPublicConfig(BaseModel):
    name: str
    persona: dict[str, Any]
    welcome: Optional[str] = None
    accent: str
    voice_lang: str
    voice_rate: float
    voice_pitch: float
    avatar_glb: Optional[str] = None
    provider_note: Optional[str] = None
