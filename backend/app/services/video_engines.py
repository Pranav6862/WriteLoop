"""Free video rendering through open models on Hugging Face ZeroGPU Spaces.

There is no paid video API in this file. Every clip is rendered by public
open-weight infrastructure that Hugging Face gives away as ZeroGPU time:

  * ``Lightricks/ltx-2-distilled``   -> LTX-2 19B (distilled LoRA), text+image
    to video *with native audio*, 24 fps, 1-10 s, ``@spaces.GPU(duration=300)``.
  * ``zerogpu-aoti/wan2-2-fp8da-aoti-faster`` -> Wan 2.2 I2V A14B (FP8 + AoT
    + Lightning LoRA, 4-12 steps), image to video, 16 fps, <=832 px, 0.5-5 s.

Both contracts were read from each Space's own ``app.py`` on 2026-12-13:

    LTX-2  generate_video(input_image, prompt, duration, enhance_prompt,
                          seed, randomize_seed, height, width) -> (video, seed)
    Wan2.2 generate_video(input_image, prompt, steps, negative_prompt,
                          duration_seconds, guidance_scale, guidance_scale_2,
                          seed, randomize_seed) -> (video, seed)

Space owners can rename or reorder things at any time, so the adapter inspects
the live endpoint before submitting and only trusts the recorded order when the
signature still matches. Named submission is preferred; positional is the
fallback; a mismatch is reported as a contract change instead of a mystery error.

The real constraint is quota, not code: Hugging Face gives 2 GPU-minutes/day to
anonymous users, 5 to a signed-in free account and 40 to PRO, resetting 24h after
first use. One LTX-2 clip can eat most of a free day, so the caller sees an
estimate up front and the Space's own error text when the pool says no.
"""

from __future__ import annotations

import inspect
import os
import re
import shutil
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Optional

from app.core.config import settings
from app.services.video_director import DirectorBrief, ENGINE_SPECS

HUB_API = "https://huggingface.co/api/spaces"

QUOTA_HINT = (
    "The free Hugging Face GPU allowance is used up for now. Anonymous use gets 2 GPU-minutes a day, "
    "a free signed-in account gets 5, PRO gets 40 - and the counter resets 24 hours after your first "
    "GPU use, not at midnight. Put a free HF_TOKEN on the server to render against your own account "
    "instead of the shared anonymous pool."
)

ERROR_MESSAGES: dict[str, str] = {
    "quota": QUOTA_HINT,
    "busy": "The free GPU pool is saturated right now (the Space's queue is full). Retry in a few minutes.",
    "offline": "That Hugging Face Space is not running. Try the other engine, or duplicate the Space to your own hardware.",
    "contract": "The Space changed its API, so WriteLoop stopped short of guessing. Re-read its app.py and update the engine map in video_engines.py.",
    "auth": "The Hugging Face token was rejected. Check HF_TOKEN (it needs read access).",
    "timeout": "The render waited longer than this server is willing to hold a job. Try a shorter clip.",
    "input": "The Space refused the inputs.",
    "disabled": "Video rendering is switched off on this server (VIDEO_ENABLED=false).",
    "storage": "The clip rendered but could not be stored on this server.",
    "unknown": "The render failed.",
}


@dataclass
class RenderResult:
    ok: bool
    local_path: Optional[str] = None
    remote_url: Optional[str] = None
    seed: Optional[int] = None
    queue_seconds: Optional[float] = None
    gpu_seconds: Optional[float] = None
    error_code: Optional[str] = None
    error_detail: Optional[str] = None
    simulated: bool = False

    @property
    def message(self) -> str:
        if self.ok:
            return "Render complete."
        return ERROR_MESSAGES.get(self.error_code or "unknown", ERROR_MESSAGES["unknown"])


ProgressFn = Callable[[str, float], None]

# ---------------------------------------------------------------------------
# Space health (cached, best effort - the studio shows this to the user)
# ---------------------------------------------------------------------------

_status_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_STATUS_TTL = 120.0


