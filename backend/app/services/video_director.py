"""WriteLoop's Director layer.

Everything in this module is *deterministic prompt assembly*: it turns a short
brief ("a coffee shop at 6am") plus a chosen camera move, look and lens into the
kind of long, motion-first prompt that open video models (Wan 2.2, LTX-2)
actually respond to.

Why this exists: on Higgsfield the same job is done by their preset/UI layer on
top of rented models. Here the layer is open code, and the model underneath is
open weights running on Hugging Face ZeroGPU. No claim is made that WriteLoop
"controls" the camera the way a trained motion LoRA does – it directs it through
the prompt grammar these models were trained on, plus hard limits
(resolution/duration) that keep each render inside the free GPU quota.
"""

from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Any, Optional

# ---------------------------------------------------------------------------
# Camera moves. Names follow the industry vocabulary creators already know
# (dolly, crash zoom, vertigo, orbit, FPV, whip pan …) so a shot list written
# for any studio tool ports over unchanged.
# ---------------------------------------------------------------------------
CAMERA_MOVES: list[dict[str, str]] = [
    # --- approach / reveal ---
    {"id": "slow_push_in", "group": "Approach", "label": "Slow Push In",
     "use": "Build intimacy, land an emotional beat.",
     "prompt": "the camera pushes in slowly and steadily toward the subject with a smooth motorised dolly, no shake, background falling out of focus"},
    {"id": "dolly_in", "group": "Approach", "label": "Dolly In",
     "use": "Product hero, realisation moments.",
     "prompt": "a clean dolly-in on a track, constant speed, the subject growing in frame while the parallax of the room shifts behind it"},
    {"id": "crash_zoom_in", "group": "Approach", "label": "Crash Zoom In",
     "use": "Punch-in for impact, reactions, memes.",
     "prompt": "a sudden fast crash zoom straight into the subject's face, motion blur on the edges, landing tight and holding"},
    {"id": "reveal_pull_out", "group": "Reveal", "label": "Pull Out Reveal",
     "use": "Context flips, scale, endings.",
     "prompt": "start on a tight detail and pull backwards to reveal the full environment, the reveal landing on a wide, complete composition"},
    {"id": "dolly_zoom_vertigo", "group": "Reveal", "label": "Dolly Zoom (Vertigo)",
     "use": "Dread, unease, dissociation.",
     "prompt": "a dolly zoom: the camera moves back while the lens zooms in, the subject stays the same size and the background warps and stretches away behind them"},
    {"id": "aerial_reveal", "group": "Aerial", "label": "Aerial Reveal",
     "use": "Establishing shots, travel, scale.",
     "prompt": "a high aerial shot rising and tilting down to reveal the landscape below, vast depth, slow drift"},
    {"id": "fpv_drone_pass", "group": "Aerial", "label": "FPV Drone Pass",
     "use": "Energy, action, sport, real estate.",
     "prompt": "an FPV drone shot diving and carving through the scene at speed, banking around obstacles, continuous unbroken motion"},
    {"id": "crane_up", "group": "Aerial", "label": "Crane Up",
     "use": "Grandeur, finale lift-off.",
     "prompt": "a crane shot rising smoothly from eye level up and away, the subject shrinking into a wider geometry"},
    {"id": "overhead_top_down", "group": "Aerial", "label": "Overhead Top-Down",
     "use": "Food, flat lays, process shots.",
     "prompt": "a locked top-down overhead view with the camera looking straight at the floor or table, hands entering frame and objects moving across it"},

    # --- around the subject ---
    {"id": "orbit_360", "group": "Orbit", "label": "360 Orbit",
     "use": "Product turntable, hero spin.",
     "prompt": "the camera orbits in a full circle around the subject at a constant radius, the subject staying pinned in the centre of frame"},
    {"id": "arc_left", "group": "Orbit", "label": "Arc Left",
     "use": "Portrait drama, sneaker/apparel drops.",
     "prompt": "a quarter-arc tracking shot sweeping to the left around the subject, smooth and slow, foreground parallax sliding past"},
    {"id": "arc_right", "group": "Orbit", "label": "Arc Right",
     "use": "Same, mirrored.",
     "prompt": "a quarter-arc tracking shot sweeping to the right around the subject, smooth and slow, foreground parallax sliding past"},
    {"id": "bullet_time", "group": "Specialty", "label": "Bullet Time",
     "use": "Freeze-frame spectacle.",
     "prompt": "time freezes on the subject while the camera sweeps around them in an arc, particles and droplets hanging motionless in the air"},
    {"id": "snorricam", "group": "Specialty", "label": "Snorricam",
     "use": "Panic, intoxication, pursuit.",
     "prompt": "a body-mounted snorricam: the subject stays locked in frame while the background spins and streaks past behind them"},
    {"id": "eyes_in_pov", "group": "Specialty", "label": "Eyes In (POV)",
     "use": "First-person immersion, UGC feel.",
     "prompt": "a first-person point of view shot from the subject's eyes, hands occasionally entering frame, head-turn motion at the edges"},

    # --- travel / follow ---
    {"id": "tracking_follow", "group": "Travel", "label": "Tracking Follow",
     "use": "Walking shots, testimonial b-roll.",
     "prompt": "the camera tracks alongside the subject at a matched walking pace, keeping them in the same position in frame, the street sliding behind"},
    {"id": "lead_track", "group": "Travel", "label": "Lead Track",
     "use": "Moving forward through spaces.",
     "prompt": "the camera moves backwards in front of the subject, leading them through the space while keeping them centred and in focus"},
    {"id": "steadicam_one_shot", "group": "Travel", "label": "Steadicam One-Take",
     "use": "Long-form flows, tour of a place.",
     "prompt": "a single unbroken steadicam take gliding through doorways and past people, flowing from one area into the next with no cuts"},
    {"id": "whip_pan", "group": "Travel", "label": "Whip Pan",
     "use": "Transitions, comedy beats.",
     "prompt": "a fast whip pan with heavy horizontal motion blur that settles on the new subject and holds steady"},
    {"id": "dutch_drift", "group": "Travel", "label": "Dutch Angle Drift",
     "use": "Tension, music video.",
     "prompt": "a tilted dutch angle that slowly rotates back towards level as the camera drifts sideways"},

    # --- feel / hold ---
    {"id": "locked_off", "group": "Hold", "label": "Locked-Off Tripod",
     "use": "Dialogue, before/after, timelapse.",
     "prompt": "a completely static locked-off tripod frame, nothing in the camera moves, all motion happening inside the composition"},
    {"id": "handheld_follow", "group": "Hold", "label": "Handheld",
     "use": "Authentic UGC, documentary.",
     "prompt": "natural handheld camera with small reframing corrections and micro-shake, like an operator following the action on a shoulder rig"},
    {"id": "rack_focus", "group": "Hold", "label": "Rack Focus",
     "use": "Redirect attention in one frame.",
     "prompt": "a rack focus that starts sharp on the foreground element and smoothly transfers sharpness to the subject behind it"},

    # --- time ---
    {"id": "slow_motion", "group": "Time", "label": "Slow Motion",
     "use": "Product pours, sport, emotion.",
     "prompt": "the action plays in slowed time, every movement weighty and extended, droplets and fabric moving through the air"},
    {"id": "hyperlapse", "group": "Time", "label": "Hyperlapse",
     "use": "City energy, journeys.",
     "prompt": "a hyperlapse: the camera advances through the scene in accelerated time, crowds and clouds streaking past with stable framing"},
]

