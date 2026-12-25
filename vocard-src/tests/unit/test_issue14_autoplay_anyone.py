"""Issue #14: anyone in the bot's voice channel may turn autoplay on or off,
not only the DJ or admins (command, controller button and dashboard)."""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from voicelink.exceptions import VoicelinkException
from voicelink.ipc import methods
from voicelink.player import Player


def member(uid=5, admin=False):
    return MagicMock(id=uid, guild_permissions=MagicMock(manage_guild=admin), mention=f"<@{uid}>")


def make_player(in_channel=True, settings=None):
    player = Player.__new__(Player)
    player.settings = settings or {"dj": 999, "autoplay": False}
    player.is_user_join = lambda user: in_channel
    player.get_msg = lambda key: "{} must join {}"
    player.channel = MagicMock(mention="#music")
    return player


@pytest.fixture(autouse=True)
def config():
    cfg = MagicMock(bot_access_user=[42], music_admins=[])
    with patch("voicelink.player.Config", return_value=cfg), patch("voicelink.dj_users.Config", return_value=cfg):
        yield


def test_normal_member_in_channel_may_toggle():
    assert make_player(in_channel=True).can_toggle_autoplay(member()) is True


def test_normal_member_outside_channel_is_told_to_join():
    with pytest.raises(VoicelinkException, match="must join"):
        make_player(in_channel=False).can_toggle_autoplay(member())


def test_admin_may_toggle_from_anywhere():
    assert make_player(in_channel=False).can_toggle_autoplay(member(admin=True)) is True


def test_bot_access_user_may_toggle_from_anywhere():
    assert make_player(in_channel=False).can_toggle_autoplay(member(uid=42)) is True


def test_dj_rule_no_longer_applies():
    # DJ role set, member doesn't have it: is_privileged says no, autoplay says yes.
    player = make_player(in_channel=True)
    m = member()
    m.roles = []
    player._dj = MagicMock(id=1)
    assert player.is_privileged(m) is False
    assert player.can_toggle_autoplay(m) is True


async def test_dashboard_toggle_by_normal_member():
    player = make_player(in_channel=True)
    player.set_autoplay = AsyncMock()
    player._guild = MagicMock(id=1)

    result = await methods.toggleAutoplay(player, member(), {"status": True})

    player.set_autoplay.assert_awaited_once_with(True)
    assert result["op"] == "toggleAutoplay" and result["status"] is True