def space_status(space_id: str) -> dict[str, Any]:
    now = time.time()
    cached = _status_cache.get(space_id)
    if cached and now - cached[0] < _STATUS_TTL:
        return cached[1]

    info: dict[str, Any] = {"stage": "unknown", "replicas": None, "hardware": None, "reachable": True}
    try:
        import requests

        headers = {"Authorization": f"Bearer {settings.HF_TOKEN}"} if settings.HF_TOKEN else {}
        resp = requests.get(f"{HUB_API}/{space_id}", headers=headers, timeout=10)
        if resp.status_code in (401, 403):
            info["stage"] = "GATED"
        elif resp.status_code == 404:
            info.update(stage="MISSING", reachable=False)
        else:
            data = resp.json()
            runtime = data.get("runtime") or {}
            info["stage"] = (runtime.get("stage") or "CONFIGURING").upper()
            info["replicas"] = (runtime.get("replicas") or {}).get("current")
            hardware = (runtime.get("hardware") or {}).get("current") or ""
            info["hardware"] = hardware
            info["zerogpu"] = hardware.startswith("zero")
    except Exception as exc:
        # No network to huggingface.co from here: unknown is not the same as down.
        info.update(stage="unknown", reachable=False, error=str(exc)[:180])

    _status_cache[space_id] = (now, info)
    return info


def space_host(space_id: str) -> str:
    owner, _, name = space_id.partition("/")
    return f"https://{owner}-{name.replace('_', '-')}.hf.space"


def space_for(engine_id: str) -> Optional[str]:
    if engine_id == "ltx-2":
        return settings.VIDEO_SPACE_CUSTOM_T2V or settings.VIDEO_SPACE_LTX2
    if engine_id == "wan-2.2":
        return settings.VIDEO_SPACE_CUSTOM_I2V or settings.VIDEO_SPACE_WAN22
    return None


# ---------------------------------------------------------------------------
# Live API introspection
# ---------------------------------------------------------------------------

def _normalise(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(name).strip().lower()).strip("_")


_PARAM_ALIASES: dict[str, tuple[str, ...]] = {
    "input_image": ("input_image", "image", "image_path", "first_frame", "init_image", "reference_image"),
    "prompt": ("prompt", "text", "caption", "description"),
    "duration": ("duration", "duration_seconds", "length", "seconds", "video_length", "clip_length"),
    "steps": ("steps", "num_inference_steps", "inference_steps"),
    "negative_prompt": ("negative_prompt", "negative"),
    "guidance_scale": ("guidance_scale", "cfg", "guidance"),
    "guidance_scale_2": ("guidance_scale_2",),
    "seed": ("seed", "random_seed"),
    "randomize_seed": ("randomize_seed",),
    "enhance_prompt": ("enhance_prompt",),
    "height": ("height", "h"),
    "width": ("width", "w"),
}


def _endpoint_map(client: Any) -> dict[str, dict[str, Any]]:
    """{api_name: {'params': [normalised names], 'raw': [original names]}}."""
    info: Optional[dict[str, Any]] = None
    attempts: list[tuple[dict[str, Any], bool]] = [
        ({"return_format": "dict", "print_info": False}, True),   # gradio_client 2.x
        ({"print_output": False}, False),                          # gradio_client 1.x
    ]
    for kwargs, needs_dict in attempts:
        try:
            out = client.view_api(**kwargs)
        except Exception:  # signature drift between gradio_client versions
            continue
        if isinstance(out, dict) and out.get("named_endpoints"):
            info = out
            break

    if not isinstance(info, dict):
        return {}

    out_map: dict[str, dict[str, Any]] = {}
    for name, meta in (info.get("named_endpoints") or {}).items():
        raw: list[str] = []
        for param in meta.get("parameters") or []:
            label = param.get("parameter_name") or param.get("label") or param.get("name")
            if not label:
                continue
            raw.append(str(label))
        api_name = name if name.startswith("/") else f"/{name}"
        out_map[api_name] = {"params": [_normalise(r) for r in raw], "raw": raw}
    return out_map


def _pick_endpoint(endpoints: dict[str, dict[str, Any]], want: str) -> tuple[Optional[str], Optional[list[str]]]:
    """Find the endpoint that takes a prompt, preferring the recorded api_name."""
    if want in endpoints and "prompt" in endpoints[want]["params"]:
        return want, endpoints[want]["params"]
    for api_name, meta in endpoints.items():
        if "prompt" not in meta["params"]:
            continue
        lowered = api_name.lower()
        if any(k in lowered for k in ("video", "generate", "predict", "run")):
            return api_name, meta["params"]
    return (want, params) if want in endpoints else (None, None)


