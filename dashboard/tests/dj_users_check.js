// Real-Chromium check of Settings -> DJ users (issue #18). A fake websocket
// plays the dashboard server + bot. Modes: "owner" (the bot's owner, not an
// admin: sees only DJ users), "admin" (every setting plus DJ users), "old"
// (a bot without the feature: no DJ users row). Run via browser_check.sh.
const fs = require("fs");
const { chromium } = require("playwright");

const MEMBERS = [
  { id: "100000000000000001", name: "Alex Doe", username: "alexdoe" },
  { id: "100000000000000002", name: "Sam", username: "sam" },
  { id: "100000000000000003", name: "<img src=x onerror=window.__xss=1>", username: "evil" },
];

async function open(browser, html, mode) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.__errors = [];
  page.on("pageerror", (e) => page.__errors.push(e.message));
  await page.addInitScript(({ mode, MEMBERS }) => {
    window.__sent = [];
    window.WebSocket = class {
      constructor() {
        this.readyState = 0;
        setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); this.push({ op: "initBot", userId: "111", botId: "999", botName: "Vocard", botAvatar: "" }); }, 0);
      }
      push(o) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(o) }), 5); }
      send(raw) {
        const m = JSON.parse(raw);
        window.__sent.push(m);
        if (m.op === "updateSelectedBot") this.push({ op: "initUser", userId: "111", data: { playlist: {}, inbox: [] } });
        if (m.op === "getMutualGuilds") this.push({ op: "getMutualGuilds", userId: "111", inviteGuilds: {},
          mutualGuilds: { "100": { name: "Server", avatar: null, banner: null, memberCount: 3 } } });
        if (m.op === "getSettings") {
          const base = { op: "getSettings", userId: "111", guild: { id: "100", name: "Server", avatar: null },
            options: { languages: ["EN"], queueModes: ["Queue", "FairQueue"], roles: mode === "owner" ? [] : ["DJ", "Everyone"] } };
          if (mode === "owner") this.push({ ...base, djUsersOnly: true, settings: { dj_users: [MEMBERS[0].id] }, options: { ...base.options, members: MEMBERS } });
          if (mode === "admin") this.push({ ...base, djUsersOnly: false, settings: { prefix: "!", dj: "DJ", dj_users: [MEMBERS[0].id] }, options: { ...base.options, members: MEMBERS } });
          if (mode === "old") this.push({ ...base, settings: { prefix: "!", dj: "DJ" } });
        }
      }
      close() {}
    };
    window.WebSocket.OPEN = 1; window.WebSocket.CLOSED = 3;
  }, { mode, MEMBERS });
  await page.route("http://localhost:8000/__check", (r) => r.fulfill({ contentType: "text/html", body: html }));
  await page.route(/\/static\/js\/(\w+)\.min\.js/, (r) => {
    const local = `.min/${r.request().url().match(/\/static\/js\/(\w+)\.min\.js/)[1]}.min.js`;
    return fs.existsSync(local) ? r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(local, "utf8"), headers: { ETag: '"local"' } }) : r.continue();
  });
  await page.goto("http://localhost:8000/__check", { waitUntil: "load" });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { location.hash = "#/servers"; });
  await page.waitForTimeout(600);
  await page.locator("#settings-page .server-card.access-server-settings").first().click();
  await page.waitForTimeout(500);
  return page;
}

const ui = (page) => page.evaluate(() => {
  const $p = $('[id^="server-page-100"]');
  return {
    rows: $p.find(".settings-row .title").map((_, e) => $(e).text()).get(),
    chips: $p.find(".dj-user-chip").map((_, e) => $(e).text().replace("close", "").trim()).get(),
    options: $p.find(".dj-user-add option").map((_, e) => $(e).val()).get().filter(Boolean),
    bar: $(".changes-bar").hasClass("show"),
  };
});

(async () => {
  const html = fs.readFileSync(".min/index.html", "utf8");
  const browser = await chromium.launch();
  let failures = 0;
  const report = (ok, text) => { if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"}  DJ users - ${text}`); };

  let page = await open(browser, html, "owner");
  let st = await ui(page);
  report(st.rows.length === 1 && st.rows[0] === "DJ users", `the bot owner sees only the DJ users setting (${st.rows.join(", ")})`);
  report(st.chips.length === 1 && st.chips[0] === "Alex Doe", `the current DJ user is listed (${st.chips.join(", ")})`);
  report(!st.options.includes(MEMBERS[0].id) && st.options.length === 2, "the picker offers only people not on the list");
  await page.selectOption('[id^="server-page-100"] .dj-user-add', MEMBERS[2].id);
  await page.waitForTimeout(200);
  st = await ui(page);
  const xss = await page.evaluate(() => window.__xss === 1 || $('[id^="server-page-100"] .dj-user-chip img').length > 0);
  report(st.chips.length === 2 && st.chips[1] === MEMBERS[2].name && !xss, "adding someone shows their name as text, never as HTML");
  report(st.bar, "the save bar appears after a change");
  await page.click('[id^="server-page-100"] .dj-user-chip[data-user-id="100000000000000001"] .dj-user-remove');
  await page.waitForTimeout(200);
  st = await ui(page);
  report(st.chips.length === 1 && st.options.includes(MEMBERS[0].id), "removing someone puts them back in the picker");
  await page.evaluate(() => $(".changes-bar .submit").trigger("click"));
  await page.waitForTimeout(900);
  const sent = await page.evaluate(() => window.__sent.filter((m) => m.op === "updateSettings").pop());
  report(sent && JSON.stringify(sent.settings) === JSON.stringify({ dj_users: [MEMBERS[2].id] }) && sent.guildId === "100",
    `Save sends just the new list with the ids as text (${JSON.stringify(sent && sent.settings)})`);
  report(page.__errors.length === 0, `owner: no page errors${page.__errors.length ? ": " + page.__errors.join(" | ") : ""}`);
  await page.close();

  page = await open(browser, html, "admin");
  st = await ui(page);
  report(st.rows.includes("DJ users") && st.rows.length > 5, `an admin sees every setting plus DJ users (${st.rows.length} rows)`);
  report(page.__errors.length === 0, `admin: no page errors${page.__errors.length ? ": " + page.__errors.join(" | ") : ""}`);
  await page.close();

  page = await open(browser, html, "old");
  st = await ui(page);
  report(!st.rows.includes("DJ users") && st.rows.length > 5, "a bot without the feature shows the settings as before");
  report(page.__errors.length === 0, `old bot: no page errors${page.__errors.length ? ": " + page.__errors.join(" | ") : ""}`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})();
