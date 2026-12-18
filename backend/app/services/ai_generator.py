"""Text generation – a *supporting* feature, not the product.

This is the free-chat layer behind "Write the script / email / caption" buttons:
an unofficial free ChatGPT-style completion path (`g4f`) tried first, OpenAI only
when a real key is configured, and an honest failure otherwise. It deliberately
does nothing fancy: the headline of WriteLoop is the video studio.

Provider caveat that belongs in the UI, not just here: g4f reaches hosted chat
models through unofficial endpoints. It is free, it is rate limited, and it can
break without warning when the upstream service changes - so every response
carries the provider that produced it and the caller stores it.
"""

from __future__ import annotations

import time
from typing import Optional

from app.core.config import settings

SYSTEM_PROMPT = (
    "You are WriteLoop's writing assistant inside an AI video studio. You help "
    "creators with the words around a clip: scripts, shot lists, hooks, titles, "
    "captions, emails, and marketing copy. Be concrete, keep the requested format, "
    "and never invent statistics or cite sources you do not have."
)

last_provider: Optional[str] = None
last_error: Optional[str] = None


def _estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4)


def _via_g4f(prompt: str) -> Optional[str]:
    global last_error
    """Free, unofficial hosted-chat completion. Tries the APIs different g4f
    releases expose, because the library has changed shape several times."""
    import g4f  # imported lazily: the video product must boot without it

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": prompt},
    ]

    client = getattr(g4f, "Client", None)
    if client is not None:
        try:
            with client(provider="Auto") as active:
                completion = active.create_completion(
                    model="google/gemini-flash-1.5",
                    messages=messages,
                    stream=False,
                )
            text = (completion or {}).get("content")
            if text:
                return str(text).strip()
        except Exception as exc:
            last_error = f"g4f Client: {exc}"

    create = getattr(getattr(g4f, "ChatCompletion", None), "create", None)
    if create is not None:
        attempts = []
        if hasattr(g4f, "models") and getattr(g4f.models, "default", None):
            attempts.append({"model": g4f.models.default})
        attempts += [{"model": "gpt-4o-mini", "provider": "Auto"}, {"model": None}]
        for kwargs in attempts:
            kwargs = {k: v for k, v in kwargs.items() if v is not None}
            try:
                response = create(messages=messages, stream=False, **kwargs)
                if isinstance(response, dict):
                    response = response.get("content")
                text = str(response or "").strip()
                if text and not text.lower().startswith(("error", "no response")):
                    return text
                last_error = f"g4f returned: {text[:160]}"
            except Exception as exc:
                last_error = f"g4f {kwargs}: {exc}"
    return None


def _via_openai(messages: list[dict[str, str]]) -> Optional[str]:
    global last_error
    key = settings.OPENAI_API_KEY
    if not key or key == "sk-placeholder":
        return None
    try:
        from openai import OpenAI

        client = OpenAI(api_key=key)
        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=messages,
            timeout=settings.TEXT_REQUEST_TIMEOUT,
        )
        text = (response.choices[0].message.content or "").strip()
        return text or None
    except Exception as exc:
        last_error = f"openai: {exc}"
    return None


def complete(messages: list[dict[str, str]]) -> tuple[str, int, str]:
    """Run one chat completion through the configured free provider chain.

    Returns (text, token_estimate, provider) or raises RuntimeError with the
    per-provider reasons, so callers can surface the truth instead of a
    placeholder answer.
    """
    global last_provider, last_error
    last_provider, last_error = None, None
    failures: list[str] = []

    for name in settings.text_provider_chain:
        try:
            text = _via_g4f(messages) if name == "g4f" else _via_openai(messages) if name == "openai" else None
        except Exception as exc:  # library/import level breakage
            text = None
            failures.append(f"{name}: {exc} ({last_error or 'no detail'})")
        if text:
            last_provider = name
            return text, _estimate_tokens(text), name
        failures.append(f"{name}: {last_error or 'no usable response'}")

    last_provider = "none"
    detail = "\n".join(f"  - {line}" for line in failures)
    raise RuntimeError(
        "The free text providers did not answer. They are unofficial and rate limited by design, "
        f"so this happens sometimes.\n{detail}\n\n"
        "Set OPENAI_API_KEY in backend/.env (or update TEXT_PROVIDERS) to make this reliable. "
        "Video rendering does not depend on any of this."
    )


def generate_content(prompt: str) -> tuple[str, int, str]:
    """Writer feature convenience wrapper: one prompt, standard writer persona."""
    return complete([
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": prompt},
    ])
