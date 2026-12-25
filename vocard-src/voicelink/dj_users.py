"""Issue #18: a per-server list of extra DJs ("DJ users").

It works alongside the old rules, never instead of them: the DJ role, the
person who started the music (when no DJ role is set) and Manage Server
still count as DJ exactly as before. Someone on the list is a DJ on that
server whether or not they have the role.

Who may change the list: server admins (Manage Server), the bot access
list, the music admins ("music_admins" in settings.json, who are also DJ on
every server but can't use /debug), and the bot's owner - the Discord account that owns the bot's
application, so the owner can manage it from the dashboard after logging in
with Discord without being an admin of that server."""
from __future__ import annotations

import asyncio
import logging

from typing import Any, Dict, Iterable, List

from .config import Config

SETTING = "dj_users"
MAX_USERS = 50
MEMBERS_TIMEOUT = 10.0

logger = logging.getLogger("vocard")


def dj_user_ids(settings: Dict[str, Any]) -> List[int]:
    out = []
    for value in (settings or {}).get(SETTING) or []:
        try:
            out.append(int(value))
        except (TypeError, ValueError):
            continue
    return out


def is_dj_user(settings: Dict[str, Any], user_id: int) -> bool:
    """On this server's list, or a music admin (settings.json)."""
    return int(user_id) in Config().music_admins or int(user_id) in dj_user_ids(settings)


async def can_manage(bot, member) -> bool:
    if member is None:
        return False
    cfg = Config()
    if member.id in cfg.bot_access_user or member.id in cfg.music_admins or member.guild_permissions.manage_guild:
        return True
    try:
        return await bot.is_owner(member)
    except Exception:
        return False


async def load_members(guild) -> None:
    """The bot starts without the member lists (chunk_guilds_at_startup is
    off), so it only knows people it has seen. Loads everyone, once."""
    if guild.chunked:
        return
    try:
        await asyncio.wait_for(guild.chunk(), MEMBERS_TIMEOUT)
    except Exception as e:
        logger.warning(f"Could not load the member list of {guild.id}: {e!r}")


async def find_member(guild, user_id: int):
    """The member, asking Discord if the bot hasn't seen them yet."""
    member = guild.get_member(user_id)
    if member is None:
        try:
            member = await guild.fetch_member(user_id)
        except Exception:
            return None
    return member


def clean_ids(guild, values: Iterable[Any], keep: Iterable[int] = ()) -> List[int]:
    """Valid list to store: people (not bots) who are on this server, each
    once, in the order given, at most MAX_USERS. Ids in `keep` (already on
    the list) stay even if the bot can't see that member right now."""
    keep = set(keep)
    out: List[int] = []
    for value in values or []:
        try:
            uid = int(value)
        except (TypeError, ValueError):
            continue
        if uid in out:
            continue
        member = guild.get_member(uid)
        if member.bot if member else uid not in keep:
            continue
        out.append(uid)
    return out[:MAX_USERS]


async def save(guild_id: int, ids: List[int]) -> None:
    from .mongodb import MongoDBHandler
    await MongoDBHandler.update_settings(guild_id, {"$set": {SETTING: list(ids)}})


def members_for_picker(guild) -> List[Dict[str, str]]:
    """Everyone (not bots) on the server, for the dashboard's picker."""
    people = [m for m in guild.members if not m.bot]
    people.sort(key=lambda m: m.display_name.casefold())
    return [{"id": str(m.id), "name": m.display_name, "username": m.name} for m in people]
