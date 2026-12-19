"""Issue #15: /play and the dashboard search also look in the person's own
Cantus library ("Also search my Cantus library", on by default)."""
from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from voicelink import cantus
from voicelink.config import Config
from voicelink.ipc import methods

SONG = {"id": "s1", "title": "There's No One At All", "artists": "Sơn Tùng M-TP", "duration_ms": 200000}
OTHER = {"id": "s2", "title": "No One Else", "artists": "Someone", "duration_ms": 1000}
LINK = {"server": "https://cantus.example", "token": "cfa_x"}


@pytest.fixture(autouse=True)
def config():
    previous = Config._instance
    Config({"client_id": 1})
    try:
        yield
    finally:
        Config._instance = previous


@pytest.fixture
def db(monkeypatch):
    store = {}
    handler = SimpleNamespace(
        get_cantus_link=AsyncMock(side_effect=lambda uid: dict(store[uid]) if uid in store else None),
        set_cantus_link=AsyncMock(side_effect=lambda uid, link: store.__setitem__(uid, dict(link))),
    )
    monkeypatch.setattr("voicelink.mongodb.MongoDBHandler", handler)
    return store


# --- matching --------------------------------------------------------------

@pytest.mark.parametrize("query", ["son tung there's no one at all", "SƠN TÙNG no one", "there no one", "Sơn Tùng"])
def test_matches_all_words_ignores_accents_and_case(query):
    assert cantus.matches_all_words(query, SONG)


@pytest.mark.parametrize("query", ["son tung hay trao cho anh", "", "   ", "noone"])
def test_matches_all_words_needs_every_word(query):
    assert not cantus.matches_all_words(query, SONG)


@pytest.mark.parametrize("query,plain", [
    ("son tung", True), ("https://youtu.be/x", False), ("ytsearch:abc", False),
    ("cantus-song:s1", False), ("", False), ("song: part 2", False),
])
def test_is_plain_search(query, plain):
    assert cantus.is_plain_search(query) is plain


# --- the option -----------------------------------------------------------------

async def test_option_is_on_by_default_once_connected(db):
    assert await cantus.search_too(1) is False
    db[1] = dict(LINK)
    assert await cantus.search_too(1) is True


async def test_set_option_and_not_connected(db):
    assert await cantus.set_search_too(1, False) is False
    db[1] = dict(LINK)
    assert await cantus.set_search_too(1, False) is True
    assert db[1]["search_too"] is False and db[1]["token"] == "cfa_x"
    assert await cantus.search_too(1) is False


async def test_reconnecting_keeps_the_choice(db):
    db[1] = {**LINK, "search_too": False}
    with patch.object(cantus, "api", AsyncMock(return_value={"username": "me"})):
        await cantus.connect_token(1, "https://cantus.example", "cfa_new")
    assert db[1]["token"] == "cfa_new" and db[1]["search_too"] is False


# --- library search -------------------------------------------------------------

async def test_library_matches_puts_full_matches_first(db):
    db[1] = dict(LINK)
    with patch.object(cantus, "api", AsyncMock(return_value={"songs": [OTHER, SONG]})):
        songs, server = await cantus.library_matches(1, "son tung no one", limit=5)
    assert [s["id"] for s in songs] == ["s1", "s2"] and server == LINK["server"]


async def test_library_matches_quiet_when_off_or_failing(db):
    db[1] = {**LINK, "search_too": False}
    api = AsyncMock()
    with patch.object(cantus, "api", api):
        assert await cantus.library_matches(1, "x") == ([], None)
    api.assert_not_awaited()

    db[1] = dict(LINK)
    with patch.object(cantus, "api", AsyncMock(side_effect=cantus.CantusError(0, "unreachable"))):
        assert await cantus.library_matches(1, "x") == ([], None)


async def test_library_matches_gives_up_after_timeout(db, monkeypatch):
    db[1] = dict(LINK)
    monkeypatch.setattr(cantus, "LIBRARY_SEARCH_TIMEOUT", 0.05)

    async def slow(*a, **k):
        await asyncio.sleep(1)
    with patch.object(cantus, "api", slow):
        assert await cantus.library_matches(1, "x") == ([], None)


# --- /play ------------------------------------------------------------------------

@pytest.fixture
def basic_cog():
    from cogs.basic import Basic
    return Basic.__new__(Basic)


async def test_play_typed_search_uses_full_library_match(basic_cog):
    author = MagicMock(id=1)
    with patch.object(cantus, "library_matches", AsyncMock(return_value=([SONG], LINK["server"]))):
        track = await basic_cog._library_track(author, "son tung there's no one at all")
    assert track.title == SONG["title"] and track.identifier == "cantus:1:s1"


async def test_play_typed_search_partial_match_goes_to_youtube(basic_cog):
    author = MagicMock(id=1)
    with patch.object(cantus, "library_matches", AsyncMock(return_value=([OTHER], LINK["server"]))):
        assert await basic_cog._library_track(author, "son tung there's no one at all") is None


async def test_play_picked_suggestion(basic_cog):
    author = MagicMock(id=1)
    with patch.object(cantus, "song_by_id", AsyncMock(return_value=SONG)) as by_id, \
         patch.object(cantus, "server_of", AsyncMock(return_value=LINK["server"])):
        track = await basic_cog._library_track(author, "cantus-song:s1")
    by_id.assert_awaited_once_with(1, "s1")
    assert track.identifier == "cantus:1:s1"


async def test_play_links_skip_the_library(basic_cog):
    lm = AsyncMock()
    with patch.object(cantus, "library_matches", lm):
        assert await basic_cog._library_track(MagicMock(id=1), "https://youtu.be/x") is None
    lm.assert_not_awaited()


# --- dashboard ---------------------------------------------------------------------

def _node(tracks):
    return MagicMock(get_tracks=AsyncMock(return_value=tracks))


async def test_dashboard_search_lists_library_first():
    yt = [MagicMock(track_id="yt1")]
    with patch.object(methods.NodePool, "get_node", return_value=_node(yt)), \
         patch.object(cantus, "library_matches", AsyncMock(return_value=([SONG], LINK["server"]))):
        reply = await methods.getTracks(None, {"query": "son tung", "userId": "1", "callback": "search-result-tracks"})
    assert len(reply["tracks"]) == 2 and reply["tracks"][1] == "yt1"
    assert cantus.owner_of(methods.Track.decode(reply["tracks"][0])) == 1


async def test_dashboard_other_lookups_skip_the_library():
    lm = AsyncMock()
    with patch.object(methods.NodePool, "get_node", return_value=_node([MagicMock(track_id="yt1")])), \
         patch.object(cantus, "library_matches", lm):
        reply = await methods.getTracks(None, {"query": "https://x/playlist", "userId": "1", "callback": "playlist-page-1"})
    assert reply["tracks"] == ["yt1"]
    lm.assert_not_awaited()


async def test_dashboard_library_hit_survives_empty_youtube():
    with patch.object(methods.NodePool, "get_node", return_value=_node(None)), \
         patch.object(cantus, "library_matches", AsyncMock(return_value=([SONG], LINK["server"]))):
        reply = await methods.getTracks(None, {"query": "son tung", "userId": "1", "callback": "search-result-tracks"})
    assert len(reply["tracks"]) == 1