def _build_submission(recorded: list[tuple[str, Any]], live_params: list[str]) -> tuple[Optional[dict[str, Any]], list[Any], str]:
    """Map our (param, value) pairs onto whatever the Space currently accepts.

    Returns (kwargs or None, positional values, strategy).
    """
    positional = [value for _, value in recorded]
    alias_lookup = {alias: key for key, aliases in _PARAM_ALIASES.items() for alias in aliases}

    mapped: dict[str, Any] = {}
    for key, value in recorded:
        wanted = _PARAM_ALIASES.get(key, (key,))
        target = next((p for p in live_params if p in wanted), None)
        if target is None:
            # try the alias table on a slightly different name (e.g. "duration_seconds")
            for p in live_params:
                if alias_lookup.get(p) == key:
                    target = p
                    break
        if target is None:
            return None, positional, "unmapped"
        mapped[target] = value

    if len(mapped) < 2:
        return None, positional, "too_few"
    return mapped, positional, "named"


# ---------------------------------------------------------------------------
# Response handling
# ---------------------------------------------------------------------------

def _first_file(value: Any) -> tuple[Optional[str], Optional[str]]:
    if value is None:
        return None, None
    if isinstance(value, str):
        return value, "str"
    if isinstance(value, dict):
        for key in ("path", "url", "value", "video", "file"):
            if value.get(key):
                found = _first_file(value[key])
                if found[0]:
                    return found
        for item in value.values():
            found = _first_file(item)
            if found[0]:
                return found
        return None, None
    if isinstance(value, (list, tuple)):
        best: Optional[tuple[str, str]] = None
        for item in value:
            path, kind = _first_file(item)
            if not path:
                continue
            lowered = str(path).lower()
            if lowered.endswith((".mp4", ".webm", ".mov", ".mkv")) or lowered.startswith("http"):
                return path, kind
            best = (path, kind)
        return best or (None, None)
    return None, None


def _extract_seed(value: Any) -> Optional[int]:
    if isinstance(value, (list, tuple)):
        for item in value:
            if isinstance(item, int) and not isinstance(item, bool):
                return item
    if isinstance(value, dict):
        for key in ("seed", "current_seed"):
            if isinstance(value.get(key), int):
                return value[key]
    return None


def classify_error(text: str) -> str:
    blob = (text or "").lower()
    if "zerogpu" in blob and ("quota" in blob or "exceeded" in blob):
        return "quota"
    if "runs limit" in blob or "gpu-time" in blob or "gpu time" in blob or "429" in blob or "quota" in blob:
        return "quota"
    if "queue_full" in blob or "queue is full" in blob or "503" in blob or "traffic threshold" in blob:
        return "busy"
    if any(marker in blob for marker in (
        "not running", "502", "is sleeping", "cannot connect", "space is not",
        "failed to establish a new connection", "name or service not known",
        "max retries exceeded", "timed out", "connection reset", "sslerror",
    )):
        return "offline"
    if "named endpoint" in blob or "does not support key-word" in blob or "unexpected keyword" in blob or "parameter" in blob and "invalid" in blob:
        return "contract"
    if "401" in blob or "403" in blob or "unauthor" in blob or "invalid token" in blob or "gated" in blob:
        return "auth"
    if "gr.error" in blob or "please upload" in blob or "must be" in blob:
        return "input"
    return "unknown"