# ---------------------------------------------------------------------------
# Looks / grading
# ---------------------------------------------------------------------------
LOOKS: list[dict[str, str]] = [
    {"id": "cinematic_kodak", "label": "Cinematic Film (Kodak 250)", "use": "Default for brand films",
     "prompt": "shot on 35mm Kodak film stock, warm natural skin tones, soft rolled-off highlights, gentle halation, shallow depth of field, cinematic colour grade"},
    {"id": "blockbuster_teal", "label": "Blockbuster Teal & Orange", "use": "Trailers, action",
     "prompt": "teal-and-orange blockbuster grade, high contrast, cool shadows against warm skin, crisp specular highlights"},
    {"id": "neon_night", "label": "Neon Night", "use": "Music video, city, gaming",
     "prompt": "night scene lit by neon signage in magenta and cyan, wet reflections on asphalt, volumetric haze around the light sources"},
    {"id": "documentary_natural", "label": "Natural Documentary", "use": "B-roll, founder stories",
     "prompt": "available light documentary look, neutral ungraded colour, honest textures, slight camera breathing"},
    {"id": "high_key_commercial", "label": "High-Key Commercial", "use": "E-commerce, product, beauty",
     "prompt": "bright high-key studio lighting, clean white seamless background, even softbox wrap, tack-sharp product detail, commercial advertising finish"},
    {"id": "golden_hour", "label": "Golden Hour", "use": "Travel, lifestyle, fashion",
     "prompt": "low warm sun at golden hour, long shadows, backlight rim on the subject, dust and pollen glowing in the air"},
    {"id": "moody_noir", "label": "Hard-Light Noir", "use": "Drama, suspense",
     "prompt": "high-contrast noir lighting, single hard key, deep crushed blacks, venetian-blind shadows, desaturated except for one accent colour"},
    {"id": "analog_super8", "label": "Analog / Super-8", "use": "Nostalgia, fashion, memory",
     "prompt": "vintage Super-8 texture with visible film grain, gate weave, slightly blown highlights and faded colour"},
    {"id": "render_3d", "label": "Clean 3D Render", "use": "Tech, product concept, motion design",
     "prompt": "physically based 3D render, studio HDRI reflections, matte surfaces with subtle imperfections, motion-design camera easing"},
    {"id": "anime_cel", "label": "Anime / Cel-Shaded", "use": "Storytelling, music",
     "prompt": "2D anime cel shading, clean line art, limited-frame animation feel, painted background, expressive key poses"},
]

