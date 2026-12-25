"""Issue #21: autoplay adds 10 songs whenever fewer than 20 are waiting, and
songs people add play before the autoplay songs."""
from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from voicelink.enums import LoopType
from voicelink.player import Player
from voicelink.queue import FairQueue, Queue


class Person:
    def __init__(self, id, bot=False):
        self.id, self.bot = id, bot


BOT, ANN, BEN = Person(1, bot=True), Person(2), Person(3)


def song(name, by=ANN, mix=()):
    async def get_recommendations(node):
        await asyncio.sleep(0)
        return [song(n, BOT) for n in mix]
    return SimpleNamespace(
        title=name, uri=name, track_id=name, requester=by, source="youtube", identifier=name,
        length=1000, position=0, end_time=None, get_recommendations=get_recommendations,
    )


def names(tracks):
    return [t.title for t in tracks]


def make_player(waiting=0, mix=None, autoplay=True, queue_class=Queue, size=1000, by=ANN) -> Player:
    player = Player.__new__(Player)
    player.settings = {"autoplay": autoplay}
    player.queue = queue_class(size, True, lambda *k: "full {}")
    current = song("now", mix=mix if mix is not None else ["now"] + [f"r{i}" for i in range(24)])
    player.queue._queue = [current] + [song(f"q{i}", by) for i in range(waiting)]
    player.queue._position = 1
    player._current = current
    player._is_connected = True
    player._node = MagicMock()
    player._bot = MagicMock()
    player._bot.loop.create_task = lambda coro: coro.close()
    player._guild = SimpleNamespace(id=9, name="g")
    player.channel = SimpleNamespace(members=[])
    player.controller = None
    player._logger = MagicMock()
    player._ipc_client = MagicMock(_is_connected=True)
    player._ipc_connection = True
    player.send_ws = AsyncMock()
    player._validate_time = lambda *a: None
    player._prefetch_next_direct_track = MagicMock()
    return player


async def settle(player):
    task = getattr(player, "_autoplay_task", None)
    if task:
        await task


@pytest.mark.parametrize("waiting, expected", [(0, 10), (1, 11), (19, 29), (20, 20), (50, 50)])
async def test_turning_on_adds_ten_only_when_fewer_than_twenty_wait(waiting, expected):
    player = make_player(waiting, autoplay=False)
    await player.set_autoplay(True)
    await settle(player)
    assert player.queue.count == expected


async def test_pressing_the_button_again_and_again_cannot_flood_the_queue():
    player = make_player(mix=[f"r{i}" for i in range(200)])
    for _ in range(10):
        await player.set_autoplay(False)
        await player.set_autoplay(True)
        await settle(player)
    assert player.queue.count == 20


async def test_turning_off_adds_nothing_and_keeps_what_is_waiting():
    player = make_player(3)
    await player.set_autoplay(False)
    await settle(player)
    assert player.queue.count == 3


async def test_turned_off_while_looking_for_songs_adds_nothing():
    player = make_player()
    player._schedule_autoplay_top_up()
    player.settings["autoplay"] = False
    await settle(player)
    assert player.queue.count == 0


async def test_a_repeating_queue_gets_nothing():
    player = make_player(3)
    player.queue._repeat.set_mode(LoopType.QUEUE)
    player._schedule_autoplay_top_up()
    await settle(player)
    assert player.queue.count == 3


async def test_skips_songs_waiting_or_just_played_and_uses_another_mix():
    player = make_player(0, mix=["now", "old", "r0", "r1"])
    player.queue._queue.insert(0, song("old", mix=["now", "r1"] + [f"s{i}" for i in range(20)]))
    player.queue._queue.append(song("r0"))
    player.queue._position = 2
    player._schedule_autoplay_top_up()
    await settle(player)
    added = names(player.queue.tracks())[1:]
    assert len(added) == 10 and len(set(added)) == 10
    assert not {"now", "old", "r0"} & set(added)


async def test_queue_that_ran_out_repeats_played_songs_rather_than_stopping():
    player = make_player(0, mix=["now"])
    assert await player.get_recommendations()
    assert names(player.queue.tracks()) == ["now"]


async def test_no_songs_or_a_failing_lookup_is_harmless():
    player = make_player(0, mix=[])
    assert not await player.get_recommendations()
    player.queue._queue[0].get_recommendations = AsyncMock(side_effect=RuntimeError("youtube"))
    player._schedule_autoplay_top_up()
    await settle(player)
    assert player.queue.count == 0
    player.queue._queue, player.queue._position = [], 0
    assert not await player.get_recommendations()


async def test_two_fills_at_once_do_not_add_the_same_songs():
    player = make_player(0)
    player._schedule_autoplay_top_up()
    await asyncio.gather(player._autoplay_task, player.get_recommendations())
    assert player.queue.count == 10


async def test_right_after_filling_an_empty_queue_no_second_ten():
    player = make_player(9)
    player._autoplay_just_filled = True
    player._schedule_autoplay_top_up()
    await settle(player)
    assert player.queue.count == 9
    player._schedule_autoplay_top_up()  # the next song tops up again
    await settle(player)
    assert player.queue.count == 19


async def test_never_goes_over_the_queue_limit():
    player = make_player(3, size=8)
    player._schedule_autoplay_top_up()
    await settle(player)
    assert player.queue.count == 8


async def test_songs_people_add_play_before_autoplay_songs():
    player = make_player(1)
    await player.set_autoplay(True)
    await settle(player)
    player.send_ws.reset_mock()

    assert await player.add_track(song("mine")) == 2
    assert player.send_ws.await_args.args[0]["position"] == 2
    await player.add_track([song("a", BEN), song("b", BEN)])
    assert player.send_ws.await_args.args[0]["position"] == 3

    waiting = names(player.queue.tracks())
    assert waiting[:4] == ["q0", "mine", "a", "b"]
    assert len(waiting) == 14


async def test_without_autoplay_songs_a_playlist_still_goes_to_the_end():
    player = make_player(2, autoplay=False)
    await player.add_track([song("a"), song("b")])
    assert names(player.queue.tracks()) == ["q0", "q1", "a", "b"]
    assert player.send_ws.await_args.args[0]["position"] == -1


async def test_fair_queue_keeps_its_turns_ahead_of_autoplay():
    player = make_player(2, queue_class=FairQueue)
    await player.set_autoplay(True)
    await settle(player)
    await player.add_track(song("ben", BEN))
    waiting = names(player.queue.tracks())
    assert set(waiting[:3]) == {"q0", "q1", "ben"}
    assert len(waiting) == 13
    assert waiting.index("ben") < 2  # Ben's turn comes before Ann's last song


async def test_a_full_fair_queue_does_not_raise():
    # FairQueue counts played songs towards its limit too.
    player = make_player(0, queue_class=FairQueue, size=1)
    assert not await player.get_recommendations()