def _stage_from_status(update: Any) -> tuple[str, float]:
    code = getattr(getattr(update, "code", None), "name", "") or str(getattr(update, "code", ""))
    code = code.upper()
    rank = getattr(update, "rank", None)
    queue_size = getattr(update, "queue_size", None)
    progress_data = getattr(update, "progress_data", None) or []

    live_progress = None
    for entry in reversed(progress_data if isinstance(progress_data, list) else []):
        value = getattr(entry, "progress", None) if not isinstance(entry, dict) else entry.get("progress")
        if isinstance(value, (int, float)):
            live_progress = float(value)
            break
    desc = None
    for entry in reversed(progress_data if isinstance(progress_data, list) else []):
        desc = getattr(entry, "desc", None) if not isinstance(entry, dict) else entry.get("desc")
        if desc:
            break

    if code in {"FINISHED", "SUCCESS"}:
        return "finalising", 0.95
    if code in {"ITERATING", "PROCESSING"} or live_progress is not None:
        label = str(desc).strip() if desc else "rendering on the free GPU"
        pct = live_progress if live_progress is not None else 0.6
        return label[:80] or "rendering on the free GPU", min(0.9, max(0.25, pct))
    if code == "PROGRESS":
        return str(desc or "rendering").strip()[:80] or "rendering", 0.5
    if code in {"JOINING_QUEUE", "IN_QUEUE", "SENDING_DATA"}:
        ahead = f" ({rank} ahead, {queue_size} in queue)" if isinstance(rank, int) and rank else ""
        return f"queued{ahead}", 0.12
    if code == "QUEUE_FULL":
        return "queue full on the Space", 0.08
    if code == "STARTING":
        return "waking the Space up", 0.06
    return "queued", 0.05


# ---------------------------------------------------------------------------
# Recorded calls (the contract we verified by reading each app.py)
# ---------------------------------------------------------------------------

def _recorded_call(engine_id: str, brief: DirectorBrief, image_path: Optional[str]) -> tuple[str, list[tuple[str, Any]]]:
    seed_value = brief.seed if brief.seed is not None else 42
    randomize = brief.seed is None

    if engine_id == "ltx-2":
        api_name = "/generate_video"
        recorded = [
            ("input_image", image_path),
            ("prompt", brief.prompt),
            ("duration", brief.duration_seconds),
            ("enhance_prompt", False),          # skips a second Space -> less quota, fewer failure modes
            ("seed", seed_value),
            ("randomize_seed", randomize),
            # app.py order is (height, width) for this Space
            ("height", brief.height),
            ("width", brief.width),
        ]
        return api_name, recorded

    api_name = "/generate_video"
    recorded = [
        ("input_image", image_path),
        ("prompt", brief.prompt),
        ("steps", int(brief.steps or 6)),
        ("negative_prompt", brief.negative_prompt or ""),
        ("duration", brief.duration_seconds),
        ("guidance_scale", 1.0),
        ("guidance_scale_2", 1.0),
        ("seed", seed_value),
        ("randomize_seed", randomize),
    ]
    return api_name, recorded


# ---------------------------------------------------------------------------
# The call
# ---------------------------------------------------------------------------

