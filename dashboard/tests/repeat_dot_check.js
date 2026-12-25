// Real-Chromium check of the repeat button's dot (issue #19): shown while
// repeat is on (one song or the whole queue), gone when it's off, at desktop
// width, driven by the bot's own repeatTrack message. Saves screenshots to
// .min/repeat-<mode>.png. Run via browser_check.sh.
const fs = require("fs");
const { chromium } = require("playwright");

(async () => {
  const html = fs.readFileSync(".min/index.html", "utf8");
  const browser = await chromium.launch();
  let failures = 0;
  const report = (ok, text) => { if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"}  Repeat dot - ${text}`); };
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.WebSocket = class {
      constructor() {
        window.__ws = this;
        this.readyState = 0;
        setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); this.push({ op: "initBot", userId: "111", botId: "999", botName: "Vocard", botAvatar: "" }); }, 0);
      }
      push(o) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(o) }), 5); }
      send(raw) { if (JSON.parse(raw).op === "updateSelectedBot") this.push({ op: "initUser", userId: "111", data: { playlist: {}, inbox: [] } }); }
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
  await page.waitForTimeout(2000);
  await page.evaluate(() => { $("#screen-loader").hide(); });

  const center = page.locator(".control-container .center .actions");
  for (const [mode, icon, dot] of [["off", "repeat", false], ["track", "repeat_one", true], ["queue", "repeat", true], ["off", "repeat", false]]) {
    await page.evaluate((mode) => window.__ws.push({ op: "repeatTrack", repeatMode: mode, requesterId: "111" }), mode);
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => {
      const el = document.getElementById("repeat-btn"), a = getComputedStyle(el, "::after");
      return { icon: el.textContent, dot: a.content === '""' && a.width === "4px" && a.position === "absolute", color: a.backgroundColor };
    });
    report(st.icon === icon && st.dot === dot, `${mode}: icon ${st.icon}, ${st.dot ? `dot (${st.color})` : "no dot"}`);
    const b = await center.boundingBox();
    await page.screenshot({ path: `.min/repeat-${mode}.png`, clip: { x: b.x - 10, y: b.y - 12, width: b.width + 20, height: b.height + 30 } });
  }
  report(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})();
