# WriteLoop — Free AI Video Studio

**🚀 Live Demo:** [https://write-loop.vercel.app](https://write-loop.vercel.app)

WriteLoop directs **open video models** — Wan 2.2 and LTX-2 — that run on Hugging Face's **free ZeroGPU**
Spaces. You describe a shot, pick a camera move, a look and a lens; WriteLoop writes the prompt the model
actually responds to, queues the render, and keeps the MP4 in your library.

**No paid video API is anywhere in that pipeline.** Billing does not exist in this codebase.

There is a second free surface: an **embeddable 3D AI agent** for your own website. Its body is rendered with
Three.js on the visitor's device and its voice is their browser's speech synthesis, so the only thing your server
pays for is the text of the answer — which goes through the same free provider chain as the writer.

Writing (scripts, shot lists, emails, captions, marketing copy) is still in the product, but it is now the
*third* tab, backed by a free hosted-chat path (`g4f`) with an OpenAI fallback.

---

## What is real and what is metered

| | |
|---|---|
| **Models** | `Wan-AI/Wan2.2-I2V-A14B` (Apache-2.0) and `Lightricks/LTX-2` (open weights), both public |
| **Where they run** | Public Hugging Face Spaces on shared ZeroGPU: `zerogpu-aoti/wan2-2-fp8da-aoti-faster` (5 replicas, verified RUNNING 2026-12-13) and `Lightricks/ltx-2-distilled` |
| **How they are called** | Each Space's own Gradio API via `gradio_client` — no vendor key, no per-clip fee |
| **The limit** | ZeroGPU daily allowance: **2 GPU-min/day** anonymous, **5** with a free HF account, **40** with PRO. Resets 24h after first use, not at midnight |
| **Per clip** | LTX-2 asks the Space for up to **300 GPU-seconds** (≈1 clip/day free). Wan 2.2 measured **~40s GPU** for a 3.5s 832×480 clip, so several short clips fit in a day |
| **Specs source** | Read from each Space's `app.py` on 2026-12-13 — durations, fps, resolution caps and argument order all come from there, and the adapter re-checks the live signature before submitting |

If a Space is busy, rate-limited, or has changed its API, the studio **says so** with the upstream message
instead of pretending a clip rendered. That is a deliberate product decision.

## Features

**1. Video Studio (headline)**
- **Director layer:** 25 named camera moves (Crash Zoom, Dolly Zoom/Vertigo, 360 Orbit, FPV Drone Pass, Snorricam,
  Whip Pan, Hyperlapse …), 10 looks/grades, 7 lenses, 5 motion energies, 3 identity locks, 5 aspect ratios
  (16:9, 9:16, 1:1, 4:5, 2.39:1)
- Per-engine clamping: LTX-2 1–10 s @24 fps **with native audio**; Wan 2.2 ≤5 s @16 fps, ≤832 px, aspect follows your frame
- **Cost preview** in GPU-seconds before you press generate, against the 2/5/40-minute daily reality
- Text-to-video and image-to-video (upload a first frame ≤8 MB, or hand over a public image URL)
- Job queue with real phases (`queued (n ahead)` → `rendering on the GPU` → `copying the clip`), progress from
  the Space's own `gr.Progress` stream, and per-job queue vs GPU timing stored for analytics
- Finished MP4s copied off the Space into your library, with download, re-render, and "reuse these settings"
- Engine status board (Space stage, replica count, hardware, whether `HF_TOKEN` is set)

**2. 3D Agent (embeddable, free)**
- `/app/agent` — Agent Studio: 6 personas (studio guide, script doctor, support desk, receptionist, brand voice,
  demo host), your own knowledge text, welcome line, accent colour, voice language/rate/pitch
- One `<iframe>` or one 12-line floating script to embed; `/widget/agent?p=<token>` is the chrome-free target
- The **built-in host avatar** is procedural Three.js (PBR metal head, RoomEnvironment IBL, canvas-drawn eyes,
  brows and mouth) — zero downloads, works offline, no uncanny-valley GLB to license
- Bring-your-own **`.glb`**: ARKit-style blendshapes are matched by name (`jawOpen`, `mouthPucker`,
  `mouthSmileLeft`, `eyeBlinkLeft`, …) so Ready Player Me / VRoid / three.ws exports lip-sync out of the box
- **Lip-sync without phonemes**: a viseme timeline is planned from the text (~12.6 chars/s + punctuation pauses)
  and re-anchored on every `SpeechSynthesisUtterance.onboundary` event, so drift against the real voice is
  cancelled mid-sentence; an `AnalyserNode` RMS path exists for when you have actual audio
- Idle life: pointer-tracked gaze, head sway, breathing, autonomous blinks, thinking/explaining moods
- `GET /api/v1/agent/personas`, `POST /api/v1/agent/reply`, `GET /api/v1/agent/config/<token>` and CRUD on
  `/api/v1/agent/presets` — the public config never returns the owner's knowledge text
- Per-visitor sliding-window rate limit (default 12 messages/min), 700-char input cap, history trimmed to 8 turns

**3. Writer (bonus)**
- 13 templates including *Video Script (30s)*, *Shot List + Camera Directions* (emits moves from the same
  vocabulary the studio uses), *Scroll-Stopping Hooks*, *Launch Email Sequence*, plus email/blog/social/product copy
- Free provider chain (`g4f` → OpenAI if a key exists), the provider is stored with each piece of content
- When the free endpoints are rate-limited the API returns **503 with the reason** — no fake copy is saved

**4. Everything else**
- JWT auth with email verification (EmailJS, optional), user profile, writing history with search
- Analytics split into video metrics (clips, screen time, GPU seconds, queue seconds, engine split, outcomes)
  and writing metrics
- Responsive UI, `/api/health` reporting which engines are reachable

## Architecture

- **Frontend**: React 19, TypeScript, Tailwind CSS, Vite, Zustand, React Router 7, lucide-react, Three.js
  (`three` is only reachable through the lazy `/app/agent`, `/widget/agent` and click-to-start landing demo, so
  the main bundle stays ~418 kB and the ~654 kB engine chunk loads on demand)
- **Backend**: FastAPI, SQLAlchemy 2, PostgreSQL (or SQLite), PyJWT, `gradio_client`, `g4f`

```
/backend
  app/api/routes/{auth,users,templates,content,analytics,videos}.py
  app/services/
    video_director.py   # camera moves, looks, lenses, aspect rules, prompt assembly, quota estimate
    video_engines.py    # Space discovery + gradio_client submission + polling + storing + error taxonomy
    video_jobs.py       # queue, worker threads, engine fallback, status transitions, stale-job reaping
    ai_generator.py     # the supporting free text writer
  app/db/{models,migrate}.py
  seed.py               # admin user + 13 templates
/frontend
  src/pages/{LandingPage,VideoStudio,VideoLibrary,Dashboard,ContentGenerator,...}.tsx
  src/lib/video.ts      # typed client for the video API
```

`POST /api/v1/videos/` returns immediately with a job id; a worker thread owns the render because a free-GPU
clip takes 30–300+ seconds. Poll `GET /api/v1/videos/{id}`.

## Setup

### 1. Database

PostgreSQL (as before):

```bash
psql postgres -c "CREATE DATABASE saas_db;"
```

Or skip Postgres entirely for a local look around:

```bash
echo 'DATABASE_URL=sqlite:///./writeloop.db' >> backend/.env
```

### 2. Backend

```bash
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # then: HF_TOKEN=hf_xxx  (a free token from huggingface.co/settings/tokens)
python seed.py
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

- API: http://localhost:8000 · docs: http://localhost:8000/api/v1/docs
- Default login: `admin@example.com` / `admin123` (seeded verified — this was previously broken)

### 3. Frontend

```bash
cd frontend
npm install
npm run dev            # http://localhost:3000, proxies /api to :8000
```

`npm run build` and `npx tsc --noEmit` both pass clean.

## Configuration

Everything lives in `backend/.env` (see `backend/.env.example`). The knobs that matter:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/saas_db
FRONTEND_URL=https://write-loop.vercel.app

VIDEO_ENABLED=true
HF_TOKEN=                      # free: 2 -> 5 GPU-min/day, better queue priority
VIDEO_SPACE_LTX2=Lightricks/ltx-2-distilled
VIDEO_SPACE_WAN22=zerogpu-aoti/wan2-2-fp8da-aoti-faster
VIDEO_SPACE_CUSTOM_T2V=        # your own duplicate / a gradio.live Colab URL
VIDEO_SPACE_CUSTOM_I2V=
VIDEO_MAX_CONCURRENCY=1        # they all spend the same quota - keep it low
VIDEO_JOB_TIMEOUT_SECONDS=900
VIDEO_STORAGE_DIR=./storage
VIDEO_STUB=false               # true = exercise the whole lifecycle without touching the quota
TEXT_PROVIDERS=g4f,openai
OPENAI_API_KEY=                # optional; only used if it is not the placeholder

AGENT_ENABLED=true
AGENT_RATE_PER_MINUTE=12       # per visitor (IP), because the provider is shared
AGENT_MAX_INPUT_CHARS=700
AGENT_STUB=false               # true = scripted replies, to test the body + voice with no model
```

Frontend: `VITE_API_URL` overrides the API origin (dev defaults to the `/api` proxy, prod to the Render URL), and
`VITE_SITE_URL` sets the origin written into embed snippets (defaults to the origin the page is served from).
See `frontend/.env.example`.

### Making it genuinely yours

The public Spaces are shared and their owners can rename things. Three ways to keep rendering:

1. **Set `HF_TOKEN`** — your own free account quota instead of the anonymous pool.
2. **Duplicate a Space** (`Use this template` on the Space, ZeroGPU hardware) and point
   `VIDEO_SPACE_CUSTOM_*` at it.
3. **Run the weights yourself** — LTX-Video/Wan 2.2 fit on 12–24 GB VRAM (or a free Colab T4 with offload),
   serve them behind Gradio, and put that URL in `VIDEO_SPACE_CUSTOM_T2V`.

## Notes and honest caveats

- **Storage**: renders go to `VIDEO_STORAGE_DIR`. On Render's free tier that filesystem is ephemeral — mount a
  disk or swap `_store()`/`read_video_file` for S3/Blob before relying on the library.
- **The Spaces are third-party infrastructure.** Prompts and uploaded frames are sent to them; retention and
  moderation are the Space maintainer's policy, not ours. Do not upload material you would not hand to a public demo.
- **Model licences govern commercial use** (Wan 2.2 Apache-2.0; LTX-2 under Lightricks' open-weights licence).
  WriteLoop adds no watermark and claims no rights over your output.
- **Camera control here is prompt-level.** It uses the cinematography vocabulary these models were trained on;
  it is not a trained motion-LoRA like Higgsfield's DoP. The landing page comparison states that plainly.
- **`g4f` is unofficial.** Free hosted-chat access is rate-limited and breaks when upstream changes; the writer
  fails loudly rather than inventing content.
- Landing-page competitor numbers (Higgsfield plans, credits per clip) were read from its pricing page and three
  independent trackers in **December 2026**; they drift, so the page is dated.
- **The agent's voice is your visitor's voice.** `speechSynthesis` ships in every current desktop and mobile
  browser, but the actual timbre comes from their OS — it will not sound like a studio VO, and quality varies by
  platform. Swap in a TTS provider if you need broadcast voice; that is the part with a bill.
- **Microphone input is uneven.** Recognition is Chromium + Safari today (Firefox only recently, desktop-only,
  on-device), needs HTTPS and a permission prompt, and streams to the browser vendor unless running on-device.
  The widget therefore keeps a text box next to the mic and says what happens before it opens.
- **`AGENT_STUB=true` is a dev switch, not a demo mode.** Replies are labelled as stubs in the UI; do not leave
  it on in public.

## Roadmap (the honest next steps)

1. Multi-shot sequences: the Writer's shot list already emits engine-ready prompts — stitch clips with ffmpeg
   server-side for 15–30 s spots.
2. More engines behind the same adapter (HunyuanVideo 1.5, CogVideoX) with per-Space contracts.
3. Object storage for renders, and a share link per clip.
4. Face/character consistency via a keyframe pipeline, and an upscaler pass.
5. Rate limiting + abuse protection on the free video endpoints if the deployment gets traffic.
6. Agent upgrades worth doing: move the per-IP bucket to Redis when more than one worker runs, add a Whisper STT
   endpoint for browsers without recognition, and wire `TalkingHead`-style viseme packs for imported GLBs that use
   non-ARKit morph naming.
