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


def _via_g4f(messages: list[dict[str, str]]) -> tuple[Optional[str], str]:
    """Free, unofficial hosted-chat completion. Returns (text, error).

    Measured against g4f 9.2.8, whose API no longer matches the shape most
    examples assume: the OpenAI-compatible entry point is ``g4f.client.Client``
    (``.chat.completions.create``), ``g4f.Client`` is a stub with no
    ``__enter__``, and ``provider="Auto"`` is rejected outright ("Provider not
    found"). ``model`` is required on the class API. Everything below is cased
    out for that, with the pre-9 ``ChatCompletion.create`` kept as a fallback.
    """
    import g4f  # imported lazily: the video product must boot without it

    errors: list[str] = []
    conversation = messages if any(m.get("role") == "system" for m in messages) else [
        {"role": "system", "content": SYSTEM_PROMPT},
        *messages,
    ]

    try:
        from g4f.client import Client as OpenStyleClient

        client = OpenStyleClient()
        for model in ("google/gemini-flash-1.5", "gpt-4o-mini"):
            try:
                completion = client.chat.completions.create(
                    messages=conversation,
                    model=model,
                    stream=False,
                    timeout=settings.TEXT_REQUEST_TIMEOUT,
                )
                choices = getattr(completion, "choices", None)
                text = str((choices[0].message.content if choices else "") or "").strip()
                if text:
                    return text, ""
                errors.append(f"g4f {model}: empty completion")
            except Exception as exc:  # noqa: BLE001 - provider soup
                errors.append(f"g4f {model}: {exc}")
    except Exception as exc:  # noqa: BLE001 - library/import level breakage
        errors.append(f"g4f client: {exc}")

    create = getattr(getattr(g4f, "ChatCompletion", None), "create", None)
    if create is not None:
        try:
            response = create(model="gpt-4o-mini", messages=conversation, stream=False)
            if isinstance(response, dict):
                response = response.get("content")
            text = str(response or "").strip()
            if text and not text.lower().startswith(("error", "no response")):
                return text, ""
            errors.append(f"g4f legacy: {text[:120] or 'nothing returned'}")
        except Exception as exc:  # noqa: BLE001
            errors.append(f"g4f legacy: {exc}")

    return None, " | ".join(errors[-2:]) or "g4f made no attempt"


def _via_openai(messages: list[dict[str, str]]) -> tuple[Optional[str], str]:
    key = settings.OPENAI_API_KEY
    if not key or key == "sk-placeholder":
        return None, "no API key configured"
    try:
        from openai import OpenAI

        client = OpenAI(api_key=key)
        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=messages,
            timeout=settings.TEXT_REQUEST_TIMEOUT,
        )
        text = (response.choices[0].message.content or "").strip()
        return (text or None, "" if text else "empty completion")
    except Exception as exc:  # noqa: BLE001
        return None, f"openai: {exc}"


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
            if name == "g4f":
                text, detail = _via_g4f(messages)
            elif name == "openai":
                text, detail = _via_openai(messages)
            else:
                text, detail = None, "unknown provider"
        except Exception as exc:  # noqa: BLE001 - library/import level breakage
            text, detail = None, str(exc)
        if text:
            last_provider = name
            return text, _estimate_tokens(text), name
        # "No module named g4f" is an install problem, not a provider outage:
        # say so, because the remedy is different.
        if "No module named" in detail:
            detail = f"not installed (pip install -r requirements.txt) — {detail}"
        failures.append(f"{name}: {detail or 'no usable response'}")

    last_provider = "none"
    last_error = "; ".join(failures)
    detail = "\n".join(f"  - {line}" for line in failures)
    raise RuntimeError(
        "No text provider could answer, so this reply would not have been real. "
        f"The free chain is unofficial and rate limited by design.\n{detail}\n\n"
        "Set OPENAI_API_KEY in backend/.env (or edit TEXT_PROVIDERS) to make this reliable. "
        "Video rendering does not depend on any of this."
    )


def generate_content(prompt: str) -> tuple[str, int, str]:
    """Writer feature convenience wrapper: one prompt, standard writer persona."""
    return complete([
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": prompt},
    ])
