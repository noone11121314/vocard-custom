"""Issue #20: "Recommendation for this song" starts with the person's own
Cantus songs by the same artist, then YouTube's recommendations."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from voicelink import cantus
from voicelink.ipc import methods

SERVER = "https://cantus.example"


def song(sid, title, artists="Sơn Tùng M-TP", **extra):
    return {"id": sid, "title": title, "artists": artists, **extra}


def track(title, author, source="youtube", identifier="abcdefghijk"):
    return SimpleNamespace(title=title, author=author, source=source, identifier=identifier)


def library(*songs):
    return patch.object(cantus, "library_matches", AsyncMock(return_value=(list(songs), SERVER)))


async def ids(t, *songs):
    with library(*songs):
        found, _ = await cantus.same_artist_songs(1, t)
    return [s["id"] for s in found]


async def test_same_artist_without_this_song_or_other_artists():
    t = track("SON TUNG M-TP | SUPERCAR | OFFICIAL MUSIC VIDEO", "Sơn Tùng M-TP Official")
    assert await ids(t, song("a", "Supercar"), song("b", "Come My Way", "Sơn Tùng M-TP, Tyga"),
                     song("c", "Tung Tung", "Someone Tung")) == ["b"]


async def test_artist_from_the_title_when_someone_else_uploaded():
    t = track("Sơn Tùng M-TP - Lạc Trôi (Lyrics)", "Lyrics Channel")
    with library(song("a", "Hãy Trao Cho Anh")) as search:
        found, _ = await cantus.same_artist_songs(1, t)
    assert [s["id"] for s in found] == ["a"]
    assert [c.args[1] for c in search.await_args_list] == ["Lyrics Channel", "Sơn Tùng M-TP"]


async def test_very_short_artist_names_do_not_match_by_accident():
    assert await ids(track("Song M/V", "Label"), song("a", "Slow Dancing", "V")) == []
    assert await ids(track("Love Me Again", "V - Topic"), song("a", "Slow Dancing", "V")) == ["a"]


async def test_cantus_song_page_skips_only_itself():
    t = track("Supercar", "Sơn Tùng M-TP", source=cantus.SOURCE, identifier="cantus:1:a")
    assert await ids(t, song("a", "Supercar"), song("b", "Supercar - Remix")) == ["b"]


async def test_two_copies_of_a_song_show_once():
    t = track("Supercar", "Sơn Tùng M-TP")
    assert await ids(t, song("a", "Âm Thầm Bên Em"), song("b", "Âm thầm bên em"), song("c", "Come My Way")) == ["a", "c"]


def test_youtube_id():
    assert cantus.youtube_id({"youtube_url": "https://www.youtube.com/watch?v=abcdefghijk&t=1"}) == "abcdefghijk"
    assert cantus.youtube_id({"youtube_url": None}) is None


@pytest.fixture
def page(monkeypatch):
    seed = MagicMock()
    seed.get_recommendations = AsyncMock(return_value=[SimpleNamespace(track_id="YT1", identifier="abcdefghijk"),
                                                       SimpleNamespace(track_id="YT2", identifier="other")])
    T = MagicMock(return_value=seed)
    monkeypatch.setattr(methods, "Track", T)
    monkeypatch.setattr(methods, "NodePool", MagicMock())
    monkeypatch.setattr(cantus, "build_track", lambda s, uid, req, server: SimpleNamespace(track_id=f"C-{s['id']}"))
    return seed


REQUEST = {"userId": "1", "trackId": "X", "callback": "track-page-1"}


async def test_library_first_and_no_double(page):
    found = ([song("a", "A", youtube_url="https://youtu.be/abcdefghijk")], SERVER)
    with patch.object(cantus, "same_artist_songs", AsyncMock(return_value=found)):
        out = await methods.getRecommendation(MagicMock(), {**REQUEST, "libraryFirst": True})
    assert out["tracks"] == ["C-a", "YT2"]


async def test_other_requests_are_unchanged(page):
    with patch.object(cantus, "same_artist_songs", AsyncMock()) as find:
        out = await methods.getRecommendation(MagicMock(), REQUEST)
    find.assert_not_awaited()
    assert out["tracks"] == ["YT1", "YT2"]


async def test_either_side_may_fail(page):
    with patch.object(cantus, "same_artist_songs", AsyncMock(side_effect=RuntimeError("x"))):
        out = await methods.getRecommendation(MagicMock(), {**REQUEST, "libraryFirst": True})
    assert out["tracks"] == ["YT1", "YT2"]
    page.get_recommendations.side_effect = RuntimeError("blocked")
    with patch.object(cantus, "same_artist_songs", AsyncMock(return_value=([song("a", "A")], SERVER))):
        out = await methods.getRecommendation(MagicMock(), {**REQUEST, "libraryFirst": True})
    assert out["tracks"] == ["C-a"]