LENSES: list[dict[str, str]] = [
    {"id": "ultrawide_14", "label": "14mm Ultra-Wide", "prompt": "ultra-wide 14mm lens with exaggerated perspective and deep focus"},
    {"id": "wide_24", "label": "24mm", "prompt": "24mm wide-angle lens, environmental framing, moderate depth of field"},
    {"id": "classic_35", "label": "35mm", "prompt": "35mm lens, natural reportage perspective"},
    {"id": "standard_50", "label": "50mm", "prompt": "50mm standard lens, neutral perspective, f/2 shallow depth of field"},
    {"id": "portrait_85", "label": "85mm Portrait", "prompt": "85mm portrait lens at f/1.8, compressed background, creamy bokeh"},
    {"id": "macro_100", "label": "100mm Macro", "prompt": "100mm macro lens, extreme surface detail, razor-thin focal plane"},
    {"id": "anamorphic", "label": "Anamorphic", "prompt": "anamorphic lens with horizontal blue flares, oval bokeh and cinematic distortion"},
]

MOTION_ENERGY: list[dict[str, str]] = [
    {"id": "still", "label": "Still", "prompt": "very slow, restrained movement, almost nothing shifts"},
    {"id": "subtle", "label": "Subtle", "prompt": "subtle, gentle motion with soft easing at the start and end"},
    {"id": "natural", "label": "Natural", "prompt": "natural real-time motion with believable weight and inertia"},
    {"id": "energetic", "label": "Energetic", "prompt": "fast, energetic movement with strong momentum"},
    {"id": "explosive", "label": "Explosive", "prompt": "high-velocity dynamic motion, rapid direction changes, impact frames"},
]

