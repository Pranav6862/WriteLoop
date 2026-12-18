from pathlib import Path

from pydantic_settings import BaseSettings

# backend/ directory – used for local file storage defaults
BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    PROJECT_NAME: str = "WriteLoop – Free AI Video Studio"
    API_V1_STR: str = "/api/v1"
    SECRET_KEY: str = "db67dc6b4d522d51e83bab8c3fc60f3e66e9e7f1ebaed478f5e381c5a79ee0c3"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 8  # 8 days
    DATABASE_URL: str = "postgresql://pranav@localhost:5432/saas_db"
    OPENAI_API_KEY: str = "sk-placeholder"
    FRONTEND_URL: str = "https://write-loop.vercel.app"

    EMAILJS_SERVICE_ID: str = ""
    EMAILJS_TEMPLATE_ID: str = ""
    EMAILJS_PUBLIC_KEY: str = ""
    EMAILJS_PRIVATE_KEY: str = ""

    # ------------------------------------------------------------------
    # Feature #2 (supporting): free text generation.
    # "free ChatGPT" style generation via g4f, with an OpenAI fallback when
    # a real key is configured. This is deliberately a secondary feature –
    # the headline product is the video studio below.
    # ------------------------------------------------------------------
    TEXT_PROVIDERS: str = "g4f,openai"  # ordered fallback chain
    TEXT_REQUEST_TIMEOUT: int = 120

    # ------------------------------------------------------------------
    # Feature #2b: the embeddable 3D agent (public, therefore rate limited)
    # ------------------------------------------------------------------
    AGENT_ENABLED: bool = True
    AGENT_RATE_PER_MINUTE: int = 12
    AGENT_MAX_HISTORY_MESSAGES: int = 8
    AGENT_MAX_INPUT_CHARS: int = 700
    AGENT_DEFAULT_PERSONA: str = "studio-guide"
    # Local/dev only: answer from the persona itself so the 3D body, the
    # viseme timeline and the voice can be tested without a language model.
    # The widget labels these replies as a stub - it never passes them off as AI.
    AGENT_STUB: bool = False
    # When the whole free text chain fails, answer from the persona's own notes
    # instead of erroring out. The reply is labelled "offline" so the widget can
    # say so: a talking body that refuses to speak is worse than one that admits
    # it has no model attached.
    AGENT_OFFLINE_FALLBACK: bool = True
    # Comma-separated origins allowed to iframe the widget. "*" keeps it open,
    # which is what a public embed needs; lock it down on a busy deployment.
    AGENT_ALLOWED_ORIGINS: str = "*"

    # ------------------------------------------------------------------
    # Feature #1 (headline): free AI video studio.
    # Renders are done by open-source video models running on Hugging Face
    # ZeroGPU Spaces, called through their public Gradio API. No paid video
    # API is used anywhere in this code path.
    # ------------------------------------------------------------------
    VIDEO_ENABLED: bool = True
    # A *free* Hugging Face token raises the shared ZeroGPU allowance from the
    # anonymous 2 GPU-min/day to 5 GPU-min/day and puts you in a higher queue.
    HF_TOKEN: str = ""
    VIDEO_STORAGE_DIR: str = str(BACKEND_DIR / "storage")
    # Absolute base URL of this API, used to build playable video URLs.
    VIDEO_PUBLIC_BASE_URL: str = ""

    # Verified ZeroGPU Spaces (read their app.py before changing these).
    VIDEO_SPACE_LTX2: str = "Lightricks/ltx-2-distilled"
    VIDEO_SPACE_WAN22: str = "zerogpu-aoti/wan2-2-fp8da-aoti-faster"
    # Optional escape hatch: point at your own duplicated Space when the public
    # one is busy, e.g. "my-user/my-wan22-space".
    VIDEO_SPACE_CUSTOM_T2V: str = ""
    VIDEO_SPACE_CUSTOM_I2V: str = ""

    VIDEO_MAX_CONCURRENCY: int = 1          # shared GPU quota: keep this low
    VIDEO_MAX_ACTIVE_PER_USER: int = 1      # don't let one user eat the queue
    VIDEO_MAX_DURATION_SECONDS: float = 10.0
    VIDEO_JOB_TIMEOUT_SECONDS: int = 900
    VIDEO_QUEUE_TIMEOUT_SECONDS: int = 420
    VIDEO_STALE_AFTER_SECONDS: int = 1800
    VIDEO_MAX_UPLOAD_MB: int = 8
    # Try the next compatible engine when the first one is offline/busy.
    VIDEO_FALLBACK_TO_NEXT_ENGINE: bool = True
    # Local development without touching the shared ZeroGPU quota.
    VIDEO_STUB: bool = False

    class Config:
        case_sensitive = True
        env_file = ".env"

    @property
    def storage_path(self) -> Path:
        path = Path(self.VIDEO_STORAGE_DIR)
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def video_dir(self) -> Path:
        path = self.storage_path / "videos"
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def asset_dir(self) -> Path:
        path = self.storage_path / "assets"
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def text_provider_chain(self) -> list[str]:
        return [p.strip() for p in self.TEXT_PROVIDERS.split(",") if p.strip()]


settings = Settings()