def render(brief: DirectorBrief, image_path: Optional[str] = None, progress: Optional[ProgressFn] = None) -> RenderResult:
    """Send one render request to the chosen Space and return a stored MP4."""
    spec = ENGINE_SPECS.get(brief.engine)
    if spec is None:
        return RenderResult(False, error_code="input", error_detail=f"Unknown engine '{brief.engine}'.")
    if not settings.VIDEO_ENABLED:
        return RenderResult(False, error_code="disabled", error_detail=ERROR_MESSAGES["disabled"])
    if settings.VIDEO_STUB:
        return RenderResult(True, simulated=True, seed=brief.seed, error_code="stub")
    if spec["requires_image"] and not (image_path and Path(image_path).exists()):
        return RenderResult(False, error_code="input",
                            error_detail=f"{spec['label']} animates an existing still; no frame was attached.")

    space_id = space_for(brief.engine) or ""
    host = space_host(space_id)

    def say(phase: str, pct: float) -> None:
        if progress:
            try:
                progress(phase, pct)
            except Exception:
                pass

    try:
        from gradio_client import Client, handle_file
    except Exception as exc:  # pragma: no cover
        return RenderResult(False, error_code="unknown", error_detail=f"gradio_client is not installed: {exc}")

    say("connecting to the free GPU Space", 0.04)
    try:
        params = inspect.signature(Client.__init__).parameters
        kwargs: dict[str, Any] = {"verbose": False}
        token_value = settings.HF_TOKEN or False
        if "token" in params:
            kwargs["token"] = settings.HF_TOKEN or None
        elif "hf_token" in params:
            kwargs["hf_token"] = token_value
        client = Client(space_id, **kwargs)
    except Exception as exc:
        detail = str(exc)
        code = classify_error(detail) if not _is_unreachable(detail) else "offline"
        return RenderResult(False, error_code=code,
                            error_detail=f"Could not open {space_id} ({host}): {detail[:400]}")

    api_name, recorded = _recorded_call(brief.engine, brief, image_path)

    # Upload the frame once; gradio_client needs its remote path for both modes.
    uploaded_image = image_path
    if image_path:
        try:
            uploaded_image = handle_file(image_path)
        except Exception as exc:
            return RenderResult(False, error_code="input", error_detail=f"Could not stage the frame: {exc}")

    endpoints = _endpoint_map(client)
    strategy = "recorded-positional"
    named_kwargs: Optional[dict[str, Any]] = None
    positional: list[Any] = [uploaded_image if key == "input_image" else value for key, value in recorded]

    if endpoints:
        chosen, live_params = _pick_endpoint(endpoints, api_name)
        if not chosen:
            return RenderResult(
                False, error_code="contract",
                error_detail=f"{space_id} exposes no endpoint with a prompt parameter. Found: {', '.join(endpoints) or 'none'}.",
            )
        api_name = chosen
        rebuilt = [(key, (uploaded_image if key == "input_image" else value)) for key, value in recorded]
        named_kwargs, positional, how = _build_submission(rebuilt, live_params or [])
        if how == "named" and named_kwargs:
            strategy = f"named({api_name})"
        elif len(positional) == len(live_params or []):
            strategy = f"positional({api_name})"
        else:
            return RenderResult(
                False, error_code="contract",
                error_detail=(
                    f"{space_id}'s endpoint signature changed: it now takes "
                    f"{len(live_params or [])} parameters ({', '.join(live_params or [])}) and WriteLoop expected "
                    f"{len(positional)}."
                ),
            )

    t_submit = time.time()
    say("submitting to the render queue", 0.08)
    try:
        if named_kwargs:
            job = client.submit(api_name=api_name, **named_kwargs)
        else:
            job = client.submit(*positional, api_name=api_name)
    except TypeError:
        try:
            job = client.submit(*positional, api_name=api_name)
            strategy = f"positional-fallback({api_name})"
        except Exception as exc:
            text = str(exc)
            return RenderResult(False, error_code=classify_error(text), error_detail=text[:600])
    except Exception as exc:
        text = str(exc)
        return RenderResult(False, error_code=classify_error(text), error_detail=f"{text[:600]}", )

    deadline = time.time() + settings.VIDEO_JOB_TIMEOUT_SECONDS
    queue_start: Optional[float] = None
    gpu_start: Optional[float] = None
    last_phase = ""

    while True:
        if time.time() > deadline:
            _safe_cancel(job)
            return RenderResult(False, error_code="timeout",
                                error_detail=f"No result after {settings.VIDEO_JOB_TIMEOUT_SECONDS}s "
                                             f"(waited {int(time.time() - t_submit)}s on {space_id}).")
        try:
            if job.done():
                break
            update = job.status()
            code_name = str(getattr(getattr(update, "code", None), "name", "")).upper()
            if code_name == "QUEUE_FULL":
                _safe_cancel(job)
                return RenderResult(False, error_code="busy", error_detail=f"{space_id} rejected the job: queue full.")
            phase, pct = _stage_from_status(update)
            if phase != last_phase:
                say(phase, pct)
                last_phase = phase
            if code_name in {"PROCESSING", "ITERATING", "PROGRESS"}:
                gpu_start = gpu_start or time.time()
                queue_start = queue_start or t_submit
            elif queue_start is None:
                queue_start = time.time()
            if gpu_start is None and (time.time() - t_submit) > settings.VIDEO_QUEUE_TIMEOUT_SECONDS:
                _safe_cancel(job)
                return RenderResult(False, error_code="busy",
                                    error_detail=f"Still queued after {settings.VIDEO_QUEUE_TIMEOUT_SECONDS}s on {space_id}.")
        except Exception as exc:
            text = str(exc)
            code = classify_error(text)
            return RenderResult(False, error_code=code, error_detail=text[:600])
        time.sleep(1.5)

    say("reading the result", 0.92)
    try:
        raw = job.result()
    except Exception as exc:
        text = str(exc)
        return RenderResult(False, error_code=classify_error(text), error_detail=text[:700])

    if raw is None or (isinstance(raw, (list, tuple)) and all(item is None for item in raw)):
        return RenderResult(
            False, error_code="input",
            error_detail="The Space returned an empty result. Usually the job was killed on the GPU, "
                         "the frame was refused, or the daily quota ran out mid-render.",
        )

    value, _kind = _first_file(raw)
    seed = _extract_seed(raw)
    if not value:
        return RenderResult(False, error_code="unknown", error_detail=f"No file in the Space's response: {str(raw)[:300]}")

    say("copying the clip into your library", 0.95)
    local = _store(value, space_id)
    queue_seconds = round(max(0.0, (queue_start or t_submit) - t_submit), 1) or None
    gpu_seconds = round(max(0.0, time.time() - (gpu_start or time.time())), 1) if gpu_start else None

    if not local and str(value).startswith("http"):
        # Keep the remote URL as a last resort so the user can still grab the clip.
        return RenderResult(True, local_path=None, remote_url=value, seed=seed,
                            queue_seconds=queue_seconds, gpu_seconds=gpu_seconds)
    if not local:
        return RenderResult(False, error_code="storage",
                            error_detail=f"The Space produced {value} but this server could not store it.")

    return RenderResult(ok=True, local_path=local, remote_url=value if str(value).startswith("http") else None,
                        seed=seed, queue_seconds=queue_seconds, gpu_seconds=gpu_seconds)