SUBJECT_LOCKS: list[dict[str, str]] = [
    {"id": "lock_face", "label": "Keep the face identical",
     "prompt": "the person's face, hairstyle and clothing stay exactly as in the reference image, no identity drift, no warping of the features"},
    {"id": "lock_product", "label": "Keep the product identical",
     "prompt": "the product keeps its exact shape, logo, label text and proportions throughout the shot, only the camera and light move"},
    {"id": "lock_scene", "label": "Keep the scene geometry",
     "prompt": "the layout of the room and the position of every object stay consistent, nothing appears or disappears"},
]

ASPECT_RATIOS: list[dict[str, str]] = [
    {"id": "16:9", "label": "16:9 Landscape", "use": "YouTube, X, LinkedIn, web hero"},
    {"id": "9:16", "label": "9:16 Vertical", "use": "Reels, Shorts, TikTok"},
    {"id": "1:1", "label": "1:1 Square", "use": "Feed posts"},
    {"id": "4:5", "label": "4:5 Portrait", "use": "Instagram feed"},
    {"id": "2.39:1", "label": "2.39:1 Scope", "use": "Trailer / cinematic"},
]

# LTX-2 quantises to multiples of 32; keep the pixel count modest so a single
# clip stays affordable inside the free ZeroGPU daily allowance.
LTX2_DIMENSIONS: dict[str, tuple[int, int]] = {
    "16:9": (768, 448),
    "9:16": (448, 768),
    "1:1": (576, 576),
    "4:5": (512, 640),
    "2.39:1": (768, 320),
}


@dataclass
class DirectorBrief:
    """Validated, engine-ready description of one requested clip."""
    subject: str
    mode: str = "text-to-video"
    engine: str = "ltx-2"
    camera_move: Optional[str] = None
    look: Optional[str] = "cinematic_kodak"
    lens: Optional[str] = None
    motion: str = "natural"
    lock: Optional[str] = None
    aspect_ratio: str = "16:9"
    duration_seconds: float = 5.0
    audio: bool = True
    negative_prompt: Optional[str] = None
    seed: Optional[int] = None
    steps: Optional[int] = None
    prompt: str = ""
    width: Optional[int] = None
    height: Optional[int] = None
    warnings: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


_BY_ID = {
    "camera": {c["id"]: c for c in CAMERA_MOVES},
    "look": {l["id"]: l for l in LOOKS},
    "lens": {l["id"]: l for l in LENSES},
    "motion": {m["id"]: m for m in MOTION_ENERGY},
    "lock": {s["id"]: s for s in SUBJECT_LOCKS},
}

ENGINE_SPECS: dict[str, dict[str, Any]] = {
    "ltx-2": {
        "label": "LTX-2 (fast, with sound)",
        "modes": ["text-to-video", "image-to-video"],
        "min_duration": 1.0,
        "max_duration": 10.0,
        "fps": 24,
        "audio": True,
        "respects_aspect_ratio": True,
        "requires_image": False,
        "max_pixels": 768 * 448,
        # The Space asks ZeroGPU for up to 300s per call:
        "gpu_seconds_per_call": 300.0,
    },
    "wan-2.2": {
        "label": "Wan 2.2 14B (image-to-video)",
        "modes": ["image-to-video"],
        "min_duration": 0.5,
        "max_duration": 5.0,
        "fps": 16,
        "audio": False,
        "respects_aspect_ratio": False,  # output follows the uploaded frame
        "requires_image": True,
        "max_pixels": 832 * 480,
        # Measured: ~40s of end-to-end time for a 3.5s 832x480 clip at 6 steps.
        "gpu_seconds_per_call": 60.0,
    },
}

DEFAULT_NEGATIVE = (
    "static image, frozen frame, no motion, warped anatomy, extra fingers, "
    "deformed hands, melted face, flickering, jitter, morphing objects, "
    "blurry, low quality, jpeg artefacts, watermark, subtitles, on-screen text, "
    "border, stills slideshow"
)


