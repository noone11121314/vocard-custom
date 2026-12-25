"""Issue #22: the Undo button on /clear's "queue cleared" message."""
from __future__ import annotations

from typing import TYPE_CHECKING, Any, Dict, Optional

import discord

from ..exceptions import VoicelinkException

if TYPE_CHECKING:
    from ..player import Player


class UndoClearView(discord.ui.View):
    # Under the 15 minutes a slash command's reply can still be edited. After
    # that the songs are still in the dashboard's History panel.
    def __init__(self, player: Player, group: Dict[str, Any]):
        super().__init__(timeout=840)
        self.player = player
        self.group = group
        self.response: Optional[discord.Message] = None
        self.undo.label = player.get_msg("queue.management.undo")

    async def on_timeout(self) -> None:
        try:
            await self.response.edit(view=None)
        except Exception:
            pass  # the message is already gone

    @discord.ui.button(emoji="↩️", style=discord.ButtonStyle.secondary)
    async def undo(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        player = self.player
        try:
            allowed = player.is_privileged(interaction.user)
        except VoicelinkException as e:
            return await interaction.response.send_message(str(e), ephemeral=True)
        if not allowed:
            return await interaction.response.send_message(player.get_msg("permissions.missingQueue"), ephemeral=True)

        # Only this clear: it may be restored already, or replaced by a newer
        # one, or the bot has left (and may be back with a new player).
        restored = 0
        if interaction.guild.voice_client is player and player.cleared is self.group:
            await interaction.response.defer()
            restored = await player.restore_cleared(interaction.user)
        text = player.get_msg("queue.management.restored").format(restored) if restored else player.get_msg("queue.management.nothingToRestore")

        if player.cleared is self.group:
            view = self  # the queue was full: the rest can still be restored
        else:
            view = None
            self.stop()
        if interaction.response.is_done():
            await interaction.edit_original_response(content=text, view=view)
        else:
            await interaction.response.edit_message(content=text, view=view)
