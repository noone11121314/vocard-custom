"""Issue #18: a per-server "DJ users" list, alongside the DJ role and the
person who started the music. Server admins and the bot's owner manage it."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from voicelink import dj_users
from voicelink.ipc import methods
from voicelink.player import Player

ROLE = 999


def member(uid=5, admin=False, roles=(), bot=False):
    m = MagicMock(id=uid, bot=bot, display_name=f"User {uid}",
                  guild_permissions=MagicMock(manage_guild=admin),
                  roles=[MagicMock(id=r) for r in roles], mention=f"<@{uid}>")
    m.name = f"user{uid}"
    return m


def make_player(settings, starter=1):
    player = Player.__new__(Player)
    player.settings = settings
    player.is_user_join = lambda user: True
    player.dj = MagicMock(id=starter)
    return player


@pytest.fixture(autouse=True)
def config():
    cfg = MagicMock(bot_access_user=[], music_admins=[77])
    with patch("voicelink.player.Config", return_value=cfg), patch("voicelink.dj_users.Config", return_value=cfg):
        yield


# --- who counts as DJ -------------------------------------------------------

def test_dj_user_without_the_role_is_dj():
    assert make_player({"dj": ROLE, "dj_users": [5]}).is_privileged(member(5)) is True


def test_old_rules_still_work_next_to_the_list():
    player = make_player({"dj": ROLE, "dj_users": [5]})
    assert player.is_privileged(member(6, roles=[ROLE])) is True   # DJ role
    assert player.is_privileged(member(7, admin=True)) is True     # Manage Server
    assert player.is_privileged(member(8)) is False                # nobody special


def test_without_a_dj_role_the_starter_and_the_list_are_both_dj():
    player = make_player({"dj_users": ["5"]}, starter=1)  # ids may be stored as text
    assert player.is_privileged(member(1)) is True
    assert player.is_privileged(member(5)) is True
    assert player.is_privileged(member(8)) is False


def test_no_list_behaves_as_before():
    player = make_player({"dj": ROLE})
    assert player.is_privileged(member(5)) is False


def test_music_admin_is_dj_on_every_server_and_may_edit_the_list():
    assert make_player({"dj": ROLE}).is_privileged(member(77)) is True
    assert make_player({}).is_privileged(member(77)) is True


@pytest.mark.parametrize("value,ids", [
    ({"Alex": 5, "Sam": "6"}, [5, 6]), ([5, "6"], [5, 6]), (None, []), ({}, []), ({"typo": "abc"}, []), ("5", []),
])
def test_music_admins_setting_formats(value, ids):
    from voicelink.config import _id_list
    assert _id_list(value) == ids


# --- who may change the list ----------------------------------------------

async def test_can_manage():
    bot = MagicMock(is_owner=AsyncMock(side_effect=lambda m: m.id == 1))
    assert await dj_users.can_manage(bot, member(1)) is True            # bot owner
    assert await dj_users.can_manage(bot, member(2, admin=True)) is True  # server admin
    assert await dj_users.can_manage(bot, member(77)) is True             # music admin
    assert await dj_users.can_manage(bot, member(3)) is False
    assert await dj_users.can_manage(bot, None) is False


def make_guild(*people):
    by_id = {m.id: m for m in people}
    return MagicMock(id=100, members=list(people), get_member=lambda uid: by_id.get(uid),
                     roles=[], icon=None, member_count=len(people),
                     chunked=True, fetch_member=AsyncMock(side_effect=lambda uid: by_id[uid]))


def test_clean_ids_keeps_people_on_the_server_once():
    guild = make_guild(member(5), member(6), member(9, bot=True))
    assert dj_users.clean_ids(guild, ["5", 6, "5", 9, 404, "x", None]) == [5, 6]


def test_clean_ids_never_drops_someone_already_listed():
    # Not seen since the last restart: keep them. A new unknown id: refuse.
    assert dj_users.clean_ids(make_guild(member(5)), ["5", "77", "78"], keep=[77]) == [5, 77]


async def test_members_are_loaded_once_and_failure_is_quiet():
    guild = MagicMock(chunked=False, chunk=AsyncMock())
    await dj_users.load_members(guild)
    guild.chunk.assert_awaited_once()
    guild.chunk = AsyncMock(side_effect=RuntimeError("x"))
    await dj_users.load_members(guild)
    loaded = MagicMock(chunked=True, chunk=AsyncMock())
    await dj_users.load_members(loaded)
    loaded.chunk.assert_not_awaited()


async def test_find_member_asks_discord_when_unknown():
    m = member(5)
    guild = MagicMock(get_member=lambda uid: None, fetch_member=AsyncMock(return_value=m))
    assert await dj_users.find_member(guild, 5) is m
    guild.fetch_member = AsyncMock(side_effect=RuntimeError("not here"))
    assert await dj_users.find_member(guild, 5) is None


# --- dashboard ----------------------------------------------------------------

@pytest.fixture
def dashboard(monkeypatch):
    owner, admin, listed, other = member(1), member(2, admin=True), member(5), member(8)
    guild = make_guild(owner, admin, listed, other)
    guild.name = "Server"
    bot = MagicMock(get_guild=lambda gid: guild if gid == 100 else None,
                    is_owner=AsyncMock(side_effect=lambda m: m.id == 1))
    store = {"dj": ROLE, "prefix": "!", "dj_users": [5]}
    db = SimpleNamespace(get_settings=AsyncMock(side_effect=lambda gid: dict(store)),
                         update_settings=AsyncMock())
    monkeypatch.setattr(methods, "MongoDBHandler", db)
    monkeypatch.setattr(dj_users, "save", AsyncMock())
    return SimpleNamespace(bot=bot, guild=guild, db=db)


async def test_owner_sees_only_the_dj_users_list(dashboard):
    out = await methods.getSettings(dashboard.bot, {"userId": "1", "guildId": "100"})
    assert out["djUsersOnly"] is True
    assert out["settings"] == {"dj_users": ["5"]}
    assert out["options"]["roles"] == []
    assert {"id": "5", "name": "User 5", "username": "user5"} in out["options"]["members"]


async def test_admin_sees_everything_plus_the_list(dashboard):
    out = await methods.getSettings(dashboard.bot, {"userId": "2", "guildId": "100"})
    assert out["djUsersOnly"] is False
    assert out["settings"]["prefix"] == "!" and out["settings"]["dj_users"] == ["5"]


async def test_normal_member_gets_no_settings(dashboard):
    out = await methods.getSettings(dashboard.bot, {"userId": "8", "guildId": "100"})
    assert out["op"] == "errorMsg"


async def test_owner_can_change_only_the_list(dashboard):
    await methods.updateSettings(dashboard.bot, {"userId": "1", "guildId": "100",
                                                 "settings": {"dj_users": ["5", "8"], "prefix": "?"}})
    dj_users.save.assert_awaited_once_with(100, [5, 8])
    dashboard.db.update_settings.assert_not_awaited()


async def test_admin_changes_both(dashboard):
    await methods.updateSettings(dashboard.bot, {"userId": "2", "guildId": "100",
                                                 "settings": {"dj_users": ["8"], "prefix": "?"}})
    dj_users.save.assert_awaited_once_with(100, [8])
    dashboard.db.update_settings.assert_awaited_once_with(100, {"$set": {"prefix": "?"}})


async def test_normal_member_changes_nothing(dashboard):
    out = await methods.updateSettings(dashboard.bot, {"userId": "8", "guildId": "100", "settings": {"dj_users": ["8"]}})
    assert out["op"] == "errorMsg"
    dj_users.save.assert_not_awaited()


async def test_owner_gets_the_server_in_the_settings_list(dashboard):
    card = {"name": "Server", "avatar": None, "banner": None}
    out = await methods.getMutualGuilds(dashboard.bot, {"userId": "1", "guilds": {}, "allGuilds": {"100": card, "555": card}})
    assert list(out["mutualGuilds"]) == ["100"]
    out = await methods.getMutualGuilds(dashboard.bot, {"userId": "8", "guilds": {}, "allGuilds": {"100": card}})
    assert out["mutualGuilds"] == {}
