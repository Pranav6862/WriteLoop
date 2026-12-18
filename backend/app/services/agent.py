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


# ---------------------------------------------------------------------------
# Offline answers. Used when g4f and OpenAI both fail. This is *not* a model:
# it ranks sentences the site owner (and WriteLoop's own verified product notes)
# actually wrote against the visitor's question. The route reports
# provider="offline" so the widget can label the reply out loud.
# ---------------------------------------------------------------------------

_STOPWORDS = frozenset(
    """a an and any are as at be been but by can could did do does for from get got has have
    he her his how i if in into is it its just like me might my no not of on one or our out
    she should so than that the their them then there these they this to too us very was we
    were what when where which who will with would you your""".split()
)


def _stem(word: str) -> str:
    for suffix in ("ing", "ies", "ed", "es", "s", "e"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 4:
            return word[: -len(suffix)]
    return word


# A small fold, not a thesaurus: these are the words a visitor uses for the two
# things the notes actually talk about.
_SYNONYMS = {
    "websit": "site", "webpag": "page", "page": "site", "domain": "site",
    "clip": "video", "footage": "video", "render": "video", "output": "video",
    "price": "cost", "pricing": "cost", "charge": "cost", "paid": "cost",
    "telephon": "phone", "tablet": "phone",
}


def _tokens(text: str) -> set[str]:
    return {
        _SYNONYMS.get(_stem(w), _stem(w))
        for w in re.findall(r"[a-z]{3,}", (text or "").lower())
        if w not in _STOPWORDS
    }


_PRODUCT_NOTES: tuple[str, ...] = (
    "Free renders run on Hugging Face ZeroGPU's shared allowance: about 2 GPU-minutes a day anonymously, "
    "5 with a free account and 40 on PRO.",
    "LTX-2 turns text into video with native audio, and Wan 2.2 animates a still image you upload.",
    "WriteLoop does not resell GPU. The compute is ZeroGPU's free tier and the weights are open.",
    "One clip asks the Space for up to 300 GPU-seconds, so on a busy day a render queues behind other people.",
    "The 3D body you are watching is drawn by Three.js in this browser and the voice is your operating "
    "system's speech engine, which is why embedding this agent costs nothing.",
    "The agent drops into any site with one script tag, and it works on phones.",
    "Pick the studio camera move by what the shot must say: a slow push-in for a reveal, an orbit for a "
    "product, a drone descent for a place.",
)


def offline_answer(persona_id: str, message: str, knowledge: Optional[str] = None) -> str:
    """Best deterministic reply from the persona's own notes."""
    persona = PERSONAS_BY_ID.get(persona_id) or PERSONAS[0]
    asked = _tokens(message)
    corpus: list[str] = []
    # The tagline describes the agent, it does not answer a question, so it is
    # left out of the ranking and only used in the identity fallback below.
    for source in (knowledge or "",):
        corpus.extend(part.strip() for part in re.split(r"(?<=[.!?])\s+", source) if len(part.strip()) > 24)
    corpus.extend(_PRODUCT_NOTES)

    # Overlap alone favours the longest sentence, so score by cosine-ish density
    # and let the site owner's own words win ties.
    import math

    scored = sorted(
        (
            (
                len(asked & _tokens(line)) / max(1.0, math.sqrt(len(asked) * max(1, len(_tokens(line))))),
                index,
                line,
            )
            for index, line in enumerate(dict.fromkeys(corpus))
        ),
        key=lambda row: (-row[0], row[1]),
    )
    scored = [(value, index, line) for value, index, line in scored if value > 0]
    # Stay in the site owner's own words when they covered the question: mixing a
    # visitor's policy question with WriteLoop product notes reads as evasion.
    in_knowledge = {i for _, i, _ in scored if i < len(corpus) - len(_PRODUCT_NOTES)}
    picked = [
        line
        for _, _, line in (scored[:2] if not in_knowledge else [row for row in scored[:2] if row[1] in in_knowledge] or scored[:1])
    ][:2]
    if not picked:
        picked = [
            "No language model is connected to this server, so I can only answer from my own notes.",
            f"I am {persona['name']}: {persona['tagline'].rstrip('.')}.",
        ]
    return "From my notes: " + " ".join(picked)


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

    from app.core.config import settings as app_settings
    from app.services.ai_generator import complete

    messages = build_messages(persona_id, message, history, knowledge, max_history)
    try:
        text, tokens, provider = complete(messages)
    except RuntimeError:
        # The providers are unreachable, not slow. Answer honestly from notes
        # rather than showing the visitor a stack of provider errors.
        if not getattr(app_settings, "AGENT_OFFLINE_FALLBACK", True):
            raise
        text = offline_answer(resolved, message, knowledge)
        return spokenise(text), max(1, len(text) // 4), "offline"
    return spokenise(text), tokens, provider
