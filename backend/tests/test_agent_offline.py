"""The agent must always answer *something*, and never call a canned answer a
model answer. These pin the labelling, which is the whole honesty contract of
the widget: provider="offline" and provider="stub" are what the front end reads
to put a badge on the reply.
"""

import pytest

from app.core import config
from app.services import agent


def test_offline_answer_is_honest_and_grounded():
    text = agent.offline_answer("studio-guide", "how much of this is actually free?")
    assert text.startswith("From my notes:")
    assert "ZeroGPU" in text  # the verified allowance, not a vague promise


def test_offline_answer_prefers_the_owners_knowledge():
    knowledge = (
        "We are open Tuesday to Saturday, 9am to 6pm in Kochi. "
        "Refunds are handled within 14 days of purchase."
    )
    text = agent.offline_answer("support-desk", "what are your opening hours?", knowledge)
    assert "Tuesday" in text
    assert "WriteLoop" not in text  # product notes must not crowd out the venue's own facts


def test_offline_answer_never_raises():
    assert agent.offline_answer("studio-guide", "qwerty zxcvbn")


def test_unreachable_provider_falls_back_to_offline(monkeypatch):
    def explode(messages):
        raise RuntimeError("No text provider could answer")

    monkeypatch.setattr(config.settings, "AGENT_STUB", False)
    monkeypatch.setattr(config.settings, "AGENT_OFFLINE_FALLBACK", True)
    import app.services.ai_generator as ai

    monkeypatch.setattr(ai, "complete", explode)
    text, tokens, provider = agent.answer(persona_id="studio-guide", message="are you free?")
    assert provider == "offline"
    assert tokens > 0
    assert "From my notes:" in text


def test_offline_fallback_can_be_turned_off(monkeypatch):
    def explode(messages):
        raise RuntimeError("No text provider could answer")

    import app.services.ai_generator as ai

    monkeypatch.setattr(config.settings, "AGENT_STUB", False)
    monkeypatch.setattr(config.settings, "AGENT_OFFLINE_FALLBACK", False)
    monkeypatch.setattr(ai, "complete", explode)
    with pytest.raises(RuntimeError):
        agent.answer(persona_id="studio-guide", message="are you free?")


def test_stub_mode_is_labelled(monkeypatch):
    monkeypatch.setattr(config.settings, "AGENT_STUB", True)
    _, _, provider = agent.answer(persona_id="studio-guide", message="hello")
    assert provider == "stub"


def test_build_messages_keeps_the_persona_first():
    messages = agent.build_messages("receptionist", "hi", [], knowledge="Closed on Sundays.")
    assert messages[0]["role"] == "system"
    assert "Marlow" in messages[0]["content"]
    assert "Closed on Sundays." in messages[0]["content"]
    assert messages[-1] == {"role": "user", "content": "hi"}


def test_spokenise_is_safe_for_tts():
    raw = "**Hello** — here is the `price`:\n\n- 2 GPU minutes 🙂🙂🙂🙂🙂🙂🙂🙂" * 4
    out = agent.spokenise(raw)
    for bad in ["*", "`", "—", "🙂", "\n"]:
        assert bad not in out
    assert len(out.split()) <= 70
