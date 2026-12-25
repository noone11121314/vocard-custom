// Real-Chromium check of the cleared queue (issue #22): on top of the History
// panel with Restore, single songs, Show all, and Undo in the pop-up. Desktop
// and phone. Saves .min/cleared-<name>.png. Run via browser_check.sh.
const fs = require("fs");
const { chromium } = require("playwright");
const TRACKS = JSON.parse(fs.readFileSync("fixture_track_ids.json", "utf8"));

(async () => {
  const html = fs.readFileSync(".min/index.html", "utf8");
  const browser = await chromium.launch();
  let failures = 0;
  for (const [name, viewport, isDj] of [["desktop", { width: 1440, height: 900 }, true], ["phone", { width: 390, height: 844 }, true], ["normal member", { width: 1440, height: 900 }, false]]) {
    const report = (ok, text) => { if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"}  Cleared queue - ${name}: ${text}`); };
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => {
      window.WebSocket = class {
        constructor() { window.__ws = this; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 0); }
        send(m) { (window.__sent = window.__sent || []).push(JSON.parse(m)); }
        close() {}
      };
      window.WebSocket.OPEN = 1; window.WebSocket.CLOSED = 3;
    });
    await page.route("http://localhost:8000/__check", (r) => r.fulfill({ contentType: "text/html", body: html }));
    await page.route(/\/static\/js\/(\w+)\.min\.js/, (r) => {
      const local = `.min/${r.request().url().match(/\/static\/js\/(\w+)\.min\.js/)[1]}.min.js`;
      return fs.existsSync(local) ? r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(local, "utf8"), headers: { ETag: '"local"' } }) : r.continue();
    });
    await page.goto("http://localhost:8000/__check", { waitUntil: "load" });
    await page.waitForFunction(() => window.__ws && window.__ws.onmessage, null, { timeout: 10000 });
    const msg = async (m, wait = 500) => { await page.evaluate((m) => window.__ws.onmessage({ data: JSON.stringify({ guildId: "555", ...m }) }), m); await page.waitForTimeout(wait); };
    const sent = (op) => page.evaluate((op) => { const r = (window.__sent || []).filter((m) => m.op === op); window.__sent = []; return r; }, op);
    const list = (sel) => page.evaluate((sel) => $(sel).map(function () { return $(this).data("id"); }).get(), sel);
    const ref = (ids) => ids.map((trackId) => ({ trackId, requesterId: "111" }));
    const init = (tracks, extra = {}) => ({
      op: "initPlayer", userId: "111", users: [{ userId: "111", avatarUrl: "", name: "me" }], tracks: ref(tracks),
      repeatMode: "off", channelName: "General", currentQueuePosition: 1, hasCurrentTrack: true, loadingTrackId: null, currentPosition: 0,
      isPlaying: true, isPaused: false, isDj, autoplay: false, volume: 30, filters: [], availableFilters: [], prefetchStatuses: {},
      cacheStats: { entries: 0, approxBytes: 0 }, ...extra,
    });
    const upcoming = TRACKS.slice(1, 6);
    await msg(init(TRACKS.slice(0, 6)));
    await page.evaluate(() => { $("#screen-loader").hide(); $(".queue-container").removeClass("close"); });
    if (name === "phone") await page.evaluate(() => $(".queue-container").addClass("active"));

    report(await page.evaluate(() => $("#cleared-queue").length) === 0, "nothing shown before a clear (also with an older bot)");

    await msg({ op: "clearQueue", queueType: "queue", requesterId: "111", cleared: { tracks: ref(upcoming), age: 0 } }, 1500);
    const undo = await page.evaluate(() => $(".alert-msg .undo-clear").is(":visible"));
    report(undo === isDj, `the pop-up ${isDj ? "offers" : "doesn't offer"} Undo`);
    report(await page.evaluate(() => $("#cleared-note").text().replace(/\s+/g, " ").trim()) === (isDj ? "Cleared 5 songs Undo" : ""), `the empty queue panel ${isDj ? "offers Undo" : "stays as before"}`);
    if (isDj) {
      await page.screenshot({ path: `.min/cleared-popup-${name}.png` });
      await sent("restoreQueue");
      await page.click("#undo-clear-note");
      report((await sent("restoreQueue")).length === 1, "Undo in the panel asks the bot to restore");
    }
    if (isDj && name !== "phone") {  // on a phone the panel covers the pop-up
      const box = await page.locator(".alert-msg .undo-clear").boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      report((await sent("restoreQueue")).length === 1, "a real click on Undo asks the bot to restore");
    }

    // Someone adds a song, then the History panel is opened.
    await msg({ op: "addTrack", tracks: [TRACKS[7]], position: 1, requesterId: "111" });
    report(await page.evaluate(() => $("#cleared-note").length) === 0, "the panel's Undo goes once something is queued");
    await page.click("#toggle-history-list", { force: true });
    await page.waitForTimeout(700);
    const info = await page.evaluate(() => ({ text: $("#cleared-info").text(), seen: getComputedStyle(document.getElementById("cleared-info")).opacity === "1" && getComputedStyle(document.getElementById("cleared-age")).opacity === "1", restore: $("#restore-queue").is(":visible"), first: $("#history-section").children().first().attr("id") }));
    report(info.first === "cleared-queue" && info.seen && info.text === "5 songs, just now", `on top of History: "${info.text}"`);
    report(info.restore === isDj, `Restore ${isDj ? "shown" : "hidden"}`);
    report(JSON.stringify(await list("#cleared-tracks .track")) === JSON.stringify(upcoming.slice(0, 3)), "first 3 songs in order");
    await page.screenshot({ path: `.min/cleared-${name}.png` });

    await page.click("#cleared-toggle-all");
    report(JSON.stringify(await list("#cleared-tracks .track")) === JSON.stringify(upcoming), "Show all lists every song");
    await sent("addTracks");
    await page.click("#cleared-tracks .track:nth-child(2) .title");
    report(JSON.stringify((await sent("addTracks")).map((m) => m.tracks)) === JSON.stringify([[upcoming[1]]]), "clicking one song adds only that one");
    await page.click("#cleared-tracks .track:nth-child(2) > .material-symbols-outlined", { force: true });
    await page.waitForTimeout(300);
    const menu = await page.evaluate(() => [!!document.getElementById("context-play-add-to-queue"), !!document.getElementById("context-back-to")]);
    report(menu[0] && !menu[1], "its menu has Add to queue, not Back to");
    await page.evaluate(() => removeContextMenu());

    // A reload gets it again, with its age.
    await msg(init([TRACKS[0], TRACKS[7]], { cleared: { tracks: ref(upcoming), age: 125 } }));
    report(await page.evaluate(() => $("#cleared-info").text()) === "5 songs, 2 minutes ago", "still there after a reload");
    if (isDj) {
      await sent("restoreQueue");
      await page.click("#restore-queue");
      report((await sent("restoreQueue")).length === 1, "Restore asks the bot");
    }
    await msg({ op: "restoreQueue", tracks: ref(upcoming), cleared: null, requesterId: "111" });
    const after = await page.evaluate(() => $("#cleared-queue").length);
    report(after === 0 && JSON.stringify(await list("#queue .track")) === JSON.stringify([...upcoming, TRACKS[7]]), "restored songs come back in order, ahead of the one added since");
    report(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
    await page.close();
  }
  await browser.close();
  process.exit(failures ? 1 : 0);
})();