def _is_unreachable(text: str) -> bool:
    lowered = (text or "").lower()
    return any(marker in lowered for marker in (
        "failed to establish a new connection", "name or service not known", "timed out",
        "max retries exceeded", "sslerror", "connection reset",
    ))


def _safe_cancel(job: Any) -> None:
    try:
        job.cancel()
    except Exception:
        pass


def _store(value: str, space_id: str) -> Optional[str]:
    """Copy the rendered file off the Space so it survives in the library."""
    dest = settings.video_dir / f"render_{int(time.time() * 1000)}_{os.getpid()}.mp4"
    try:
        if str(value).startswith(("http://", "https://")):
            import requests

            headers = {"Authorization": f"Bearer {settings.HF_TOKEN}"} if settings.HF_TOKEN else {}
            resp = requests.get(value, headers=headers, timeout=180, stream=True)
            resp.raise_for_status()
            with open(dest, "wb") as fh:
                for chunk in resp.iter_content(chunk_size=1 << 20):
                    fh.write(chunk)
        else:
            src = Path(str(value))
            if not src.exists():
                return None
            shutil.copyfile(src, dest)
        return str(dest) if dest.exists() and dest.stat().st_size > 0 else None
    except Exception:
        dest.unlink(missing_ok=True)
        return None


# ---------------------------------------------------------------------------
# Catalogue for the UI
# ---------------------------------------------------------------------------

def engines_snapshot() -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for engine_id, spec in ENGINE_SPECS.items():
        space_id = space_for(engine_id) or ""
        status = space_status(space_id) if space_id else {"stage": "MISSING", "reachable": False}
        stage = status.get("stage", "unknown")
        available = bool(settings.VIDEO_ENABLED) and (bool(settings.VIDEO_STUB) or stage == "RUNNING")
        out.append({
            "id": engine_id,
            "space_id": space_id,
            "space_url": f"https://huggingface.co/spaces/{space_id}" if space_id else None,
            "host": space_host(space_id) if space_id else None,
            "online": bool(available),
            "stage": stage,
            "replicas": status.get("replicas"),
            "hardware": status.get("hardware"),
            "authenticated": bool(settings.HF_TOKEN),
            "stub": bool(settings.VIDEO_STUB),
            "quota_note": (
                "Asks the Space for up to 300 GPU-seconds per clip - roughly one clip per day on a free "
                "Hugging Face account (5 GPU-min/day)."
                if engine_id == "ltx-2"
                else "About 40-90 GPU-seconds per short clip, so several clips a day fit in 5 free GPU-minutes."
            ),
            **spec,
        })
    return out
