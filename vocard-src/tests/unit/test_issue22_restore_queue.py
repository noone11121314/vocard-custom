"""Issue #22: a cleared queue can be restored - from /clear's Undo button and
the dashboard."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from voicelink.exceptions import VoicelinkException
from voicelink.ipc import methods
from voicelink.player import Player
from voicelink.queue import Queue
from voicelink.views import UndoClearView

ANN = SimpleNamespace(id=2, bot=False)
BEN = SimpleNamespace(id=3, bot=False)


def song(name, by=ANN):
    return SimpleNamespace(title=name, uri=name, track_id=name, requester=by)


def make_player(*waiting, size=100, duplicates=True, playing=True) -> Player:
    player = Player.__new__(Player)
    player.settings = {}
    player.queue = Queue(size, duplicates, lambda *k: "msg")
    player.queue._queue = [song("old"), song("now")] + [song(n) for n in waiting]
    player.queue._position = 2
    player._current = player.queue._queue[1] if playing else None
    player._is_connected = True
    player._guild = SimpleNamespace(id=9, name="g")
    player.channel = SimpleNamespace(members=[ANN])
    player._logger = MagicMock()
    player._ipc_client = MagicMock(_is_connected=True)
    player._ipc_connection = True
    player.send_ws = AsyncMock()
    player.do_next = AsyncMock()
    player._prefetch_next_direct_track = MagicMock()
    player._cancel_inactive_cleanup_timer = MagicMock()
    player.get_msg = lambda key: key + " {0}"
    return player


def waiting(player):
    return [t.title for t in player.queue.tracks()]


def last_ws(player):
    return player.send_ws.await_args.args[0]


async def test_restores_in_order_ahead_of_songs_added_since():
    player = make_player("a", "b", "c")
    await player.clear_queue("queue", ANN)
    assert waiting(player) == []
    assert [t["trackId"] for t in last_ws(player)["cleared"]["tracks"]] == ["a", "b", "c"]
    player.queue.put(song("new"))

    assert await player.restore_cleared(BEN) == 3
    assert waiting(player) == ["a", "b", "c", "new"]
    assert player.queue.history(incTrack=True)[-1].title == "now"  # the song playing is untouched
    assert last_ws(player)["op"] == "restoreQueue"
    assert last_ws(player)["tracks"][0] == {"trackId": "a", "requesterId": "2"}  # still Ann's song
    assert last_ws(player)["cleared"] is None
    player.do_next.assert_not_awaited()
    assert await player.restore_cleared(BEN) == 0  # only once
    assert waiting(player) == ["a", "b", "c", "new"]


async def test_songs_already_added_back_are_not_doubled():
    player = make_player("a", "b", "a")
    await player.clear_queue("queue")
    player.queue.put(song("a", BEN))
    assert await player.restore_cleared() == 2
    assert waiting(player) == ["b", "a", "a"]


async def test_no_duplicates_when_the_server_turned_them_off():
    player = make_player("a", "now", duplicates=False)
    await player.clear_queue("queue")
    assert await player.restore_cleared() == 1
    assert waiting(player) == ["a"]


async def test_what_does_not_fit_can_be_restored_later():
    player = make_player("a", "b", "c", size=3)
    await player.clear_queue("queue")
    player.queue.put(song("new"))
    assert await player.restore_cleared() == 2
    assert waiting(player) == ["a", "b", "new"]
    assert [t["trackId"] for t in last_ws(player)["cleared"]["tracks"]] == ["c"]


async def test_clearing_again_replaces_it_but_an_empty_clear_keeps_it():
    player = make_player("a")
    await player.clear_queue("queue")
    assert await player.clear_queue("queue") is None
    assert await player.clear_queue("history") is None
    assert player.cleared["tracks"][0].title == "a"
    player.queue.put(song("b"))
    await player.clear_queue("queue")
    assert await player.restore_cleared() == 1
    assert waiting(player) == ["b"]


async def test_starts_playing_if_nothing_is():
    player = make_player("a", playing=False)
    await player.clear_queue("queue")
    await player.restore_cleared()
    player.do_next.assert_awaited_once()


async def test_dashboard_restore_is_for_djs(monkeypatch):
    player = make_player("a")
    await player.clear_queue("queue")
    monkeypatch.setattr(methods, "_is_privileged_fresh", AsyncMock(return_value=False))
    assert (await methods.restoreQueue(player, BEN, {}))["op"] == "errorMsg"
    assert waiting(player) == []
    monkeypatch.setattr(methods, "_is_privileged_fresh", AsyncMock(return_value=True))
    assert await methods.restoreQueue(player, ANN, {}) is None
    assert waiting(player) == ["a"]
    assert "nothingToRestore" in (await methods.restoreQueue(player, ANN, {}))["msg"]


def click(player, user=ANN):
    inter = MagicMock(user=user, guild=SimpleNamespace(voice_client=player))
    done = []
    inter.response.defer = AsyncMock(side_effect=lambda: done.append(1))
    inter.response.is_done = lambda: bool(done)
    inter.response.send_message = AsyncMock()
    inter.response.edit_message = AsyncMock()
    inter.edit_original_response = AsyncMock()
    return inter


async def test_undo_button_restores_and_goes_away():
    player = make_player("a", "b")
    player.is_privileged = lambda user: True
    view = UndoClearView(player, await player.clear_queue("queue"))
    inter = click(player)
    await view.undo.callback(inter)
    assert waiting(player) == ["a", "b"]
    assert inter.edit_original_response.await_args.kwargs == {"content": "queue.management.restored 2", "view": None}


async def test_undo_button_of_an_older_clear_does_nothing():
    player = make_player("a")
    player.is_privileged = lambda user: True
    view = UndoClearView(player, await player.clear_queue("queue"))
    player.queue.put(song("b"))
    await player.clear_queue("queue")
    inter = click(player)
    await view.undo.callback(inter)
    assert waiting(player) == []
    inter.response.edit_message.assert_awaited_once()


@pytest.mark.parametrize("outside", [True, False])
async def test_undo_button_refuses_people_who_may_not_clear(outside):
    player = make_player("a")

    def is_privileged(user):
        if outside:
            raise VoicelinkException("not in the channel")
        return False
    player.is_privileged = is_privileged
    view = UndoClearView(player, await player.clear_queue("queue"))
    inter = click(player, BEN)
    await view.undo.callback(inter)
    assert waiting(player) == []
    assert inter.response.send_message.await_args.kwargs["ephemeral"] is True
