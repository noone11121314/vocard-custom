# Project history

How this Vocard deployment got from a stock install to what it is now, day
by day. Reconstructed from the working sessions (the git history only starts
on 18 Oct, when everything up to then went in as one initial commit).
Patch numbers point to [`local-patches.md`](local-patches.md); release
notes and commits are on the
[releases page](https://github.com/noone11121314/vocard-custom/releases);
[`CHANGELOG.md`](../CHANGELOG.md) groups the same changes by topic.

## September

**9 Sep - it plays nothing.** Starting point: the stock Vocard v2.7.3 Docker
install (bot, dashboard, Lavalink, MongoDB). Songs queued, then ~10 seconds of
silence and a reset: YouTube was blocking Lavalink (bot detection, SABR
streaming). Tried a YouTube OAuth login, account cookies, PO tokens and a
newer Lavalink - none held. Found what works: an `invidious-companion`
container resolves a direct audio URL, and Lavalink plays that as a plain
HTTP stream. The dashboard's volume was admin-only - opened to DJs (2) - and
a "Unknown title / no cover" bug from the first version of the fix was
corrected.

**14 Sep - the direct-URL player.** Built that approach into the bot's
player properly (the start of Patch 1). The Discord controller's buttons showed "not found" instead of their labels (3).

**27 Sep - lag and dropouts.** Playback stuttered and sometimes stopped after
a song. Added prefetching of the next song, a resolved-URL cache and cleanup
of old entries (1); the spacebar no longer pauses while typing (4); loading
and prefetch indicators on the dashboard (5) and the cache size (6). First
unit and integration tests.

## October

**1 Oct - "only DJ can do this".** A DJ was refused queue moves on the
dashboard; tracked down how Vocard checks the DJ role.

**4 Oct - streaming stutter.** A "prewarm" of each stream, then a local
caching proxy in front of Lavalink, so the start of a song doesn't stall on
YouTube's servers.

**8 Oct - still laggy.** Checked that redeploys really applied the new code;
fixed a regression in the prefetch path and mid-stream retries.

**11 Oct - download to disk.** Replaced "stream and hope" with yt-dlp
downloading every song to a local cache before it plays, invidious-companion
as the fallback, the whole queue prefetched in order, a 5 GB cache that keeps
songs for next time, ticks and progress bars per queued song, and an audio
cache manager for DJs (7).

**12 Oct - friends can play too.** Friends without the DJ role saw nothing on
the dashboard: queue reordering and volume opened to everyone in the channel
(8), and the "Can't find you on Discord" error for members the bot hadn't
cached yet (12).

**18 Oct - the big day.** Home and Explore built from what was really played
in each server (9); loudness evened out per song (10); every song, even the
first, fully cached before it plays (11); caching shown in Now playing (13);
instant buttons (14, 16); "Recently added" (17); the queue survives a restart
(18, 20, 23, 25); a staging bot next to production; personal "Recently played
by you" (21); sync between several dashboards (22, 26); one shared 0-100
volume shown on the slider (27, 28, 31); self-reloading pages (29); secrets
kept out of git and the image, and the project put on GitHub (30); the DJ-role
fix and settings that apply live (32). **Release v0.1.0.** Then gentler
caching (33), integration / fuzz / real-browser test suites and the bugs they
found (34, 35), why some songs wouldn't download (36), cache route logging
(37) - **v0.2.0** - and the queue panel: History fixes (38-40), Shuffle (41),
the speaker icon mutes (42) - **v0.3.0**.

**19 Oct - two tabs.** Two tabs (or PC + phone) kicked each other off in a
reload loop; the dashboard now runs in several at once, and rate limits stay
quiet (43).

**20 Oct - history and Cantus.** The bot leaves ~10 s after it's left alone;
history follows each person across servers, shown first (44) - **v0.4.0**.
Full history: every song played or added, once each, rebuilt from the logs
back to 24 Sep (45) - **v0.5.0**. Cantus Flaccus (issue #1): play your own
lossless library through Vocard (46). It went through pairing and an admin
app key before settling on personal tokens and private libraries, plus a
Cantus tab in the dashboard - **v0.6.0**.

**21 Oct - one code.** Connect to Cantus with a single connect code instead
of two fields (issue #2); a Cantus tag on songs, recommendations for Cantus
songs, and no more login autofill on the search boxes (47) - **v0.7.0**.
Release tags and this history added. Later, after a host reboot,
the dashboard said "There are no nodes available": the bot had started a few
seconds before Lavalink, tried once and given up. It now keeps trying until
Lavalink is up (48, issue #3) - **v0.7.1**. The voice channel status stayed empty for
songs with an apostrophe in the title, such as "I'm" (49, issue #4) -
**v0.7.2**.

**22 Oct - spacing.** The lists on the Cantus page got some space above them
(50, issue #5) - **v0.7.3**.

**24 Oct - keep the queue.** Clicking a song in the queue no longer throws
away everyone's songs before it: a normal member's click moves it to the top
and plays it (51, issue #6) - **v0.8.0**. It still skipped on the user's server,
because everyone clicking there counts as a DJ and DJs had kept the jump; now
every click keeps the queue - **v0.8.1**. Later that morning skips stopped working for
everyone: a skip had landed while a new Cantus song was still starting, and
the music server went silent while the bot thought the song was playing, so
it waited for a "song ended" that never came. The bot now checks after each
skip and moves on if nothing is playing (53, issue #8), and a song's ⋯ menu no
longer closes when the queue changes (52, issue #7) - **v0.8.2**.

**31 Oct - more control for everyone.** Normal members can remove their own
songs, vote to remove someone else's, and seek in their own song (54, issue
#9) - **v0.9.0**. It waited on the staging bot, which had stopped on 27 Oct and
was never restarted, so production refused a member's Remove twice
that morning before it went live.

## November

**8 Nov - Back goes back.** On the dashboard a song's page sometimes had no
back arrow, and the browser's Back went to the Discord login page. The
dashboard had never told the browser about its pages. Now every page has its
own URL, so Back, Forward and reload behave as on any site, and Home's lists
loading late no longer pull you out of a song (55, issue #11) - **v0.9.1**.
The Discord controller's autoplay button (#10) was waiting on the staging
bot at the time.

**10 Nov - drag to scroll.** Dragging a song in the queue to the top or bottom
of the screen now scrolls the list, faster near the edge, so a song can be
moved a long way in one drag (56, issue #12) - **v0.9.2**. The old scrolling
only kicked in within a thin strip at the edge of the list.

**12 Nov - spelling.** `\play three coppers over mozdoz` found nothing, though
YouTube shows the song under "Did you mean: three choppers over mozdok". An
empty YouTube search now asks YouTube for its correction and searches again
(57, issue #13) - **v0.9.3**. It went straight to production; the autoplay
button (#10) is still waiting on staging.

## December

**16 Dec - autoplay for everyone.** Normal members can now turn autoplay on
or off, as long as they're in the bot's voice channel (59, issue #14). It
went to production together with the controller's 📻 Autoplay button, which
had waited on the staging bot since 8 Nov (58, issue #10) - **v0.10.0**.

**19 Dec - your library in every search.** Some songs wouldn't play: YouTube
had started refusing the server's IPv4 address with "Sign in to confirm
you're not a bot", and no new song had been downloaded since 12 Dec (over
IPv6 the same download works). The same day, searches started looking in
your own Cantus library too: `/play` suggestions and the dashboard search
show your songs first, and a typed `/play` plays from Cantus when a song
there matches every word (60, issue #15) - **v0.11.0**.

**25 Dec - one song at a time.** Clicking "add to queue" quickly while a
song was still downloading could play one song while showing another, and
skip the ones in between: each click started its own song. Now only one
starts at a time (61, issue #17) - **v0.11.1**.

Later that day, specific people could be made DJ without the DJ role, per
server in the dashboard or for every server in `settings.json` (63, issue
#18), and library searches started using Cantus's own match quality (62,
issue #16) - **v0.12.0**.

The same day, a song's recommendations started with your own Cantus songs by
that artist (65, issue #20), and the repeat icon got a dot while repeat is on
(64, issue #19) - **v0.13.0**. And autoplay stopped waiting for an empty
queue: it now adds 10 songs whenever fewer than 20 are waiting, behind the
songs people add (66, issue #21) - **v0.14.0**. Last, clearing the queue
stopped being final: the cleared songs wait on top of the History panel, with
Restore and Undo (67, issue #22) - **v0.15.0**.
