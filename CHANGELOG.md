# Changelog

Changes made on top of upstream [Vocard](https://github.com/ChocoMeow/Vocard)
and its dashboard. Newest first. Each entry names its patch number; the
technical write-up (cause, fix, files, tests) is in
[`docs/local-patches.md`](docs/local-patches.md).

## Releases

This fork has its own version numbers, still 0.x - it has drifted far from
upstream Vocard (based on v2.7.3) and isn't a stable public release. Each
release is a git tag with notes (what changed, and its commits) on the
[releases page](https://github.com/noone11121314/vocard-custom/releases).
The day-by-day story since the first install on 9 Sep, including the work
before git, is in [`docs/history.md`](docs/history.md). Below, changes are
grouped by topic instead.

| Release | Date | Patches | Highlights |
|---|---|---|---|
| [v0.15.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.15.0) | 2026-12-25 | 67 (#22) | A cleared queue can be restored: from the History panel, or with Undo |
| [v0.14.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.14.0) | 2026-12-25 | 66 (#21) | Autoplay keeps the queue filled, 10 songs at a time; songs people add play first |
| [v0.13.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.13.0) | 2026-12-25 | 64-65 (#19, #20) | Recommendations start with your own Cantus songs by the same artist; a dot shows when repeat is on |
| [v0.12.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.12.0) | 2026-12-25 | 62-63 (#16, #18) | DJ users: make specific people DJ without the DJ role; better Cantus library matches |
| [v0.11.1](https://github.com/noone11121314/vocard-custom/releases/tag/v0.11.1) | 2026-12-25 | 61 (#17) | Fix: adding songs quickly no longer plays the wrong audio or skips songs |
| [v0.11.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.11.0) | 2026-12-19 | 60 (#15) | Song searches also look in your own Cantus library |
| [v0.10.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.10.0) | 2026-12-16 | 58-59 (#10, #14) | Autoplay on/off button on the Discord controller; anyone in the voice channel can toggle autoplay |
| [v0.9.3](https://github.com/noone11121314/vocard-custom/releases/tag/v0.9.3) | 2026-11-12 | 57 (#13) | Fix: a misspelled search plays YouTube's corrected match instead of finding nothing |
| [v0.9.2](https://github.com/noone11121314/vocard-custom/releases/tag/v0.9.2) | 2026-11-10 | 56 (#12) | Dragging a queue song to the top or bottom of the screen scrolls the list |
| [v0.9.1](https://github.com/noone11121314/vocard-custom/releases/tag/v0.9.1) | 2026-11-08 | 55 (#11) | Fix: dashboard pages have URLs; Back steps back through them instead of to the login page |
| [v0.9.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.9.0) | 2026-10-31 | 54 (#9) | Normal members remove their own songs, vote to remove others', and seek in their own song |
| [v0.8.2](https://github.com/noone11121314/vocard-custom/releases/tag/v0.8.2) | 2026-10-24 | 52 (#7), 53 (#8) | Fix: skips stuck after a skip during a slow start; song menu closing on queue updates |
| [v0.8.1](https://github.com/noone11121314/vocard-custom/releases/tag/v0.8.1) | 2026-10-24 | 51 (#6) | Fix: a DJ's click in the queue also keeps the songs in between |
| [v0.8.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.8.0) | 2026-10-24 | 51 (#6) | Clicking a song in the queue plays it next instead of skipping everything before it |
| [v0.7.3](https://github.com/noone11121314/vocard-custom/releases/tag/v0.7.3) | 2026-10-22 | 50 (#5) | Cantus page: space above the song lists |
| [v0.7.2](https://github.com/noone11121314/vocard-custom/releases/tag/v0.7.2) | 2026-10-21 | 49 (#4) | Fix: voice channel status empty for titles with an apostrophe |
| [v0.7.1](https://github.com/noone11121314/vocard-custom/releases/tag/v0.7.1) | 2026-10-21 | 48 (#3) | Fix: no music after a reboot ("There are no nodes available") |
| [v0.7.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.7.0) | 2026-10-21 | 46 (#2), 47 | Cantus connect code, Cantus tag, recommendations for Cantus songs, no login autofill |
| [v0.6.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.6.0) | 2026-10-20 | 46 (#1) | Cantus Flaccus: your own songs and playlists, private libraries, Cantus tab |
| [v0.5.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.5.0) | 2026-10-20 | 45 | Full history, recovered back to 24 Sep |
| [v0.4.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.4.0) | 2026-10-20 | 43–44 | Several tabs at once, leave when alone, personal history first |
| [v0.3.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.3.0) | 2026-10-18 | 38–42 | Queue panel: History fixes, Shuffle, mute |
| [v0.2.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.2.0) | 2026-10-18 | 33–37 | Gentler caching, download fixes, test suites |
| [v0.1.0](https://github.com/noone11121314/vocard-custom/releases/tag/v0.1.0) | 2026-10-18 | 1–32 | The customized Vocard deployment |

## Permissions and settings
- DJ users: specific people get every DJ control without the DJ role, next to
  the existing rules. Set per server in the dashboard or with
  `/settings djuser`; `music_admins` in `settings.json` makes someone DJ
  everywhere and lets them edit the lists. (63, issue #18)
- Normal members remove their own songs from the queue at once, and vote to
  remove a song someone else added (the same vote count as a skip). They can
  also seek, forward, rewind and replay while their own song plays. Clear
  queue, leave, filters and loop stay DJ-only. (54, issue #9)
- Anyone in the bot's voice channel can turn autoplay on or off, from
  `/autoplay`, the controller button or the dashboard; admins from anywhere.
  (59, issue #14)
- Members with the server's DJ role are no longer refused queue edits when
  the bot's cached copy of their roles is out of date: a refusal is
  re-checked against Discord first. (32)
- `/settings` and dashboard settings changes, including the DJ role, apply
  to the running bot immediately instead of after a restart. (32)
- Queue reordering and volume are open to every member in the channel. (2, 8)

## Volume
- The speaker icon next to the volume slider mutes and unmutes the bot;
  unmuting (here or from Discord) brings back the saved volume. (42)
- A song that couldn't be cached no longer plays much louder than the
  rest: random YouTube refusals are retried, a song someone is waiting for
  ignores the failure cooldown, and anything still unmeasured gets the
  typical adjustment instead of full volume. (35)
- The volume shows as a "NN%" pill next to the slider, highlighted while
  dragging, with a speaker icon that follows the level. (27, 31)
- One shared bot volume, 0–100 everywhere: dashboard, `/volume` and the
  Discord buttons. (28)
- The dashboard volume always matches what the bot plays, including after
  a restart; every change is saved. (27)
- Per-track loudness normalization to -14 LUFS, with every cached song
  measured and boosts capped so they can't clip. (10, 26)

## Playback
- Autoplay adds 10 songs whenever fewer than 20 are waiting, instead of a
  whole mix once the queue is empty. Songs people add play before autoplay's,
  and recently played songs aren't picked again. (66, issue #21)
- Library searches use Cantus's own match quality and order, and count album
  words too. (62, issue #16)
- Adding several songs quickly while one is still starting no longer plays
  one song's audio under another's name or skips the songs in between: only
  one song starts at a time. (61, issue #17)
- Searches also look in your own Cantus library (option, on once Cantus is
  connected): `/play` suggestions and the dashboard search list your songs
  first, and a typed `/play` plays from your library when a song there matches
  every word, accents ignored. (60, issue #15)
- The Discord controller has a 📻 Autoplay button, green when on, that always
  shows the real state however autoplay was switched. (58, issue #10)
- A misspelled search ("three coppers over mozdoz") plays YouTube's
  corrected match ("three choppers over mozdok") instead of finding nothing.
  (57, issue #13)
- Skips can't get stuck any more: if a skip lands while a song is still
  starting and the music stops, the bot notices within seconds and plays the
  next song. The dashboard also re-checks a Next that isn't confirmed within
  8 seconds instead of showing the next song twice. (53, issue #8)
- The voice channel status ("Now Playing: ...") shows every song, including
  titles with an apostrophe like "I'm", which used to leave it empty. (49,
  issue #4)
- Play your own songs and playlists from Cantus Flaccus: paste the connect
  code Cantus gives you (server and token in one) once in the dashboard
  (Settings -> Cantus), then
  `/cantus play` (search as you type) and `/cantus playlist`, or browse
  your songs and playlists in the dashboard's new Cantus tab. Songs show
  their real title, artist and cover, keep working after restarts, and are
  evened out in volume like the rest. Your Cantus songs stay yours: others
  only see them while they're queued (and can still move or skip them),
  never in history, and can't re-queue or save them. (46)
- The bot leaves about 10 seconds after it's left alone in its voice
  channel (adjustable: `timer_settings.alone_leave`); 24/7 mode pauses
  instead. (44)
- Far fewer songs are streamed instead of cached: yt-dlp now has the
  JavaScript runtime YouTube requires, and when YouTube's bot check blocks
  yt-dlp the song is fetched through invidious-companion and cached anyway.
  (36)
- New songs are cached gently: background downloads are capped at about
  1 MB/s and run one at a time, the song someone is waiting for gets a
  faster lane, and downloads plus loudness analysis run at low CPU and disk
  priority. Loudness analysis is about 4.5× faster. (33)
- Pause and seek take effect in well under a second (Lavalink send buffer
  back to its 400ms default). (25)
- Every song, even the first, is fully downloaded before it plays, so
  nothing stutters. (1, 11)
- The queue survives a bot restart: the bot rejoins, resumes the same song
  at the same position, and keeps the paused state. (18, 20, 23, 25)

## Dashboard
- The last cleared queue is listed on top of the History panel: Restore puts
  it back in order, and clicking a song adds just that one. Undo also shows in
  the pop-up, the empty queue panel and on `/clear`'s message. (67, issue #22)
- A song's page lists your own Cantus songs by the same artist first, then
  YouTube's recommendations. (65, issue #20)
- A small dot under the repeat icon shows that repeat is on, for one song or
  the whole queue. (64, issue #19)
- Dragging a queue song to the top or bottom of the list scrolls it, faster
  the closer you get to the edge and at full speed past it, up to the edge of
  the screen; mouse and touch. (56, issue #12)
- Every page has its own URL (`#/explore`, `#/track/<id>`, ...). Back, on
  the browser, the phone or the header arrow, steps back through the pages
  you opened instead of going to the login page; Forward and reload work.
  The back arrow no longer goes missing when Home's lists load late, and
  those lists no longer pull you out of a song you opened. (55, issue #11)
- A song's ⋯ menu stays open when someone adds a song or the next one
  starts; it closes only if that song leaves the list. (52, issue #7)
- Clicking a song in the queue moves it to the top and plays it (after the
  usual skip vote for non-DJs) instead of skipping every song before it. The
  right-click "Skip to" still jumps. (51, issue #6)
- The Cantus page's song and playlist lists no longer touch the line above
  them. (50, issue #5)
- Cantus songs carry a gold "Cantus" tag (and a 🎼 in Discord), so they're
  easy to tell from YouTube ones. Recommendations work for them too: the song
  is found on YouTube Music and its YouTube mix is used. Phones no longer
  offer to autofill a saved account into the search boxes. (47)
- New **Full history** page (menu): every song you played or added, in any
  server, and every song played in this server - each song once, with how
  many times it was played, grouped by day, with "Load more" to go further
  back. Click a song to queue it. Old history
  was imported from the bot's and Lavalink's logs (server history back to
  24 Sep; personal history before 18 Oct only partly). (45)
- Home shows your own lists first - "Recently added by you" and "Recently
  played by you", covering every server - then the server's lists,
  labelled with its name. All lists are newest-first. (44)
- The dashboard works in several tabs or on several devices at once; they
  used to kick each other off in an endless reload loop with a red error
  bar, and a background tab went blank. "Rate limited" no longer takes
  over the page. (43)
- A Shuffle button in the queue panel, next to "Clear queue"; shuffling 3
  queued songs before pressing play works too. (41)
- Clicking a song in History adds it to the end of the queue ("Back to" is
  still in its menu), and "Add to queue" now appears in every song menu.
  With duplicates turned off, songs that already played can still be
  queued again. (40)
- The song that's playing now also shows at the top of the History list,
  marked "Now playing". (39)
- The queue's History button works on a new server (shows "No songs played
  yet" instead of doing nothing), shows the played songs after the queue
  finishes, and no longer closes itself on the next update. (38)
- Remove/move hit the right copy of a song that's in the queue twice, and
  dashboards stay in sync after the queue has finished, after skipping a
  paused song, and with multi-song "play next". Found by a new randomized
  two-dashboard sync test. (34)
- Pages reload themselves when the connection drops, when the bot
  restarts, or after 10+ minutes away, instead of going half-empty. (29)
- Dashboard JS updates go live without restarting the dashboard
  (`dashboard/apply_js.sh`). (31)
- Multiple people's dashboards stay in sync: the loading song no longer
  shows twice, shuffle no longer scrambles other dashboards, and remove/move
  always hit the right song. Covered by a two-dashboard sync test. (19, 23, 26)
- Every playback button responds instantly. (14, 16)
- Caching progress is shown on queue cards and in Now Playing, updated
  without disturbing drag-to-reorder. (5, 13, 15, 22)
- Pasted links search immediately. (24)
- Home: "Recently played" (server-wide), "Recently added" and "Recently
  played by you"; Explore uses the server's own most-played songs. (9, 17, 21)
- Audio cache manager and cache size display. (6, 7)
- Spacebar no longer toggles play/pause while typing; controller button
  labels fixed. (3, 4)

## Reliability and operations
- After a reboot the bot keeps trying Lavalink until it's up, instead of
  giving up after one try and showing "There are no nodes available" until
  someone restarted it. The queue from before the reboot comes back once it
  connects. (48, issue #3)
- Every song's route is logged (`[CacheRoute]`), production bot logs are
  kept across redeploys (`./logs`), and `./cache_report.sh` shows per day
  how many songs were cached vs streamed and which route cached them. (37)
- `./run_tests.sh` runs every suite: unit, real-component integration
  tests (ffmpeg, MongoDB, Lavalink, websocket, restart restore), dashboard
  sync (scripted and randomized) and a real-Chromium page check. (34)
- The bot keeps retrying its dashboard connection until it's back. (29)
- Fixed silently dropped dashboard requests for members the bot hadn't
  cached yet. (12)
- Secrets live in ignored files and `.env`; redacted `*.example.*`
  templates are committed, and the Docker image no longer contains the bot
  token. (30)
- Staging bot alongside production; see
  [`docs/staging-deployment.md`](docs/staging-deployment.md).