def _pick(kind: str, value: Optional[str]) -> Optional[dict[str, str]]:
    if not value:
        return None
    entry = _BY_ID[kind].get(value)
    if entry is None and kind == "camera":
        # tolerate label-shaped input from older clients
        entry = next((c for c in CAMERA_MOVES if c["label"].lower() == str(value).lower()), None)
    return entry


def resolve_dimensions(engine: str, aspect_ratio: str) -> tuple[Optional[int], Optional[int]]:
    spec = ENGINE_SPECS.get(engine, ENGINE_SPECS["ltx-2"])
    if not spec["respects_aspect_ratio"]:
        return None, None
    return LTX2_DIMENSIONS.get(aspect_ratio, LTX2_DIMENSIONS["16:9"])


def clamp_duration(engine: str, seconds: float) -> tuple[float, Optional[str]]:
    spec = ENGINE_SPECS.get(engine, ENGINE_SPECS["ltx-2"])
    warning = None
    value = float(seconds or spec["max_duration"])
    if value > spec["max_duration"]:
        warning = (
            f"{spec['label']} tops out at {spec['max_duration']:g}s per clip on the free "
            f"ZeroGPU quota, so the render was clamped to {spec['max_duration']:g}s."
        )
        value = spec["max_duration"]
    if value < spec["min_duration"]:
        value = spec["min_duration"]
    return round(value, 1), warning


def pick_engine(mode: str, preferred: Optional[str] = None, has_image: bool = False) -> str:
    """Choose an engine. Text-to-video only works on LTX-2 for now."""
    order = [preferred] if preferred else []
    order += ["ltx-2", "wan-2.2"]
    for candidate in order:
        if not candidate:
            continue
        spec = ENGINE_SPECS.get(candidate)
        if not spec:
            continue
        if mode not in spec["modes"]:
            continue
        if spec["requires_image"] and not has_image:
            continue
        return candidate
    return "ltx-2"


def build_prompt(brief: DirectorBrief) -> str:
    """Assemble the final model prompt. Order matters: models weight the
    subject and the primary camera move first, grade and constraints last."""
    parts: list[str] = [brief.subject.strip().rstrip(".")]

    camera = _pick("camera", brief.camera_move)
    if camera:
        parts.append(camera["prompt"])
    else:
        parts.append(
            "a deliberate cinematic camera move with smooth acceleration and deceleration, "
            "steady horizon, natural parallax between foreground and background"
        )

    energy = _pick("motion", brief.motion) or _BY_ID["motion"]["natural"]
    parts.append(energy["prompt"])

    lens = _pick("lens", brief.lens)
    if lens:
        parts.append(lens["prompt"])

    look = _pick("look", brief.look)
    if look:
        parts.append(look["prompt"])

    if brief.mode == "image-to-video":
        parts.append(
            "the first frame matches the supplied image exactly, then the shot animates "
            "from it with continuous, physically plausible motion"
        )

    lock = _pick("lock", brief.lock)
    if lock:
        parts.append(lock["prompt"])

    parts.append("physically accurate motion, consistent geometry, no cuts, no morphing")
    if brief.audio:
        parts.append(
            "synchronised ambient sound design and room tone matched to the action, no music video editing"
        )

    # LTX-2's own UI tells users "the more elaborate the better" – so a rich,
    # comma-joined brief is the right shape, not a terse sentence.
    return ", ".join(p for p in parts if p).strip()


