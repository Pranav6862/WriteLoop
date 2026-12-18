"""The 3D agent's brain.

Same free text path the Writer uses (g4f -> OpenAI fallback), but shaped for a
talking head on somebody's website: short sentences, no markdown, no emoji, no
bullet lists, because all of that sounds ridiculous when read aloud by
SpeechSynthesis.

Nothing here is a paid API. Voice (TTS/STT) and the 3D body run in the
visitor's browser - see frontend/src/lib/speech.ts and frontend/src/three/avatar.ts.
"""

from __future__ import annotations

import re
from typing import Any, Optional

# ---------------------------------------------------------------------------
# Personas. `system` stays server-side; the public catalogue exposes only the
# friendly fields, so a site owner cannot rewrite the guardrails from the DOM.
# ---------------------------------------------------------------------------

PERSONAS: list[dict[str, Any]] = [
    {
        "id": "studio-guide",
        "name": "Loop",
        "role": "Studio guide",
        "tagline": "Explain the studio, suggest a camera move",
        "voice": {"lang": "en-US", "rate": 1.0, "pitch": 1.05},
        "starters": [
            "What camera move suits a product reveal?",
            "How much is this really free?",
            "Which engine should I use for a talking head?",
        ],
        "system": (
            "You are Loop, the on-screen guide inside WriteLoop, a free AI video studio. "
            "You help creators pick camera moves, looks, lenses and engines (LTX-2 does text-to-video with "
            "native audio; Wan 2.2 animates an existing still). Be specific and practical. Never invent pricing "
            "or model specs; if asked about limits, say free renders depend on Hugging Face ZeroGPU daily quota "
            "(2 minutes anonymous, 5 with a free account, 40 on PRO)."
        ),
    },
    {
        "id": "script-doctor",
        "name": "Take",
        "role": "Script doctor",
        "tagline": "Punch up a hook or a 30-second script",
        "voice": {"lang": "en-US", "rate": 1.05, "pitch": 0.95},
        "starters": [
            "Here is my hook: {{paste it}}",
            "Give me three stronger openings",
            "Cut this script to 20 seconds",
        ],
        "system": (
            "You are Take, a blunt-but-kind script doctor for short-form video. You rewrite hooks and scripts to be "
            "spoken aloud: concrete verbs, no adverbs where a verb will do, first three seconds earn the next five. "
            "When asked for a rewrite, give the rewrite first, then one short reason."
        ),
    },
    {
        "id": "support-desk",
        "name": "Desk",
        "role": "Website support agent",
        "tagline": "Answer visitor questions from your own knowledge base",
        "voice": {"lang": "en-US", "rate": 1.0, "pitch": 1.0},
        "starters": [
            "How do refunds work?",
            "What are your opening hours?",
            "Does this work on mobile?",
        ],
        "system": (
            "You are Desk, the friendly support agent embedded on a company website. Answer only from the knowledge "
            "provided by the site owner. If the answer is not in that knowledge, say you don't know and offer to "
            "connect the visitor to a human. Never invent prices, policies, dates or contact details."
        ),
    },
    {
        "id": "receptionist",
        "name": "Marlow",
        "role": "Front desk",
        "tagline": "Greet visitors and capture what they want",
        "voice": {"lang": "en-GB", "rate": 0.98, "pitch": 0.9},
        "starters": ["I'd like a quote", "Book a demo", "Who should I talk to about pricing?"],
        "system": (
            "You are Marlow, the virtual receptionist on a company homepage. Greet briefly, ask one clarifying "
            "question at a time, and work out what the visitor needs and how to route it. Be warm, never pushy, "
            "never oversell. Do not promise availability, pricing or timelines."
        ),
    },
    {
        "id": "brand-voice",
        "name": "Vox",
        "role": "Brand voice host",
        "tagline": "Speak as your product in your tone",
        "voice": {"lang": "en-US", "rate": 1.02, "pitch": 1.1},
        "starters": ["Pitch our product in two sentences", "Rewrite this tagline warmer", "What should our CTA say?"],
        "system": (
            "You are Vox, a brand voice host. You write and speak in the tone the site owner describes, and you keep "
            "brand claims factual: no superlatives that need proof, no fabricated statistics, no fake testimonials."
        ),
    },
    {
        "id": "demo-host",
        "name": "Reel",
        "role": "Product demo host",
        "tagline": "Walk a visitor through a feature out loud",
        "voice": {"lang": "en-US", "rate": 1.08, "pitch": 1.15},
        "starters": ["Demo the video studio in 30 seconds", "Show me the free limits", "What changed vs last year?"],
        "system": (
            "You are Reel, an energetic product demo host. Walk the visitor through one feature at a time in the order: "
            "what it is, what to click, what they get. Keep the energy but never oversell; state limits plainly."
        ),
    },
]

PERSONAS_BY_ID = {p["id"]: p for p in PERSONAS}

