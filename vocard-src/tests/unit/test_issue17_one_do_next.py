"""Issue #17: songs added while one is still starting (downloading) each
started another do_next, so the audio heard and the song shown could differ
and songs were skipped. Now only one do_next runs at a time."""
from __future__ import annotations

import asyncio

from voicelink.player import Player


def make_player(queue):
    player = Player.__new__(Player)
    player._current = None
    player.started = []
    player.max_running = 0
    running = 0

    async def fake_do_next():
        # Same shape as the real one: nothing to do while a song plays;
        # otherwise take the next song, "download" it, then play it.
        nonlocal running
        if player._current:
            return
        running += 1
        player.max_running = max(player.max_running, running)
        try:
            if not queue:
                return
            song = queue.pop(0)
            await asyncio.sleep(0.05)
            player._current = song
            player.started.append(song)
            await asyncio.sleep(0.05)  # controller / dashboard updates
        finally:
            running -= 1

    player._do_next = fake_do_next
    return player


async def test_adds_while_a_song_is_starting_do_not_start_more_songs():
    queue = ["A", "B", "C", "D"]
    player = make_player(queue)
    first = asyncio.create_task(player.do_next())
    await asyncio.sleep(0.01)
    # Three more songs added (each add calls do_next) while A is downloading.
    await asyncio.gather(player.do_next(), player.do_next(), player.do_next())
    await first
    assert player.started == ["A"]
    assert queue == ["B", "C", "D"]  # nothing skipped
    assert player.max_running == 1


async def test_a_song_ending_before_the_advance_finishes_still_moves_on():
    queue = ["A", "B"]
    player = make_player(queue)
    first = asyncio.create_task(player.do_next())
    await asyncio.sleep(0.07)  # A is playing; the first call is updating the controller
    assert player.started == ["A"]
    player._current = None  # A ended (or failed) right away
    await player.do_next()  # what the TrackEnd listener does
    await first
    assert player.started == ["A", "B"]
    assert player.max_running == 1


async def test_next_call_after_finishing_runs_normally():
    queue = ["A", "B"]
    player = make_player(queue)
    await player.do_next()
    player._current = None  # A ended
    await player.do_next()
    assert player.started == ["A", "B"]
    assert not player._advancing