def make_brief(
    *,
    subject: str,
    mode: str = "text-to-video",
    engine: Optional[str] = None,
    camera_move: Optional[str] = None,
    look: Optional[str] = "cinematic_kodak",
    lens: Optional[str] = None,
    motion: str = "natural",
    lock: Optional[str] = None,
    aspect_ratio: str = "16:9",
    duration_seconds: float = 5.0,
    audio: bool = True,
    negative_prompt: Optional[str] = None,
    seed: Optional[int] = None,
    steps: Optional[int] = None,
    has_image: bool = False,
) -> DirectorBrief:
    warnings: list[str] = []

    if mode not in ("text-to-video", "image-to-video"):
        mode = "image-to-video" if has_image else "text-to-video"

    chosen = pick_engine(mode, engine, has_image)
    if engine and chosen != engine:
        spec = ENGINE_SPECS.get(engine, {})
        reason = (
            "needs a first frame (it animates a still, it does not invent one)"
            if spec.get("requires_image") and not has_image
            else f"does not do {mode}"
        )
        warnings.append(
            f"{spec.get('label', engine)} {reason} – this clip was routed to "
            f"{ENGINE_SPECS[chosen]['label']} instead."
        )

    if aspect_ratio not in ASPECT_BY_ID and chosen == "ltx-2":
        warnings.append(f"Aspect {aspect_ratio} is not in the supported set; rendering 16:9.")
        aspect_ratio = "16:9"

    duration, clamp_warning = clamp_duration(chosen, duration_seconds)
    if clamp_warning:
        warnings.append(clamp_warning)

    spec = ENGINE_SPECS[chosen]
    if not spec["audio"] and audio:
        warnings.append(f"{spec['label']} renders silent video – sound is only available on LTX-2 today.")
        audio = False

    width, height = resolve_dimensions(chosen, aspect_ratio)
    if chosen == "wan-2.2":
        # Wan resizes the uploaded frame itself; mirror its 832/480 rule so the
        # UI can tell the user what they will actually get.
        width, height = 832, 480

    if spec["requires_image"] and not has_image:
        warnings.append("Wan 2.2 animates an existing still, so upload a first frame or switch engine.")

    steps_value = steps
    if chosen == "wan-2.2":
        steps_value = max(4, min(12, int(steps or 6)))  # Lightning LoRA: 4-8 is the sweet spot
    elif steps_value is None:
        steps_value = None  # LTX-2's Space has no steps control – distilled 8-step path

    brief = DirectorBrief(
        subject=subject.strip(),
        mode=mode,
        engine=chosen,
        camera_move=camera_move if _pick("camera", camera_move) else None,
        look=look if _pick("look", look) else None,
        lens=lens if _pick("lens", lens) else None,
        motion=motion if _pick("motion", motion) else "natural",
        lock=lock if _pick("lock", lock) else None,
        aspect_ratio=aspect_ratio,
        duration_seconds=duration,
        audio=audio,
        negative_prompt=(negative_prompt or DEFAULT_NEGATIVE) if chosen == "wan-2.2" else negative_prompt,
        seed=seed,
        steps=steps_value,
        width=width,
        height=height,
        warnings=warnings,
    )
    brief.prompt = build_prompt(brief)
    return brief


ASPECT_BY_ID = {a["id"]: a for a in ASPECT_RATIOS}


def estimate_quota_seconds(brief: DirectorBrief) -> float:
    """Rough ZeroGPU cost in seconds – shown to the user *before* they render,
    because the free daily allowance is the real constraint here."""
    spec = ENGINE_SPECS.get(brief.engine, ENGINE_SPECS["ltx-2"])
    if brief.engine == "wan-2.2":
        pixels = (brief.width or 832) * (brief.height or 480)
        scale = pixels / (832 * 480)
        return round(20 + (brief.steps or 6) * 4.5 * max(scale, 0.35), 1)
    # LTX-2 is billed by frames rendered; the Space caps each call at 300s.
    frames = brief.duration_seconds * spec["fps"]
    return round(min(300.0, 40 + frames * 0.35), 1)


def catalog() -> dict[str, Any]:
    """Everything the frontend needs to stay in sync with the backend."""
    return {
        "camera_moves": CAMERA_MOVES,
        "looks": LOOKS,
        "lenses": LENSES,
        "motions": MOTION_ENERGY,
        "locks": SUBJECT_LOCKS,
        "aspect_ratios": ASPECT_RATIOS,
        "engines": [
            {"id": engine_id, **spec} for engine_id, spec in ENGINE_SPECS.items()
        ],
        "default_negative_prompt": DEFAULT_NEGATIVE,
    }