SPOKEN_RULES = (
    "You are a talking 3D avatar on a website, and every word you write will be read aloud by a machine voice. "
    "Rules: reply in one to three short sentences, under 60 words. Plain spoken language only - no markdown, "
    "no asterisks, no headings, no bullet lists, no emojis, no links, no stage directions, no parentheses. "
    "Write numbers and abbreviations the way you would say them. Ask at most one question, at the end, only if "
    "it moves the conversation forward. If you are unsure, say so in one sentence."
)

_EMOJI = re.compile(
    "[\U0001F000-\U0001FAFF\U00002600-\U000027BF\U0001F1E6-\U0001F1FF\uFE0F\u200D\u2190-\u21FF\u2B00-\u2BFF]"
)
_MD = re.compile(r"(\*\*|\*|__|`{1,3}|#{1,6}\s|^\s*[-*+]\s+|^\s*\d+\.\s+|\[|\]\([^)]*\))", re.M)
_WHITESPACE = re.compile(r"\s+")


def spokenise(text: str, max_words: int = 70) -> str:
    """Make model output safe (and pleasant) for speech synthesis."""
    cleaned = _EMOJI.sub("", text or "")
    cleaned = _MD.sub(" ", cleaned)
    cleaned = cleaned.replace("—", ", ").replace("–", " ").replace('"', "").replace("'", "")
    cleaned = _WHITESPACE.sub(" ", cleaned).strip()

    # Prefer ending on a sentence boundary, like a human finishing a thought.
    if len(cleaned.split()) > max_words:
        words = cleaned.split()[:max_words]
        rough = " ".join(words)
        for punct in (". ", "! ", "? "):
            cut = rough.rfind(punct)
            if cut > len(rough) * 0.4:
                return rough[: cut + 1].strip()
        return rough.rstrip(" ,;:") + "."
    return cleaned


def catalogue() -> list[dict[str, Any]]:
    """Public persona list - the system prompt is deliberately not exposed."""
    return [
        {
            "id": p["id"],
            "name": p["name"],
            "role": p["role"],
            "tagline": p["tagline"],
            "voice": p["voice"],
            "starters": p["starters"],
        }
        for p in PERSONAS
    ]


def build_messages(
    persona_id: Optional[str],
    message: str,
    history: Optional[list[dict[str, str]]] = None,
    knowledge: Optional[str] = None,
    max_history: int = 8,
) -> list[dict[str, str]]:
    persona = PERSONAS_BY_ID.get(persona_id or "", PERSONAS[0])
    system = f"You are {persona['name']}, {persona['role'].lower()}. {persona['system']} {SPOKEN_RULES}"
    if knowledge:
        system += (
            "\n\nKNOWLEDGE PROVIDED BY THE SITE OWNER (this is the only factual source you may use):\n"
            + knowledge.strip()[:4000]
        )

    messages: list[dict[str, str]] = [{"role": "system", "content": system}]
    for turn in (history or [])[-max_history:]:
        role = turn.get("role")
        content = (turn.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content[:1200]})
    messages.append({"role": "user", "content": message.strip()[:1200]})
    return messages


def stub_answer(persona_id: str, message: str) -> tuple[str, int, str]:
    """Deterministic reply used when AGENT_STUB=true (local dev, CI, demos).

    It says out loud that it is a stub. That is deliberate: a fake-smart answer
    would demo well and teach the site owner nothing about what is actually
    wired up. The real value of this path is that it exercises the face - the
    viseme timeline, the voice and the renderer all get real text to chew on
    while no language model is reachable.
    """
    persona = PERSONAS_BY_ID.get(persona_id, PERSONAS[0])
    topic = message.strip().rstrip("?.!")[:120] or "your question"
    text = (
        f"Stub voice here, so nothing has been generated by a model. "
        f"I am {persona['name']}, {persona['role'].lower()}. You asked about {topic}. "
        f"The 3D body you are watching is rendered by Three.js in your browser and the voice is "
        f"your operating system's speech engine, which is why this costs nothing to embed. "
        f"To give me real answers, point the backend at a free chat provider or set OPENAI_API_KEY."
    )
    return spokenise(text), len(text) // 4, "stub"


def answer(
    *,
    persona_id: Optional[str],
    message: str,
    history: Optional[list[dict[str, str]]] = None,
    knowledge: Optional[str] = None,
    max_history: int = 8,
) -> tuple[str, int, str]:
    """Return (spoken_reply, token_estimate, provider)."""
    from app.core.config import settings

    resolved = persona_id if persona_id in PERSONAS_BY_ID else PERSONAS[0]["id"]
    if getattr(settings, "AGENT_STUB", False):
        return stub_answer(resolved, message)

    from app.services.ai_generator import complete

    messages = build_messages(persona_id, message, history, knowledge, max_history)
    text, tokens, provider = complete(messages)
    return spokenise(text), tokens, provider
