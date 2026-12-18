"""Signed media URLs are the one place where a credential travels in a URL, so
the token format is pinned here: it must round-trip, and it must reject
tampering, expiry and garbage rather than falling back to "anonymous".
"""

import time

from app.api import deps


def test_token_round_trip():
    token = deps.create_media_token(42)
    assert deps.media_token_user_id(token) == 42


def test_token_shape_is_uid_exp_sig():
    uid, exp, signature = deps.create_media_token(7).split(".")
    assert uid == "7"
    assert int(exp) > time.time()
    assert len(signature) == 32


def test_tampered_signature_is_rejected():
    token = deps.create_media_token(42)
    head, _, sig = token.rpartition(".")
    flipped = ("0" if sig[0] != "0" else "1") + sig[1:]
    assert deps.media_token_user_id(f"{head}.{flipped}") is None


def test_swapped_user_id_is_rejected():
    token = deps.create_media_token(42)
    _, exp, sig = token.split(".")
    assert deps.media_token_user_id(f"43.{exp}.{sig}") is None


def test_expired_token_is_rejected():
    exp = int(time.time()) - 1
    assert deps.media_token_user_id(f"42.{exp}.{deps._media_signature(f'42.{exp}')}") is None


def test_garbage_is_rejected():
    for junk in ["", "abc", "42", "42.9999999999", "l.ong.forged", "four.two.sig"]:
        assert deps.media_token_user_id(junk) is None, junk
