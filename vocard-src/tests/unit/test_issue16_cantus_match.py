"""Issue #16: use the "match" field Cantus 0.12.44 returns with a search
(exact / all_words / partial) to decide what to play from the library."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from voicelink import cantus

LINK = {"server": "https://cantus.example", "token": "cfa_x"}
SONG = {"id": "s1", "title": "There's No One At All", "artists": "Sơn Tùng M-TP"}


@pytest.fixture
def db(monkeypatch):
    store = {1: dict(LINK)}
    handler = SimpleNamespace(get_cantus_link=AsyncMock(side_effect=lambda uid: dict(store[uid]) if uid in store else None))
    monkeypatch.setattr("voicelink.mongodb.MongoDBHandler", handler)
    return store


@pytest.mark.parametrize("match,good", [("exact", True), ("all_words", True), ("partial", False), (None, False), ("new-kind", False)])
def test_match_field_decides(match, good):
    # The words would say otherwise: Cantus's answer wins when it gives one.
    assert cantus.is_good_match("nothing alike", {**SONG, "match": match}) is good


def test_album_match_counts():
    song = {"id": "s3", "title": "Intro", "artists": "Someone", "album": "Sky Tour", "match": "all_words"}
    assert cantus.is_good_match("sky tour intro", song)


def test_older_cantus_without_match_checks_words():
    assert cantus.is_good_match("son tung no one", SONG)
    assert not cantus.is_good_match("son tung hay trao cho anh", SONG)


async def test_keeps_cantus_relevance_order_and_puts_partial_last(db):
    songs = [
        {"id": "p", "title": "Nobody", "match": "partial"},
        {"id": "a", "title": "B", "match": "all_words"},
        {"id": "e", "title": "A", "match": "exact"},
        {"id": "a2", "title": "C", "match": "all_words"},
    ]
    with patch.object(cantus, "api", AsyncMock(return_value={"songs": songs})):
        found, server = await cantus.library_matches(1, "whatever", limit=5)
    assert [s["id"] for s in found] == ["a", "e", "a2", "p"] and server == LINK["server"]
