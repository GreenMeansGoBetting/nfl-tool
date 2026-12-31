// ---- Member profile sync (Discord login) ----
// Saved plays, picks, notes and summary rails follow the logged-in Discord
// member to any device. localStorage stays the working copy -- every
// existing load*/save* function is unchanged and synchronous -- and this
// file mirrors the keys below to /api/state (functions/_middleware.js,
// Cloudflare D1), one row per member per key. Replaced the old
// owner-only Firebase sync.
//
// Merge rules:
//   * Every local save stamps the key's time (SYNC_META_KEY) and sends it
//     up; the server keeps the newest write per key.
//   * On load and whenever the tab regains focus, server values newer than
//     this device's copy replace it and the page redraws.
//   * Data saved in this browser BEFORE profiles existed (no stamp yet) is
//     merged with the profile rather than overwritten -- lists by id,
//     objects by key -- so a second device's old picks aren't lost.
// Off the Cloudflare site (local dev, profiles not set up) /api/state
// isn't there and everything quietly stays local-only.

// ---- Member settings (the gear beside the account chip; the owner, 2026-10-15) ----
// One gear on every page opens Settings: how odds are shown, the color set
// for good / middle / bad numbers, and My Books. Saved per member (synced
// below), read by every page as it draws, so these are globals: showOdds()
// for every price on the site, scaleHsla() for every red-to-green shade.
const GMG_SETTINGS_KEY = "nfl-tool.settings.v1"; // { odds: "american"|"decimal"|"percent", colors: set id, custom: {good, mid, bad}, tz: "auto"|zone id, unit: dollars a unit (My Plays) | null }
let gmgSettingsCache = null;
function gmgSettings() {
  if (!gmgSettingsCache) {
    try { gmgSettingsCache = JSON.parse(localStorage.getItem(GMG_SETTINGS_KEY)) || {}; } catch (e) { gmgSettingsCache = {}; }
  }
  return gmgSettingsCache;
}
function saveGmgSettings(value) {
  gmgSettingsCache = value;
  try { localStorage.setItem(GMG_SETTINGS_KEY, JSON.stringify(value)); } catch (e) {}
  window.NFLSync?.push(GMG_SETTINGS_KEY, value);
}

// A price (American odds: a number or text like "+150") the way this member
// reads odds: American (the default), decimal, or the chance it implies.
// Saved plays keep American; only what is shown changes.
function showOdds(n) {
  if (n === null || n === undefined || n === "") return "";
  const v = typeof n === "number" ? n : parseFloat(String(n).replace(/[^\d.+-]/g, ""));
  if (!Number.isFinite(v) || Math.abs(v) < 100) return String(n);
  const mode = gmgSettings().odds;
  const dec = v > 0 ? 1 + v / 100 : 1 + 100 / -v;
  if (mode === "decimal") return dec.toFixed(2);
  if (mode === "percent") return `${(100 / dec).toFixed(1)}%`;
  return v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`;
}

// Time zone (the owner, 2026-10-29): every game time on every sport is shown
// in the member's zone. "auto" (the default) is the browser's own zone; the
// rest are picked by hand. The data keeps Eastern `time` / `date` (and true
// UTC `start_utc` on NBA / NHL games); only what is shown changes.
const GMG_TIME_ZONES = [
  { id: "auto", name: "Auto (Detect My Location)" },
  { id: "America/New_York", name: "Eastern", abbr: "ET" },
  { id: "America/Chicago", name: "Central", abbr: "CT" },
  { id: "America/Denver", name: "Mountain", abbr: "MT" },
  { id: "America/Phoenix", name: "Arizona", abbr: "MST" },
  { id: "America/Los_Angeles", name: "Pacific", abbr: "PT" },
  { id: "America/Anchorage", name: "Alaska", abbr: "AKT" },
  { id: "Pacific/Honolulu", name: "Hawaii", abbr: "HST" },
  { id: "America/Puerto_Rico", name: "Atlantic (Puerto Rico)", abbr: "AT" },
  { id: "Europe/London", name: "UK (London)", abbr: "UK" },
];
const gmgFormatters = {};
function gmgFormatter(zone, opts) {
  const k = zone + JSON.stringify(opts);
  if (!gmgFormatters[k]) {
    try { gmgFormatters[k] = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: zone }); } catch (e) { gmgFormatters[k] = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "America/New_York" }); }
  }
  return gmgFormatters[k];
}
// The zone times are shown in: the member's pick, else this browser's own zone.
function gmgTimeZone() {
  const pick = gmgSettings().tz;
  if (pick && pick !== "auto" && GMG_TIME_ZONES.some((z) => z.id === pick)) return pick;
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York"; } catch (e) { return "America/New_York"; }
}
// "ET" / "CT" / "PT"... for the listed zones (no daylight / standard split,
// the way TV listings read); any other zone gets the browser's short name.
function gmgZoneAbbr(at = new Date(), zone = gmgTimeZone()) {
  const known = GMG_TIME_ZONES.find((z) => z.id === zone);
  if (known) return known.abbr;
  const part = gmgFormatter(zone, { hour: "numeric", timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName");
  return part ? part.value : "";
}
// An Eastern wall-clock time ("2026-11-08", "13:00") as the real moment.
function gmgEasternToDate(date, hhmm) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const want = Date.UTC(y, mo - 1, d, h, mi);
  const wall = (t) => {
    const p = Object.fromEntries(gmgFormatter("America/New_York", { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  };
  let t = want + 5 * 3600000; // EST guess, then corrected by what New York's clock reads
  t += want - wall(t);
  t += want - wall(t);
  return new Date(t);
}
// A game day as every page writes it: "Mon, Nov 23" ("" without a date). Dates
// are the Eastern game day, so no time zone is applied.
function gmgDayLabel(date) {
  return date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "";
}
// The day bar over an NBA / NHL page's games (#schedule-scroller, #day-label,
// #day-prev / #day-next), for day `index` of the sorted dates `all`: one copy
// (2026-11-23; it had been pasted into 14 pages). `empty` = the label with no
// days; `scroller: false` leaves #schedule-scroller to the page. Returns the date.
function gmgDayBar(all, index, { empty = "", scroller = true } = {}) {
  const $ = (id) => document.getElementById(id);
  const date = all[index];
  if (scroller) $("schedule-scroller").hidden = !all.length;
  $("day-label").textContent = date ? gmgDayLabel(date) : empty;
  $("day-prev").disabled = index <= 0;
  $("day-next").disabled = index >= all.length - 1;
  return date;
}
// A game's start as the member reads it: "7:00 PM CT" (abbr = false: "7:00 PM").
// g = {start_utc} (true UTC, NBA / NHL) or {date, time} (Eastern, every sport).
function gmgGameTime(g, abbr = true) {
  if (!g || !(g.start_utc || g.time)) return "";
  let at = null;
  if (g.start_utc) at = new Date(String(g.start_utc).replace(/(T\d\d:\d\d)Z$/, "$1:00Z"));
  if (!at || Number.isNaN(at.getTime())) at = gmgEasternToDate(g.date || new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }), g.time);
  return gmgClock(at, abbr);
}
// Any moment (Date, ms or ISO text) as a clock time in the member's zone.
function gmgClock(at, abbr = true) {
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const zone = gmgTimeZone();
  const clock = gmgFormatter(zone, { hour: "numeric", minute: "2-digit" }).format(d);
  return abbr ? `${clock} ${gmgZoneAbbr(d, zone)}`.trim() : clock;
}

// Color sets for good / middle / bad numbers. "standard" is the site's own
// green / yellow / red and changes nothing; the others repaint the tier
// tokens (--good, --mid, --bad) and every red-to-green shade.
const GMG_COLOR_SETS = {
  standard: { name: "Green / Red", good: "#22c55e", mid: "#eab308", bad: "#ef4444" },
  blueorange: { name: "Blue / Orange", note: "Easiest with red-green color blindness", good: "#3b82f6", mid: "#eab308", bad: "#e2531d" },
  bluered: { name: "Blue / Red", good: "#3b82f6", mid: "#eab308", bad: "#ef4444" },
  tealpink: { name: "Teal / Pink", good: "#14b8a6", mid: "#eab308", bad: "#ec4899" },
  custom: { name: "Pick my own", good: "#22c55e", mid: "#eab308", bad: "#ef4444" },
};
function gmgColorSet() {
  const s = gmgSettings();
  const id = GMG_COLOR_SETS[s.colors] ? s.colors : "standard";
  if (id === "standard") return null;
  return id === "custom" ? { ...GMG_COLOR_SETS.custom, ...(s.custom || {}) } : GMG_COLOR_SETS[id];
}
const gmgRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const gmgMix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));

// A shade on the site's red (hue 0) to yellow (60) to green (120+) scale.
// With the standard colors it is exactly hsla(hue, s%, l%, a); with another
// set, the same spot between that set's bad, middle and good colors.
function scaleHsla(hue, s, l, a = 1) {
  const set = gmgColorSet();
  if (!set) return a === 1 ? `hsl(${hue},${s}%,${l}%)` : `hsla(${hue},${s}%,${l}%,${a})`;
  const [good, mid, bad] = [gmgRgb(set.good), gmgRgb(set.mid), gmgRgb(set.bad)];
  let rgb = hue >= 60 ? gmgMix(mid, good, Math.min(1, (hue - 60) / 60)) : gmgMix(bad, mid, Math.max(0, hue / 60));
  if (l > 45) rgb = gmgMix(rgb, [255, 255, 255], (l - 45) / 55);
  else if (l < 45) rgb = gmgMix(rgb, [0, 0, 0], (45 - l) / 45);
  return `rgba(${rgb.join(",")},${a})`;
}

// The tier tokens for a chosen set, both themes (a style tag after the
// stylesheets, so it wins without touching style.css).
function applyGmgColors() {
  let tag = document.getElementById("gmg-color-set");
  const set = gmgColorSet();
  if (!set) {
    if (tag) tag.remove();
    return;
  }
  if (!tag) {
    tag = document.createElement("style");
    tag.id = "gmg-color-set";
    document.head.appendChild(tag);
  }
  const tokens = (light) => ["good", "mid", "bad"].map((k) => {
    const rgb = gmgRgb(set[k]);
    const text = light ? gmgMix(rgb, [0, 0, 0], 0.55) : gmgMix(rgb, [255, 255, 255], 0.4);
    return `--${k}:rgb(${rgb});--${k}-rgb:${rgb.join(", ")};--${k}-text:rgb(${text});`;
  }).join("");
  tag.textContent = `html:root{${tokens(false)}}html:root[data-theme="light"]{${tokens(true)}}`;
}
applyGmgColors();

// My Books (synced per member): the books a member hides. Every price list
// and best price (book-odds.js) skips them.
const GMG_BOOKS = {
  draftkings: "DraftKings", fanduel: "FanDuel", betmgm: "BetMGM", caesars: "Caesars", fanatics: "Fanatics",
  bet365: "bet365", thescore: "theScore", betrivers: "BetRivers", hard_rock: "Hard Rock", bally_bet: "Bally Bet",
  circa: "Circa", pinnacle: "Pinnacle", novig: "Novig", prophetx: "ProphetX", kalshi: "Kalshi",
  polymarket_us: "Polymarket", fliff: "Fliff", "4cx": "4CX", underdog_dfs: "Underdog",
};
const MY_BOOKS_KEY = "nfl-tool.my-books.v1"; // { hidden: [book ids] }
function myBooks() {
  try { return JSON.parse(localStorage.getItem(MY_BOOKS_KEY)) || {}; } catch (e) { return {}; }
}
function saveMyBooks(value) {
  try { localStorage.setItem(MY_BOOKS_KEY, JSON.stringify(value)); } catch (e) {}
  window.NFLSync?.push(MY_BOOKS_KEY, value);
}

// The Settings window. Books change the open page at once; odds and colors
// redraw it when the window closes (every page draws them as it renders).
// ---- My Plays (my-plays.html; the owner, 2026-10-20) ----
// The NHL pages' saved plays: the box beside each play (nhl-common.js
// nhlPlayBox). The NFL's stay where they always were (common.js,
// nfl-tool.possible-plays.v1, untouched); My Plays shows both, graded.
const GMG_NHL_PLAYS_KEY = "nfl-tool.nhl-plays.v1";
function loadNhlPlays() {
  try { return JSON.parse(localStorage.getItem(GMG_NHL_PLAYS_KEY)) || []; } catch (e) { return []; }
}
function saveNhlPlays(list) {
  try { localStorage.setItem(GMG_NHL_PLAYS_KEY, JSON.stringify(list)); } catch (e) {}
  window.NFLSync?.push(GMG_NHL_PLAYS_KEY, list);
}
// The NBA pages' saved plays (First Basket's every-book window: click a price
// to save it; 2026-10-21), graded on My Plays.
const GMG_NBA_PLAYS_KEY = "nfl-tool.nba-plays.v1";
function loadNbaPlays() {
  try { return JSON.parse(localStorage.getItem(GMG_NBA_PLAYS_KEY)) || []; } catch (e) { return []; }
}
function saveNbaPlays(list) {
  try { localStorage.setItem(GMG_NBA_PLAYS_KEY, JSON.stringify(list)); } catch (e) {}
  window.NFLSync?.push(GMG_NBA_PLAYS_KEY, list);
}
// The NBA player prop markets (book_odds props keys; the player card's Odds
// tab saves them): stat -> [label, unit, the game log fields it adds up].
// My Plays grades a saved one from nba/props.json's game logs.
const GMG_NBA_PROP_STATS = {
  points: ["Points", "points", ["pts"]],
  rebounds: ["Rebounds", "rebounds", ["reb"]],
  assists: ["Assists", "assists", ["ast"]],
  threes: ["3-Pointers Made", "3s", ["fg3m"]],
  pra: ["Pts + Reb + Ast", "PRA", ["pts", "reb", "ast"]],
  pr: ["Pts + Reb", "P+R", ["pts", "reb"]],
  pa: ["Pts + Ast", "P+A", ["pts", "ast"]],
  ra: ["Reb + Ast", "R+A", ["reb", "ast"]],
  steals: ["Steals", "steals", ["stl"]],
  blocks: ["Blocks", "blocks", ["blk"]],
  stocks: ["Steals + Blocks", "stl+blk", ["stl", "blk"]],
  turnovers: ["Turnovers", "turnovers", ["tov"]],
};
// The Yes / No markets (the player card, 2026-11-20): market -> [label, categories with 10+ needed].
// Saved with side "yes" / "no" and no line; a Yes wins when he reached 10 in that many of points,
// rebounds, assists, steals and blocks.
const GMG_NBA_YES_NO = {
  double_double: ["Double Double", 2],
  triple_double: ["Triple Double", 3],
};
// How many of the five categories he reached 10 in, or null when the box score lacks one.
function gmgNbaTens(row) {
  const parts = ["pts", "reb", "ast", "stl", "blk"];
  if (parts.some((f) => row[f] === null || row[f] === undefined)) return null;
  return parts.filter((f) => row[f] >= 10).length;
}
// A log row's total for a stat, or null when the box score lacks a part.
function gmgNbaStatValue(stat, row) {
  const parts = (GMG_NBA_PROP_STATS[stat] || [])[2] || [];
  if (!parts.length || parts.some((f) => row[f] === null || row[f] === undefined)) return null;
  return parts.reduce((a, f) => a + row[f], 0);
}

const GMG_ODDS_FORMATS = [
  { id: "american", name: "American", sample: "-110 / +150" },
  { id: "decimal", name: "Decimal", sample: "1.91 / 2.50" },
  { id: "percent", name: "Percent", sample: "52.4% / 40.0%" },
];
let gmgSettingsOpenedWith = null;
function gmgSettingsModal() {
  let overlay = document.getElementById("settings-modal");
  if (overlay) return overlay;
  overlay = document.createElement("div");
  overlay.id = "settings-modal";
  overlay.className = "modal-overlay";
  overlay.hidden = true;
  overlay.innerHTML = '<div class="modal-box"><button type="button" class="modal-close" aria-label="Close">&times;</button><div class="set-content"></div></div>';
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest(".modal-close, .set-done")) return closeGmgSettings();
    const fmt = e.target.closest("[data-odds-format]");
    if (fmt) {
      saveGmgSettings({ ...gmgSettings(), odds: fmt.dataset.oddsFormat });
      return drawGmgSettings();
    }
    const set = e.target.closest("[data-color-set]");
    if (set) {
      saveGmgSettings({ ...gmgSettings(), colors: set.dataset.colorSet });
      applyGmgColors();
      return drawGmgSettings();
    }
    const chip = e.target.closest(".bo-chip");
    if (chip) {
      const hidden = new Set(myBooks().hidden || []);
      hidden.has(chip.dataset.book) ? hidden.delete(chip.dataset.book) : hidden.add(chip.dataset.book);
      saveMyBooks({ hidden: [...hidden] });
      drawGmgSettings();
      document.dispatchEvent(new CustomEvent("my-books-changed"));
    }
  });
  overlay.addEventListener("change", (e) => {
    const unit = e.target.closest("[data-unit-size]");
    if (unit) {
      const v = Math.round(Number(unit.value) * 100) / 100;
      saveGmgSettings({ ...gmgSettings(), unit: v > 0 ? v : null });
      return drawGmgSettings();
    }
    const tz = e.target.closest("[data-time-zone]");
    if (tz) {
      saveGmgSettings({ ...gmgSettings(), tz: tz.value });
      return drawGmgSettings();
    }
    const pick = e.target.closest("[data-custom-color]");
    if (!pick) return;
    const s = gmgSettings();
    const custom = { ...GMG_COLOR_SETS.custom, ...(s.custom || {}), [pick.dataset.customColor]: pick.value };
    saveGmgSettings({ ...s, colors: "custom", custom });
    applyGmgColors();
    drawGmgSettings();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !overlay.hidden) closeGmgSettings();
  });
  return overlay;
}
function drawGmgSettings() {
  const overlay = gmgSettingsModal();
  const s = gmgSettings();
  const odds = GMG_ODDS_FORMATS.some((f) => f.id === s.odds) ? s.odds : "american";
  const colors = GMG_COLOR_SETS[s.colors] ? s.colors : "standard";
  const hidden = myBooks().hidden || [];
  const tz = GMG_TIME_ZONES.some((z) => z.id === s.tz) ? s.tz : "auto";
  const zoneNow = gmgTimeZone();
  const zoneName = (GMG_TIME_ZONES.find((z) => z.id === zoneNow) || { name: zoneNow.replace(/_/g, " ") }).name;
  const swatches = (set) => {
    const [good, mid, bad] = [gmgRgb(set.good), gmgRgb(set.mid), gmgRgb(set.bad)];
    return [0, 1, 2, 3, 4, 5, 6].map((k) => {
      const t = k / 6;
      const rgb = t <= 0.5 ? gmgMix(good, mid, t * 2) : gmgMix(mid, bad, (t - 0.5) * 2);
      return `<i style="background:rgb(${rgb})"></i>`;
    }).join("");
  };
  const custom = { ...GMG_COLOR_SETS.custom, ...(s.custom || {}) };
  overlay.querySelector(".set-content").innerHTML = `<h3 class="bo-title">Settings</h3>
    <div class="bo-sub">Saved to your account, on every page and device.</div>
    <div class="bo-lbl bo-field">Odds format</div>
    <div class="set-odds">${GMG_ODDS_FORMATS.map((f) => `<button type="button" class="set-opt${f.id === odds ? " set-on" : ""}" data-odds-format="${f.id}"><b>${f.name}</b><small>${f.sample}</small></button>`).join("")}</div>
    <div class="bo-lbl bo-field">Time Zone <span class="set-hint">${zoneName} &middot; ${gmgClock(new Date())}</span></div>
    <select class="set-tz" data-time-zone aria-label="Time Zone">${GMG_TIME_ZONES.map((z) => `<option value="${z.id}"${z.id === tz ? " selected" : ""}>${z.name}${z.abbr ? ` (${z.abbr})` : ""}</option>`).join("")}</select>
    <div class="bo-lbl bo-field">Colors <span class="set-hint">good to bad</span></div>
    <div class="set-colors">${Object.entries(GMG_COLOR_SETS).map(([id, set]) => {
      const shown = id === "custom" ? custom : set;
      return `<button type="button" class="set-opt set-color${id === colors ? " set-on" : ""}" data-color-set="${id}"><b>${set.name}</b><span class="set-swatch">${swatches(shown)}</span>${set.note ? `<small>${set.note}</small>` : ""}</button>`;
    }).join("")}</div>
    ${colors === "custom" ? `<div class="set-custom">${[["good", "Good"], ["mid", "Middle"], ["bad", "Bad"]].map(([k, label]) => `<label><input type="color" value="${custom[k]}" data-custom-color="${k}"> ${label}</label>`).join("")}</div>` : ""}
    <div class="bo-lbl bo-field">My Plays Unit Size <span class="set-hint">${s.unit > 0 ? `results in dollars, 1 unit = $${s.unit}` : "blank = results in units"}</span></div>
    <label class="set-unit"><span>$</span><input type="number" min="0" step="any" inputmode="decimal" data-unit-size value="${s.unit > 0 ? s.unit : ""}" placeholder="Units" aria-label="Unit Size In Dollars"></label>
    <div class="bo-lbl bo-field">My Books</div>
    <div class="bo-sub">Only the books you turn on are shown and used for the best price.</div>
    <div class="bo-chips set-books">${Object.entries(GMG_BOOKS).map(([id, name]) => `<button type="button" class="bo-chip${hidden.includes(id) ? "" : " bo-on"}" data-book="${id}"><span class="bo-box">${hidden.includes(id) ? "" : "&#10003;"}</span>${name}</button>`).join("")}</div>
    <div class="set-actions"><button type="button" class="set-done">Done</button></div>`;
}
function openGmgSettings(section) {
  const overlay = gmgSettingsModal();
  gmgSettingsOpenedWith = gmgSettingsDrawn();
  drawGmgSettings();
  overlay.hidden = false;
  if (section === "books") overlay.querySelector(".set-books")?.scrollIntoView({ block: "center" });
  if (section === "units") overlay.querySelector("[data-unit-size]")?.focus();
}
// The settings every page draws with (My Books redraws price lists by itself).
const gmgSettingsDrawn = () => { const s = gmgSettings(); return JSON.stringify({ odds: s.odds, colors: s.colors, custom: s.custom, tz: s.tz, unit: s.unit || null }); };
function closeGmgSettings() {
  const overlay = document.getElementById("settings-modal");
  if (!overlay || overlay.hidden) return;
  // a unit size typed in and closed without leaving the box still counts
  const unit = overlay.querySelector("[data-unit-size]");
  if (unit && unit.value !== String(gmgSettings().unit || "")) unit.dispatchEvent(new Event("change", { bubbles: true }));
  overlay.hidden = true;
  if (gmgSettingsDrawn() !== gmgSettingsOpenedWith) location.reload(); // every price, shade, time and result is drawn with the page
}
window.GMGSettings = { open: openGmgSettings };

// ---- What's new (the owner, 2026-10-15) ----
// The site's updates, in a popup each member sees once: the first page they
// open after a new update is posted shows the ones they haven't seen, with
// the earlier ones folded underneath. "What's new" in the account chip opens
// it again. A NEW UPDATE IS ONE ENTRY AT THE TOP of this list (id = the date;
// a second one on the same day gets "2026-10-15b"). `text` is the owner's
// wording; the first words in <b> name the feature. An optional `slides`
// ([[image, caption], ...], images in brand/updates/, served on every sport's
// address) shows a photo carousel above the list (the owner, 2026-11-04).
// An optional `sport` ("nfl" / "nba" / "nhl") shows it only on that sport's
// pages, and `until` (an Eastern date) is the last day it opens on its own;
// after that it sits folded under "Earlier updates" (the owner, 2026-11-11:
// "only when people click into nhl today").
// An optional `big` ({title, text, status: [[name, words, live]], phones: [[image, alt]]}) turns it into a
// big announcement: a banner with the sports' status and phone screenshots in frames (the owner, 2026-12-03).
const GMG_UPDATES = [
  {
    id: "2026-12-31",
    items: [
      ["✅", "<b>Team Bets In My Plays</b>: check the box beside any spread, total or moneyline to save it, and it grades itself from the final score. NFL: the Odds table in Game Previews. NBA: Matchup Keys and Dunk Digest. NHL: The Line in Game Previews, puck line included. (Member request)"],
    ],
  },
  {
    id: "2026-12-08b", // its own id: the 2026-12-08 note went live first, and a member who saw it would miss a line added there
    items: [
      ["💵", "<b>My Plays In Dollars</b>: set how much one unit is with the Set Unit Size button on My Plays (or My Plays Unit Size in Settings), and My Plays shows your results in dollars with the units beside them. Leave it blank to keep units. (Member request)"],
    ],
  },
  {
    id: "2026-12-08",
    items: [
      ["🏈", "<b>New NFL Tool: Slate Standouts</b>: every mismatch of the week in one place, like the NBA page. Team spots read both sides (the offense's number and what the defense gives up), and player spots show how QBs, RBs, WRs and TEs have done against this defense over their own averages. Click a player to see every game behind it, or Sort By Game for same-game parlays. It's next to Vs Position in the NFL menu. (Member request)"],
    ],
  },
  {
    id: "2026-12-04",
    items: [
      ["🏈", "<b>NFL On Your Phone</b>: the NFL pages now fit your screen too. On Best Plays, each play shows the player, the bet, the price, the edge and the reasons together, with buttons to sort the list."],
      ["🔍", "<b>Tap A Summary Card To Make It Bigger</b>: the TD, Game and Props Summary cards open full size on a phone. Swipe to move around, and the checkboxes and pick buttons work there."],
      ["📱", "<b>No More Swiping For Numbers</b>: Player Props, Recent Games, Vs Position and the Opening Drive matchup show every column at once."],
    ],
  },
  {
    id: "2026-12-03d", // takes in the day's three phone notes (2026-12-03, b, c), so it opens as one announcement
    big: {
      title: "MASSIVE Mobile Overhaul",
      text: "NHL, NBA and NFL are rebuilt for your phone. Every play shows whole on your screen: no more swiping sideways to find the line, the price or the numbers.",
      status: [["NHL", "Live Now", true], ["NBA", "Live Now", true], ["NFL", "Live Now", true]],
      phones: [["/brand/updates/2026-12-03-phone-nhl.jpg", "NHL Best Plays on a phone"], ["/brand/updates/2026-12-03-phone-nba.jpg", "NBA Points on a phone"]],
    },
    items: [
      ["🏒", "<b>NHL</b>: on Best Plays, Shots, Goals, Points and Saves, each play shows the player, the bet, the price and the edge together. The menus are under one Filters button, and you sort with the buttons over the list."],
      ["🏀", "<b>NBA</b>: All Props, Points, Threes, Rebounds and Assists show the player, the line, the prices and his numbers together. Matchup Keys and Slate Standouts fit your screen, and the League Stats Chart has buttons that jump to each group."],
      ["👆", "<b>Tap For Details</b>: tap a play for its full breakdown, or tap a number or tag to see its note. If tapping it already does something, press and hold instead."],
      ["💻", "<b>On A Computer</b>: nothing changes."],
    ],
  },
  {
    id: "2026-12-02",
    heading: "Wednesday Updates",
    items: [
      ["🏀", "<b>New NBA Tool: Dunk Digest</b>: the whole night on one page, game by game. Each game has the Matchup Summary, injuries and team numbers, both teams' edges, Player Types, the Standouts and Tough Spots, then the Narrative: revenge games and players going back to their hometown or college. Click any game in the list to jump to it. It's at the top of the NBA menu."],
      ["🌧️", "<b>NFL Game Weather</b>: each game's button now shows the kickoff temperature, wind, and rain or snow chance, colored green to red by how rough it looks. Click it for the hour by hour. Games show up about 6 days out, and indoor games say Dome or Roof. (Member request)"],
      ["✅", "<b>My Plays: Grade Or Delete Together</b>: check as many plays as you want, then mark them all Win, Loss, Push or Void, or delete them all at once. Delete All Shown clears whatever your filters are showing, so you can reset each day. (Member request)"],
      ["🔎", "<b>NBA Matchup Keys Fix</b>: clicking a team's defensive rebounding or steals now shows what the opponent gives up to each position next to that team's players. (Member request)"],
    ],
  },
  {
    id: "2026-11-24",
    heading: "Tuesday Updates",
    items: [
      ["🏈", "<b>New NFL Tool: Vs Position</b>: what each defense gives up a game to QBs, RBs, WRs and TEs: receiving yards, catches, targets, rushing yards and TDs, for the season, home, away or the last 3, 5 or 8. Pick a game to see each team's players beside what the other defense allows. Red = a bad defense. It's under the Opening Drive Tool in the NFL menu. (Member request)"],
      ["📈", "<b>Your Model Record</b>: Build Your Model now grades your own slider weights against real results, side by side with GMG's model on the same games, and keeps your scores after kickoff. It starts with this week's games. (Member request)"],
      ["💰", "<b>Plus / Minus Money Filter</b>: every YTD Model Performance popup has a new Odds menu: Plus Money, Minus Money, +200 Or Longer, and Model Favorite, Plus Money (the model has it as a favorite, the book pays plus). NHL Best Plays has it too. (Member request)"],
      ["🏒", "<b>Pick A Line</b>: the Skaters menu on NHL Shots, Goals and Points now filters to 1st, 2nd, 3rd or 4th Line, Top 6 or Bottom 6 Forwards, or a D pair, from tonight's projected lineup. (Member request)"],
      ["🎩", "<b>All / None Buttons</b>: King of the Hat Trick and Icebreaker can now clear every game in one click, then pick the ones you want. (Member request)"],
      ["🧭", "<b>NHL Vs Position Fix</b>: forwards are now listed where they really play this season, so wingers like Reinhart and Verhaeghe no longer show as centers. (Member request)"],
      ["🔗", "<b>Pikkit Links</b>: every \"line shop with Pikkit\" reminder now opens Pikkit (code GMG). (Member request)"],
    ],
  },
  {
    id: "2026-11-21",
    heading: "$100 CONTEST",
    until: "2026-11-22",
    items: [
      ["🏈", "<b>$100 CONTEST</b>: free for every member. Pick ONE player in every game, Sunday through Monday Night, to score a TD. Each pick is a $10 fake bet at FanDuel's price, the same price for everyone even if the line moves. Highest bankroll after Monday Night wins $100."],
      ["🔒", "<b>Picks Lock Sunday 1:00 PM ET</b>: change your picks as often as you like until then. It's at the top of the NFL menu."],
      ["🏆", "<b>Leaderboard</b>: see who has entered now. Everyone's picks show at the lock, and results come in the morning after each game."],
    ],
  },
  {
    id: "2026-11-18",
    heading: "Wednesday Updates",
    items: [
      ["🏒", "<b>NHL Vs Position Redesign</b>: each position now reads straight across on one line: what the defense allows, then the players at that position."],
      ["🎯", "<b>Points Vs Position</b>: a new Points button sits next to Shots and Goals. Goals and Points show each player's number per game with his season total beside it."],
      ["📊", "<b>League Snapshot</b>: on a computer, every team's numbers now sit across the top of the page. Phones keep the tall list. Use Today's Teams Only to narrow it to the day's games."],
    ],
  },
  {
    id: "2026-11-17",
    heading: "Tuesday Updates",
    items: [
      ["🏒", "<b>New NHL Page: Vs Position</b>: shots on goal (or goals) each defense allows a game to centers, left wings, right wings and defensemen, for the season, home, away or last 10. Pick a game to see both teams' players at each position next to what the other defense gives up. Red = a leaky defense. (Member request)"],
      ["🥅", "<b>No Goal Prices</b>: the NHL Goals page now shows the price for a player NOT to score under his Anytime price, and you can save it to My Plays. (Member request)"],
      ["✅", "<b>Slate Standouts Check Marks</b>: save a player's line from Slate Standouts and his box gets a check, so you can see who you're already on. (Member request)"],
      ["📊", "<b>Every Team By Quarter</b>: on the H2H tab, click any quarter row to see all 30 teams ranked for that quarter. (Member request)"],
      ["🏀", "<b>Rebounds Read Both Glasses</b>: Slate Standouts now flags defenses that own the defensive glass, and Matchup Keys' Rebounding box adds missed shots a game. More misses = more boards to grab."],
      ["👑", "<b>King of the Court Defense Board</b>: each row is now the offense, with the defense it faces tonight. Click a 40+ to 60+ cell to see who reached it against that defense."],
      ["🏈", "<b>Props Summary Prices</b>: lines now show the best price across your books, not just Novig's."],
    ],
  },
  {
    id: "2026-11-13",
    sport: "nba",
    heading: "Player Types Update",
    items: [
      ["🏀", "<b>12 Player Types, Up From 11</b>: the old B shooters are now two types. <b>B</b> takes a lot of his threes off the dribble, <b>C</b> mostly catches and shoots. Threes are a big part of betting, so each gets its own read now."],
      ["🔤", "<b>Letters Moved Today</b>: with C new, every type after it moved up one letter (old C is now D, and so on through L). Some old B shooters are now C. If a player has a different letter than he did this morning, that's why."],
      ["📅", "<b>Checked Every Morning</b>: the 12 types stay fixed. Each morning every player is re-checked against his own shots, and his letter only moves when his shooting does. It holds all day."],
      ["🤝", "<b>Assist Spots Reads Types</b>: Targets and Vs Type now go by teammates' Player Types instead of position, counting only made shots that were assisted. <b>Everyone Else</b> opens to the whole roster, so you can see who's filling in for injuries."],
    ],
  },
  {
    id: "2026-11-11",
    sport: "nhl",
    until: "2026-11-11",
    heading: "NHL Model Check-In",
    items: [
      ["📊", "<b>Where We Stand</b>: this season Shots is <b>+49.5u</b> (541-453), Points <b>+10.0u</b> (254-244) and Anytime Goals <b>-7.3u</b> (125-661). The last 7 days were rough: Shots -20u, Goals -49u."],
      ["🥅", "<b>Go Light On Goals This Week</b>: goal prices are long, so the swings are big. On 786 plays, normal luck is about 75 units either way, and this week fits inside that. Size goal plays smaller than Shots while the record grows."],
      ["🧪", "<b>Nothing Changed Today</b>: I tested several Goals and Shots tweaks against this season and two full past seasons. None made the model better, so every number is the same model as yesterday. I won't change it to chase one bad week."],
      ["✅", "<b>What's Working On Shots</b>: players with the most ice time (+47u), players who shoot a lot from the blue line (+45u), players moved up a line tonight (+36u) and defensemen (+34u)."],
      ["👀", "<b>What We're Watching This Week</b>: Shots plays on centers (-24u on 289 plays). If it keeps up, centers will need a bigger edge to count as a play. On Goals, plays on players moved up a line (-55u) and players the model rates above what they've actually scored (-80u). Past seasons say those are noise so far, so we're watching, not changing."],
      ["📒", "<b>Every Play Stays In The Record</b>, wins and losses: open YTD Model Performance on any NHL prop page to check it yourself."],
    ],
  },
  {
    // heading: an optional name in the date bar (the owner, 2026-11-09: "title it MONDAY UPDATES")
    id: "2026-11-09",
    heading: "Monday Updates",
    items: [
      ["🔑", "<b>Matchup Data is now part of Matchup Keys.</b> Its Matchup sheet is the new <b>Summary</b> tab, and the NBA button takes you straight to Matchup Keys. Nothing was lost."],
      ["🔍", "<b>Click any colored box on Matchup Keys</b> for the players behind it: the offense's players next to what that defense allows each position (PG to C), laid out the same way as the boxes you clicked. Works on Overview, Categories and Summary. (Member request)"],
      ["🏀", "<b>Last Game</b> on every NBA prop page: what he did in his last game and how far that was from his average, green for one of his best games, red for one of his worst. (Member request)"],
      ["✅", "<b>Alt lines get a check mark</b>: save an alt line and the prop page shows <b>✓ Alt</b> on that side, so you can see you're already on him. (Member request)"],
      ["✏️", "<b>Type in the price you got</b>: in My Plays, click the pencil next to any price and enter what your book actually gave you. Your record grades on your price. (Member request)"],
      ["🏈", "<b>Hit Rate on the NFL player card</b>: the Odds tab now shows how often he's gone over each line this season, like \"6 of 8\". (Member request)"],
      ["🎯", "<b>NBA player card Shot Chart</b>: tonight's defense now sits beside his shots, with a table of his makes vs what they allow in each zone and a Target / Tough tag where both sides agree. (Member request)"],
    ],
  },
  {
    id: "2026-11-06",
    items: [
      ["🏀", "<b>New Matchup Keys</b> (NBA): <a href=\"/nba/matchup-keys.html\">open it here</a>. One game's strengths and weaknesses, sorted so you can tell at a glance where each team has the edge and where they're alike."],
      ["🗂️", "<b>Three tabs</b>: <b>Overview</b> (each team's edges beside the Matchup Summary), <b>Categories</b> (click any category to open both matchups, with a read on who has it) and <b>Rotations &amp; History</b> (both rosters, head to head, how they win and lose, recent games)."],
      ["⚠️", "<b>Matchup Data is leaving tomorrow.</b> Everything on it is moving over to Matchup Keys, so nothing is lost. Start using Matchup Keys now."],
    ],
  },
  {
    id: "2026-11-05",
    items: [
      ["🏀", "<b>A Deeper Look at Assists</b>: a new NBA page, <b>Assist Spots</b>. Every assists line tonight, read from both sides, with a read on each player: Over, Under, Mixed or No Read."],
      ["💡", "<b>Where it came from</b>: an assist takes two things, a pass and a made shot. When a passer has a quiet night it’s one of three things: his teammates missed, someone else ran the offense, or he played less. I went through every possession this season to tell those apart, and this page is what came out of it."],
      ["🎯", "<b>Targets</b>: who he passes to against how tonight’s defense handles those positions. If 39% of Draymond’s assists go to Curry and Miami is one of the worst teams at guarding point guards, that’s worth knowing."],
      ["🧩", "<b>Types</b>: how he sets them up (kick-out 3s, drives, cuts and lobs, off-the-dribble 3s, short and mid) against what tonight’s defense gives up of each. Some passers have recipes, and defenses allow some of these two to four times as often as others."],
      ["🚑", "<b>Lineup</b>: a teammate who’s newly out tonight, and how much of the offense runs through him without that guy. Only new absences count: if a player has been out a while, the line already knows."],
      ["⚖️", "<b>The Read</b> weighs every factor, and each one gets its own column so nothing hides. When they agree it says Over or Under. When they pull both ways it says Mixed and shows you both arguments. These aren’t intended to be \"picks\", but additional layers of info."],
      ["🗺️", "<b>Click any row</b> for Who He Assists (every teammate he feeds, broken down by type), Assist Types, Game Log, The Read, Vs The Line and Lineup. Pace and three-point Volume are there as context but never make the call. Defense ranks read like a grade: 30th = allows the most, in red."],
      ["📈", "This will continue to show trends and schemes as more data comes in!"],
    ],
  },
  {
    id: "2026-11-04c",
    slides: [
      ["/brand/updates/2026-11-04-1-menus.jpg", "<b>New menus:</b> every page is a colored button, grouped by section. NBA has <b>All Props</b> and the four stats under Prop Research."],
      ["/brand/updates/2026-11-04-2-all-props.jpg", "<b>All Props:</b> every points, threes, assists and rebounds line on one list, sorted by the <b>O / U Reads</b>: how many of his research reads point Over or Under tonight."],
      ["/brand/updates/2026-11-04-3-panel.jpg", "Click any row for that stat's <b>research panel</b>: here a shooter's three-point map next to what tonight's defense gives up, and when he's on the floor."],
      ["/brand/updates/2026-11-04-4-filters.jpg", "<b>Filters</b> on every research page: a min and max for any number, his or the defense's. This one: 50%+ of his shots are threes, a top-10 defense to attack, a 210+ total."],
      ["/brand/updates/2026-11-04-5-saved-screens.jpg", "<b>Save This Screen</b> keeps your filters under a name: one click brings them back, on any device."],
    ],
    items: [
      ["🧭", "<b>New Menus</b>: every sport's pages are colored buttons now, grouped by section. NBA's Matchup Breakdown is now <b>Matchup Data</b>, Shot Charts moved under Prop Research, and Promo Tools labels each league in its own color."],
      ["🗂️", "<b>All Props</b> (NBA, under Prop Research): every points, threes, assists and rebounds line on one list. Click a row for that stat's full research panel."],
      ["🟢", "<b>O / U Reads</b> on every research list: how many of a player's research reads point Over or Under tonight (like 12/17). Sort by it to see where the data stacks up."],
      ["🎛️", "<b>Filters</b> on every research page: set a min or max on any number, his or the defense's. <b>Save This Screen</b> keeps the combo and follows you to every device."],
      ["💾", "<b>Save At The Price</b>: click any Over / Under price to see every book, then click a book's price to save the play to My Plays at that exact number."],
      ["🎨", "<b>Cleaner List</b>: names sit over the team logos so more fits on screen, and the Matchup Summary card on Matchup Keys no longer covers the page when you scroll."],
    ],
  },
  {
    id: "2026-11-04b",
    items: [
      ["📋", "<b>Matchup Summary</b> on NBA Matchup Keys: the 7 categories that matter most in a game (Scoring Efficiency, Pace, Three-Point Shooting, Paint Scoring, Turnovers, Rebounding, Free Throws), each team's offense and defense rank in each one, colored, with a team's logo beside any category where it has an edge. <b>Show All Summaries</b> puts every game's card on one page."],
    ],
  },
  {
    id: "2026-11-04",
    items: [
      ["🔑", "<b>NBA Matchup Keys</b> has its own page, under Matchup Breakdown in the NBA menu. Pick a game for what stands out, in three groups: <b>Edges</b> (a column for each team), <b>Clashes</b> and <b>Same Style</b>, strongest first. Every number now shows its rank of 30 beside it, both colored."],
    ],
  },
  {
    id: "2026-11-03d",
    items: [
      ["🏀", "<b>NBA Points Research, redesigned</b>: click any player's row for two research boxes with tabs. Form, Scoring, Matchup and Game Script on the left; Vs The Line, Rotation and Teammates on the right. Blue is him, purple is tonight's defense, green is the read, on every tab."],
      ["📊", "<b>Tonight's Game</b> on every Points row: the game's pace, his team's spread and the total. Over / Under prices now show a two-letter book (DK, FD, FN, HR, NV, PX...) so the row stays compact."],
      ["🚧", "<b>NBA Player Points is about 90% complete.</b> Threes, Rebounds and Assists still need their expanded stats, and those are coming ASAP."],
    ],
    // the NBA research note again, so everyone sees it (the owner, 2026-11-03: "repush ... the announcement about best plays")
    after: {
      title: "Why We Changed The NBA Side",
      text: "The NBA is a tough league to project. Rest days, late scratches and stars sitting at the last minute mean a projection is often built on a lineup that never takes the floor. One night we projected a team to win that went into the game with six players. I don't feel comfortable selling projections built on incomplete information, and I don't want anyone trusting a model because it hit a bet or two. So the NBA side is now about research: the data, the lines and the matchups, laid out so you can dig in and make your own call. The NHL tools stay as they are, since they've shown steady results. As always, if this isn't worth it to you, ask and I'll refund you.",
    },
  },
  {
    id: "2026-11-03c",
    items: [
      ["🏀", "<b>NBA Points Research</b>: click any player's row for his research dashboard. It shows his last games against tonight's line, recent form (more shots or hot shooting?), how he scores and who sets him up, his scoring with each teammate on and off the floor, matchup angles against tonight's defense (free throws, transition, bench units, pace, foul trouble), his points by spread, total, pace and schedule spot, and a minute-by-minute rotation chart."],
    ],
  },
  {
    id: "2026-11-03b",
    items: [
      ["🏀", "<b>NBA First Basket</b> moves under Prop Research too: the tip, who scores first, opening trips, the first field goal each defense allows by position, and each starter's numbers with the best price across your books. The model parts (Fair, Scores First %, the tip Prediction, Value and its record) are gone."],
    ],
  },
  {
    id: "2026-11-03",
    items: [
      ["🏀", "<b>The NBA side is now a research site.</b> Game Predictions, NBA Best Plays and the Points, Threes, Rebounds and Assists projections are gone. In their place, Points, Threes, Rebounds and Assists (under Prop Research in the NBA menu) show every line tonight with the numbers behind it: the best Over and Under across your books, hit rates against tonight's line, his averages and minutes, what tonight's defense allows his position, and how he's done in the games a teammate on tonight's injury report missed."],
      ["🔑", "<b>Matchup Keys</b> on the League Stats Chart no longer show model points, just the keys and the numbers behind them."],
    ],
    // Shown once, right after this update's popup is closed (openAfterNote).
    after: {
      title: "Why We Changed The NBA Side",
      text: "The NBA is a tough league to project. Rest days, late scratches and stars sitting at the last minute mean a projection is often built on a lineup that never takes the floor. One night we projected a team to win that went into the game with six players. I don't feel comfortable selling projections built on incomplete information, and I don't want anyone trusting a model because it hit a bet or two. So the NBA side is now about research: the data, the lines and the matchups, laid out so you can dig in and make your own call. The NHL tools stay as they are, since they've shown steady results. As always, if this isn't worth it to you, ask and I'll refund you.",
    },
  },
  {
    id: "2026-10-30b",
    items: [
      ["🚧", "<b>NBA Game Predictions</b> (Work In Progress, under Under Construction in the NBA menu): the League Stats Chart's numbers turned into a GMG score for every game, with our own spread, total and fair moneyline next to the books', a Point Breakdown showing where the points come from, and the injury report beside it. It's unproven until its own record says otherwise, so treat it as a talking point."],
      ["🔑", "<b>Matchup Keys</b> now open with that game's Point Breakdown, and every key card shows how many points it's worth, biggest first."],
      ["🏀", "<b>NBA Zone Matchup Targets</b> only calls real outliers now: thin samples show as Small Sample, and a read needs his whole shot diet to back it up (one hot spot isn't enough)."],
      ["⚡", "<b>NBA plays grade sooner</b>: the site checks for new box scores and grades last night's plays as soon as they land, instead of waiting for the next scheduled update."],
      ["🏀", "<b>NBA menu</b>: the Under Construction tools are now rows of colored buttons, and the prop tools read Points, Threes, Assists, then Rebounds."],
      ["🏀", "<b>NBA First Basket</b> is cleaner: the tags next to player names are gone, and the stats sit right beside the names in the same spot on every game."],
      ["💬", "<b>Refund?</b> button next to the light / dark button: if you're ever unhappy with the site, click it, type your email, and I'll refund your most recent payment. No hard feelings."],
    ],
  },
  {
    id: "2026-10-30",
    items: [
      ["🏀", "<b>NBA League Stats Chart</b> (top of the NBA menu): all 30 teams in one chart, Offense, Defense and Game & Betting (pace, net rating, ATS, O/U), every number shaded on the rank colors so you can see who ranks where at a glance. Click any column to sort, switch Season / Last 10 / 5 / 3, Show Rank, or Today's Teams Only; click a game up top to pull its two teams to the top."],
      ["🔑", "<b>Matchup Keys</b> (on the League Stats Chart): pick a game and click Matchup Keys for what stands out tonight, one card per subject: edges, style clashes like Inside Vs Outside, the two teams' combined over / under record, shots that aren't falling, and weak spots the other team rarely tests. Each card shows the chart's own numbers; More Keys has the rest."],
    ],
  },
  {
    id: "2026-10-29",
    items: [
      ["🏈", "<b>Opening Drive Tool</b> (NFL menu, under TD Data): how every team’s first drive has ended this year (Off TD, FG Att, Punt, Any Other), what each defense allows on the other team’s first drive, 3 & Outs, and a rough fair price for every outcome plus Both Teams Punt. Built for the Discord’s First Drive - Punt parlays on primetime games. For entertainment: samples are small."],
    ],
  },
  {
    id: "2026-10-28b",
    items: [
      ["🏀", "<b>NBA Rebounds and Assists</b> are live: the same game sim, Player View, Matchup View, ladder and record as Points and Threes. New tags: Glass Fit / Tough Glass (how tonight’s defense rebounds against his position), Misses Coming, Ball Movement Fit / Tough Passing D, and Hot / Cold Run. Every tag is in each page’s Tag menu."],
      ["⭐", "<b>NBA Best Plays</b> now pulls from all four markets (Points, Threes, Rebounds, Assists), and each market tag has its own color so you can tell them apart at a glance."],
      ["🎯", "<b>NBA sim now starts from the line</b>: projections start at the books’ main line and move part of the way toward the sim. (This will lessen as more data comes in, but trying to limit damage in the meantime because I know you little gremlins love that Best Plays page.)"],
      ["⏳", "<b>Waiting On Market</b>: when a star is ruled out, his teammates’ lines that haven’t moved yet are grayed out and held (not plays) until the books catch up, up to 40 minutes."],
      ["📚", "<b>No more one-book lines</b>: a play needs at least two books listing that line, so one stale price (for example bet365 alone) can’t make Best Plays."],
      ["🏀", "<b>NBA Matchup Breakdown</b> has a new look: two clean columns, The Line, Injuries, Biggest Edges, Head To Head and Rotations on the left; How They Win / How They Lose and The Matchup on the right, with every team-vs-team table reading the same way (labels on the left, teams side by side)."],
      ["🏀", "<b>NBA Zone Matchups</b>: the defense grid is grouped (Inside The Arc, Three-Point Zones, Shot Type) with each group shaded, and the Why table is slimmer."],
    ],
  },
  {
    id: "2026-10-28",
    items: [
      ["🏀", "<b>NBA Matchup Breakdown</b> replaces Game Previews and Team Identity: one page per game with the line and injuries up top, each team’s Biggest Edges, Head To Head, How They Win / How They Lose, then The Matchup (both offenses against both defenses, side by side). Every number is a rank of 30, shaded green to red, so a mismatch reads the same everywhere. Recent Games now shows each game’s spread and total, colored by cover and over / under."],
    ],
  },
  {
    id: "2026-10-27",
    items: [
      ["🏀", "<b>NBA Zone Matchup Targets</b> is a new page under Shot Charts: every player with a points or threes line tonight, where and how he shoots (zones, self-created, catch and shoot, drives) against what tonight’s defense gives up to players like him from those spots. It opens on the night’s Best and Worst Spots; Matchup View shows every player in a game and each defense’s soft and tough spots. Click a player for both shot charts. The numbers are raw: check the sample."],
      ["🏀", "<b>NBA Shot Charts</b>: the day’s games sit on top; click a team for its roster with the defense it plays filled in. Defense charts now read Less Makes / More Makes."],
    ],
  },
  {
    id: "2026-10-23",
    items: [
      ["🏀", "<b>NBA Threes</b> is a new page under Points for threes made. We tested 15 ideas on all of last season first: how many threes a player <i>tries</i> can be predicted, how many he <i>makes</i> mostly can’t, so the projection is his attempts (Proj Att) times his make rate. Click a player for the ladder (1+, 2+, 3+ threes) with our fair price next to every book’s."],
      ["🏀", "<b>NBA Points and Threes</b> now read like the NHL pages: the Play, Proj, GMG Fair, the best Odds across your books, Good To and Edge (green is a play, red means the price isn’t good enough). Every column sorts (Edge first), a tag filter shows only the players with that tag, the headers stay on screen as you scroll, and a game strip at the top picks one game."],
      ["📈", "<b>Hit Rate</b> on Points and Threes: last 5, last 10, season, home and away, each colored by its percentage. It counts his own points or makes over the line, whichever side the play is."],
      ["🏷️", "<b>NBA tags</b>: 3s Allowed, Tough 3s D, Help D, Underdog, Cold Run and Hot Run on Threes; Min ↑ / Min ↓ from the injury report (a teammate at his spot is out, or one is back); every tag has one look."],
      ["🧪", "<b>NBA projections are in testing until mid-November.</b> Points, Threes and First Basket each show a Beta banner with the record so far and the YTD Model Performance button. Please wager with caution until we have more data."],
      ["🏀", "<b>NBA is this season only</b>: no 2025-26 numbers anywhere on the site. The First Basket record started fresh tonight, and every starter’s numbers are colored from his first start."],
      ["🏀", "<b>NBA Points</b> drop down shows his shot chart next to where tonight’s defense gives up shots, with every book’s main line (the rest behind Show Other Lines)."],
      ["💰", "<b>My Books</b> now applies to the NHL prices too: Shots, Goals, Points, Saves and Best Plays show the best price among your own books, and the edge on it."],
      ["🏈", "<b>SmartStake prices lead</b> everywhere on the NFL side. One odds source that showed wrong prices on the TD Summary is gone. NFL Best Plays has a Rating menu (All / Strong / Lean / Check), and every YTD popup has one Time Frame dropdown."],
      ["🏒", "<b>NHL lineups</b> now land on the right game every time (two late games had none last night)."],
    ],
  },
  {
    id: "2026-10-22",
    items: [
      ["🏈", "<b>NFL Best Plays</b> now keeps a graded record: every play on the page is saved at the best price before kickoff and graded when the game ends. Open it with the new <b>YTD Model Performance</b> button beside the title. It starts this week, so the record is small for now."],
      ["📊", "<b>YTD Model Performance</b> looks the same on every page now (NHL Shots, Goals, Points, Saves and Best Plays, NBA First Basket, NFL Best Plays): pick Yesterday, the last 3 / 7 / 15 / 30 days or the Season, slide each market’s minimum edge, and the Overs / Unders tiles and the plays list follow along."],
      ["🏒", "<b>NHL Points</b> plays are tighter: only the 0.5 line, an edge of 6+ points, and never against tonight’s line change."],
      ["🏒", "<b>NHL props</b>: a player coming back from an injury no longer gets projected off the short game he got hurt in, and the record’s closing line value now reads Novig’s own prices."],
      ["🏒", "<b>Icebreaker</b> shows each player’s first 10 minutes (goals, shots and ice time early in games), and every player column sorts."],
      ["🏀", "<b>King of the Court</b>: step back to any past night to see its pregame board against what happened, a defense board beside the player board, this season only, and ties now show every co-leader."],
      ["🔧", "The NHL pages showed no plays for about 45 minutes this afternoon. That’s fixed, sorry about that."],
    ],
  },
  {
    id: "2026-10-21b",
    items: [
      ["🏀", "<b>NBA Shot Charts</b> is a new page under Team Identity: pick a player and a defense to see his shot chart next to where that defense gives up shots and makes, zone by zone, with Target / Tough calls when both sides agree."],
      ["🏀", "<b>NBA player cards</b>: click any NBA player’s name for this season’s game log, every market’s odds with boxes to save a play, and a Shot Chart tab (Zones or Heat Map, with filters)."],
      ["🏀", "<b>NBA First Basket</b> got a big upgrade: a tip Prediction, each team’s chance to score first, a new Fair price, Value tags with a graded record, a YTD Performance pill, and the best price across every book, which you can save straight to My Plays."],
      ["🏀", "<b>NBA positions</b> are now PG / SG / SF / PF / C everywhere, from each team’s depth chart."],
      ["✅", "<b>My Plays</b>: the Parlay Wheel works for every sport (with a No SGP / Yes SGP choice), columns sort, and there’s a Type filter."],
      ["🏒", "<b>NHL player cards</b> now have save boxes beside each price, and NFL Best Plays names open the player card."],
    ],
  },
  {
    id: "2026-10-21",
    items: [
      ["🏒", "<b>NHL Line Matchups</b> is a new page under NHL: tonight’s forward lines and defense pairs for each game, how each group has played together at 5-on-5 (shot share, goals, last 3 games), who’s hot or cold, the lines each home coach likes to send out against the other team’s lines, and past meetings."],
      ["🏒", "<b>NHL Line Stacks</b> has been retired. Line Matchups replaces it."],
    ],
  },
  {
    id: "2026-10-20b",
    items: [
      ["🏈", "<b>NFL Best Plays</b> is a new page under NFL → Player props: the week’s best player prop, Anytime TD and First TD plays in one list, with GMG’s fair price, the best price across your books, and Strong / Lean / Check ratings. It’s still a small sample this early, so read the note at the top and check injury news before you bet."],
      ["🏈", "<b>NFL Player Props</b> now has Receiving, Rushing and Passing as their own rows in the NFL menu, like NBA and NHL."],
      ["🏀", "<b>NBA Points</b> is a new page with every points line, the best price, projections, hit rates, how a player does with or without a teammate, and a shot-zone chart in each player’s view."],
      ["🏀", "<b>NBA First Basket</b> is a new page with the tip, who scores first, expected and then confirmed starters, and Targets with Novig prices."],
      ["🏀", "<b>NBA Team Identity</b> is a new page showing how each team plays, on both sides of every matchup."],
      ["🏀", "<b>NBA Game Previews</b> can switch between the 2025-26 and 2026-27 seasons."],
      ["🏒", "<b>NHL Saves</b> now shows every US book’s price, and <b>NHL Best Plays</b> adds Saves plays, shows each play’s Strong / Lean / Check, and sorts by Rating."],
    ],
    // Shown once, right after this update's popup is closed (openAfterNote).
    after: {
      title: "Before you go…",
      text: "Thank you for your support and patience. I am adding a ton of new stuff and there will be bugs. If you ever feel like this wasn’t worth your money as I am in the process of building, I am happy to issue a refund. GMG to the moon - or whatever.",
    },
  },
  {
    id: "2026-10-20",
    items: [
      ["✅", "<b>My Plays</b> is a new tab next to Promo Tools with every play you saved, NFL and NHL together. Plays grade themselves, and you can filter by sport and week or day to see your record and units."],
      ["🏒", "<b>Save NHL plays</b> with the new box beside each price on Shots, Goals, Points, Saves, Best Plays and Line Stacks. For a Line Stack, type in the price your book gave you."],
      ["📷", "<b>Photo Export</b> now shows wins in green and losses in red, with the units for each play and your record at the top. Totals now say which game they’re from."],
    ],
  },
  {
    id: "2026-10-19",
    items: [
      ["🏒", "<b>NHL Points</b> is a new page for 1+ point plays, under Player Props and in Best Plays, with its own graded record."],
      ["🏒", "<b>NHL Saves</b> is a new page for goalie saves over / under, with a graded record like Shots, Goals and Points."],
      ["🏒", "<b>NHL Line Stacks</b> is live: 2-4 linemates’ point legs together, now including power-play trios, and only stacks a book prices every leg of."],
      ["🏒", "<b>NHL Best Plays</b> now shows the best price across every US book, with a book logo, a “Good to” column, and edge and lineup filters."],
      ["🏒", "<b>NHL Shots plays</b> have a higher bar (6+ point edge, player not moved down a line), and plays made before lineups are posted are tagged “no lineup yet”."],
      ["🔎", "<b>Player search</b> on every NHL prop page: start typing a name in the Player header to filter the list. Every prop page also gets the same Edge filter and opens every book’s price on a row."],
      ["🏒", "<b>NHL rink zones</b> now list the team’s shooters from that spot, with the player you clicked outlined, so you can see how he stacks up against his teammates."],
      ["📊", "<b>NHL player stats</b> on the rinks and cards are his real counts (like 12 of 17), never mixed with averages. Model numbers are labeled as the model’s."],
      ["📈", "<b>Best Plays records</b> can be filtered by the last 3 / 7 / 15 / 30 days and by minimum edge."],
      ["🥅", "<b>NHL Game Previews</b> show each team’s expected goalie, and a regular back from injury is no longer left off the prop pages."],
      ["🏈", "<b>King of the Endzone</b> Upside now counts what a player should do tonight, so a fullback with one long catch no longer ranks like a starter."],
      ["🏈", "<b>TD Summary card</b> is narrower and cleaner, with Key Players in the side column and a new “1st TD by” position row."],
      ["🧭", "<b>A simpler top bar</b>: NFL, NBA, NHL and Promo Tools are each one dropdown, and Settings, What’s new, feature requests and Support live in your account menu."],
    ],
  },
  {
    id: "2026-10-15",
    items: [
      ["🏒", "<b>NHL Icebreaker</b> is live under NHL Promo Tools and helps you find the quickest goal of the 7 PM slate, with a Historical Data popup."],
      ["🏒", "<b>NHL Best Plays</b> is a new page that puts every Shots and Goals edge in one list, with a GMG Fair price next to each play’s odds."],
      ["🏒", "<b>NHL Shots &amp; Goals</b> pages are cleaner, with trimmed tables, a new Rating column and a toggle to show advanced stats."],
      ["🏒", "<b>The NHL top bar</b> has been rebuilt with Games, a Player Props menu (Shots, Goals, Best Plays) and Promo Tools, so everything is one click away."],
      ["⚙️", "<b>A Settings gear</b> on every page lets you pick your odds format, choose a color set and save “My Books” so the prices you see match where you bet."],
      ["🎨", "<b>A new site-wide font</b> makes every page in NFL, NBA and NHL easier to read."],
      ["🏈", "<b>NFL injury matching</b> is more reliable, so injured players get flagged even when the injury report spells a name differently."],
      ["⚡", "<b>Updates go live faster</b> behind the scenes, so fixes and new features reach the site sooner."],
    ],
  },
];
// The newest update id the member has seen (synced: once per member, not
// once per device or per sport address).
const GMG_UPDATES_SEEN_KEY = "nfl-tool.updates-seen.v1";

(function () {
  const KEYS = [
    "nfl-tool.possible-plays.v1",
    "nfl-tool.picks.v1",
    "nfl-tool.game-notes.v1",
    "nfl-tool.td-notes.v1",
    "nfl-tool.manual-outs.v1",
    "nfl-tool.props-summary-picks.v1",
    "nfl-tool.summary-picks.v1",
    "nfl-tool.model-presets.v1",
    "nfl-tool.my-books.v1",
    GMG_SETTINGS_KEY,
    GMG_UPDATES_SEEN_KEY,
    GMG_NHL_PLAYS_KEY,
    GMG_NBA_PLAYS_KEY,
    "nfl-tool.nba-screens.v1", // NBA Prop Research saved filter screens (nba/filters.js)
  ];
  const SYNC_META_KEY = "nfl-tool.sync-meta.v1"; // { key: last local save (ms) }
  const PUSH_DELAY_MS = 600;

  let enabled = false;
  let applyingRemote = false;
  let pushTimer = null;
  let pulling = null; // the pull in flight; a save meanwhile asks for one more after it
  let pullAgain = false;

  const readMeta = () => {
    try {
      return JSON.parse(localStorage.getItem(SYNC_META_KEY) || "{}");
    } catch (e) {
      return {};
    }
  };
  const writeMeta = (meta) => {
    try {
      localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
    } catch (e) {
      // storage full/blocked -- sync just can't track this device
    }
  };

  // { key: the profile's `updated` this device's copy was last built on } (2026-11-19).
  // A device that saved on top of an older copy than the profile now holds must merge,
  // never overwrite: My Plays grades (and saves) yesterday's plays on load, before the
  // profile has answered, and that stale list wiped a member's plays saved that morning
  // on another device.
  const SYNC_BASE_KEY = "nfl-tool.sync-base.v1";
  const readBases = () => {
    try {
      return JSON.parse(localStorage.getItem(SYNC_BASE_KEY) || "{}");
    } catch (e) {
      return {};
    }
  };
  const setBase = (key, updated) => {
    try {
      const bases = readBases();
      bases[key] = updated;
      localStorage.setItem(SYNC_BASE_KEY, JSON.stringify(bases));
    } catch (e) {
      // storage full/blocked: the next pull merges instead, which keeps everything
    }
  };

  async function putKey(key, raw, updated) {
    const res = await fetch("/api/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ k: key, v: raw, updated }),
    });
    if (!res.ok) throw new Error(`sync ${res.status}`);
    setBase(key, updated);
  }

  // Lists of records merge by id, plain objects by key; `remote` wins a tie.
  function mergeValues(local, remote) {
    if (Array.isArray(local) && Array.isArray(remote)) {
      const byId = new Map();
      const noId = [];
      for (const item of [...local, ...remote]) {
        if (item && typeof item === "object" && item.id !== undefined) byId.set(item.id, item);
        else noId.push(item);
      }
      return [...byId.values(), ...noId.filter((x, i) => noId.findIndex((y) => JSON.stringify(y) === JSON.stringify(x)) === i)];
    }
    if (local && remote && typeof local === "object" && typeof remote === "object" && !Array.isArray(local) && !Array.isArray(remote)) {
      return { ...local, ...remote };
    }
    return remote;
  }

  function refreshPage() {
    if (typeof DATA === "undefined" || !DATA) return; // data.json not loaded yet; its own render picks the values up
    if (typeof window.regradeAllPossiblePlays === "function") window.regradeAllPossiblePlays(DATA);
    if (typeof window.render === "function") window.render();
    else if (typeof window.renderPossiblePlays === "function") window.renderPossiblePlays();
  }

  // One pull at a time, its sends finished before the next starts (a second pull reading
  // the profile before the first one's save lands would see a conflict that isn't one).
  function syncNow() {
    if (pulling) {
      pullAgain = true;
      return pulling;
    }
    pulling = pull().finally(() => {
      pulling = null;
      if (pullAgain) {
        pullAgain = false;
        syncNow();
      }
    });
    return pulling;
  }

  async function pull() {
    let data;
    try {
      const res = await fetch("/api/state", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) return false;
      data = await res.json();
    } catch (e) {
      return false;
    }
    enabled = true;
    showAccount(data.user);
    // Owner-only controls (Update Odds) -- hidden for members by style.css.
    if (data.user && data.user.owner) document.documentElement.classList.add("is-owner");
    const server = data.state || {};
    const meta = readMeta();
    const settingsBefore = localStorage.getItem(GMG_SETTINGS_KEY);
    let changed = false;
    applyingRemote = true;
    const bases = readBases();
    const sends = [];
    try {
      for (const key of KEYS) {
        const localRaw = localStorage.getItem(key);
        const localTime = meta[key] || 0;
        const remote = server[key];
        const base = bases[key];
        // Both sides changed since this device last matched the profile: this device saved
        // on top of an older copy (newer stamp, but the profile moved on since; an unknown
        // base counts as moved on), or it has an unsent save the profile has passed. Merge,
        // keep both (lists by id, this device winning a tie); a play deleted on the other
        // side may come back, which beats losing one.
        const conflict = remote && localRaw !== null && meta[key] && remote.v !== localRaw && localTime !== remote.updated
          && (localTime > remote.updated ? base !== remote.updated : base !== undefined && localTime > base);
        if (conflict) {
          let merged;
          try {
            merged = JSON.stringify(mergeValues(JSON.parse(remote.v), JSON.parse(localRaw)));
          } catch (e) {
            merged = localRaw;
          }
          const now = Math.max(Date.now(), remote.updated + 1, localTime + 1);
          if (merged !== localRaw) {
            localStorage.setItem(key, merged);
            changed = true;
          }
          meta[key] = now;
          sends.push(putKey(key, merged, now).catch(() => {}));
        } else if (remote && remote.updated > localTime) {
          if (localRaw !== null && !meta[key]) {
            // Pre-profile local data meets the profile: merge, keep both.
            let merged;
            try {
              merged = JSON.stringify(mergeValues(JSON.parse(localRaw), JSON.parse(remote.v)));
            } catch (e) {
              merged = remote.v;
            }
            const now = Date.now();
            if (merged !== localRaw) {
              localStorage.setItem(key, merged);
              changed = true;
            }
            meta[key] = now;
            if (merged !== remote.v) sends.push(putKey(key, merged, now).catch(() => {}));
            else setBase(key, remote.updated);
          } else if (remote.v !== localRaw) {
            localStorage.setItem(key, remote.v);
            meta[key] = remote.updated;
            setBase(key, remote.updated);
            changed = true;
          } else {
            meta[key] = remote.updated;
            setBase(key, remote.updated);
          }
        } else if (remote && localTime === remote.updated) {
          if (base !== remote.updated) setBase(key, remote.updated); // in step with the profile
        } else if (localRaw !== null && (!remote || localTime > remote.updated)) {
          // This device has something newer (or the profile has nothing yet).
          const t = localTime || Date.now();
          meta[key] = t;
          sends.push(putKey(key, localRaw, t).catch(() => {}));
        }
      }
    } finally {
      applyingRemote = false;
    }
    writeMeta(meta);
    await Promise.all(sends);
    // Settings from another device: odds and colors are drawn with the page.
    if (localStorage.getItem(GMG_SETTINGS_KEY) !== settingsBefore) {
      gmgSettingsCache = null;
      location.reload();
      return true;
    }
    if (changed) refreshPage();
    return true;
  }

  // The account button at the right of the topbar (the owner, 2026-10-17: the
  // header was too wide on a small laptop). Everything personal lives in its
  // menu: feature requests, What's new, Settings, Support, membership, Log out.
  function showAccount(user) {
    if (!user || document.getElementById("acct-chip")) return;
    const bar = document.querySelector(".topbar-actions");
    if (!bar) return;
    const name = user.name || "Signed in";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "acct-chip";
    btn.className = "acct-chip";
    btn.title = user.email ? "Your plays, picks and notes are saved to this email membership" : user.buildr ? "Your plays, picks and notes are saved to this Buildr membership" : "Your plays, picks and notes are saved to this Discord account";
    btn.innerHTML = '<span class="acct-avatar" aria-hidden="true"></span><span class="acct-name"></span>';
    btn.querySelector(".acct-name").textContent = name;
    btn.querySelector(".acct-avatar").textContent = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
    bar.append(btn);
    const onSupport = /support\.html$/.test(location.pathname);
    navMenu(btn, "acct", `<div class="acct-head">${escHtml(name)}</div>
      <button type="button" class="promo-item" data-act="request"><span class="promo-name">${user.owner ? "Feature requests" : "Request a feature"}</span></button>
      <button type="button" class="promo-item" data-act="updates"><span class="promo-name">What's new</span>${updatesDue() ? '<span class="acct-dot" aria-label="New"></span>' : ""}</button>
      <button type="button" class="promo-item" data-act="settings"><span class="promo-name">Settings</span></button>
      <a class="promo-item${onSupport ? " promo-current" : ""}" href="${siteHref("nfl", "support.html")}"><span class="promo-name">Support</span></a>
      ${user.owner ? `<a class="promo-item${/activity\.html$/.test(location.pathname) ? " promo-current" : ""}" href="${siteHref("nfl", "activity.html")}"><span class="promo-name">Member Activity</span></a>` : ""}
      ${user.email ? '<a class="promo-item" href="/account"><span class="promo-name">Manage membership</span></a><a class="promo-item" href="/set-password"><span class="promo-name">Password</span></a>' : ""}
      ${user.buildr ? '<a class="promo-item" href="https://gmgsports.buildr.bet/" target="_blank" rel="noopener"><span class="promo-name">Manage Membership</span></a>' : ""}
      <a class="promo-item" href="/auth/logout"><span class="promo-name">Log out</span></a>`, { right: true });
    const menu = document.querySelector(".acct-menu");
    menu.addEventListener("click", (e) => {
      const item = e.target.closest("[data-act]");
      if (!item) return;
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      const act = item.dataset.act;
      if (act === "request") (user.owner ? openRequestList : openRequestForm)();
      else if (act === "updates") openUpdates();
      else openGmgSettings();
    });
  }

  // The Settings gear: local testing only (it has no account button). On the
  // live site Settings is an item in the account menu.
  function addSettingsButton() {
    const bar = document.querySelector(".topbar-actions");
    if (!bar || document.getElementById("settings-btn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "settings-btn";
    btn.className = "settings-btn";
    btn.title = "Settings: odds format, colors, My Books";
    btn.setAttribute("aria-label", "Settings");
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94a7.07 7.07 0 0 0 .06-.94 7.07 7.07 0 0 0-.06-.94l2.03-1.58a.48.48 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7 7 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54a7.3 7.3 0 0 0-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.73 8.87a.47.47 0 0 0 .12.61l2.03 1.58a7.4 7.4 0 0 0 0 1.88l-2.03 1.58a.48.48 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.04.7 1.62.94l.36 2.54c.05.24.25.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54a7.3 7.3 0 0 0 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.47.47 0 0 0-.12-.61zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/></svg>';
    btn.addEventListener("click", () => openGmgSettings());
    const chip = document.getElementById("acct-chip");
    chip ? chip.before(btn) : bar.prepend(btn);
  }

  // "Request a feature" (account menu). Members get a box to
  // send an idea (POST /api/requests, saved in D1); the owner's item opens
  // the list of everyone's ideas instead, to mark added or delete.
  const escHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function requestModal() {
    let overlay = document.getElementById("feature-request-modal");
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.id = "feature-request-modal";
    overlay.className = "modal-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `<div class="modal-box"><button type="button" class="modal-close" aria-label="Close">&times;</button><div class="fr-content"></div></div>`;
    const close = () => (overlay.hidden = true);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay || e.target.closest(".modal-close")) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !overlay.hidden) close();
    });
    document.body.appendChild(overlay);
    return overlay;
  }

  function openRequestForm() {
    const overlay = requestModal();
    const box = overlay.querySelector(".fr-content");
    box.innerHTML = `<h3 class="fr-title">Have an idea for a tool, data point, or feature? I will do my best to get it added!</h3>
      <textarea class="fr-text" maxlength="1000" rows="6" placeholder="Type your idea here..."></textarea>
      <div class="fr-actions"><span class="fr-msg"></span><button type="button" class="fr-send">Send idea</button></div>`;
    const text = box.querySelector(".fr-text");
    const msg = box.querySelector(".fr-msg");
    const send = box.querySelector(".fr-send");
    send.addEventListener("click", async () => {
      const idea = text.value.trim();
      if (!idea) return text.focus();
      send.disabled = true;
      msg.textContent = "Sending...";
      try {
        const res = await fetch("/api/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ text: idea }),
        });
        if (res.status === 429) throw new Error("That's a lot of ideas for one day -- try again tomorrow!");
        if (!res.ok) throw new Error("Couldn't send that -- try again in a minute.");
        box.innerHTML = `<h3 class="fr-title">Thanks -- got it!</h3><p class="fr-thanks">Your idea was sent. Keep them coming.</p>
          <div class="fr-actions"><span></span><button type="button" class="fr-send fr-another">Send another</button></div>`;
        box.querySelector(".fr-another").addEventListener("click", openRequestForm);
      } catch (e) {
        msg.textContent = e.message;
        send.disabled = false;
      }
    });
    overlay.hidden = false;
    text.focus();
  }

  // "Refund?" (beside the theme button, the owner's words, 2026-10-30): an
  // email + comments sent to the same list as ideas, tagged as a refund
  // request in the owner's list (the middleware marks it, REFUND_MARK).
  const REFUND_MARK = "[refund]\n";
  function openRefundForm() {
    const overlay = requestModal();
    const box = overlay.querySelector(".fr-content");
    box.innerHTML = `<h3 class="fr-title">Refund Request</h3>
      <p class="fr-refund-note">I never want anyone to feel as if this was a waste of money. If you are unhappy with the product and would like a refund for your most recent payment, type your email below</p>
      <label class="fr-label" for="fr-refund-email">Email</label>
      <input type="email" id="fr-refund-email" class="fr-email" maxlength="200" placeholder="you@example.com" autocomplete="email">
      <label class="fr-label" for="fr-refund-text">Additional Comments</label>
      <textarea id="fr-refund-text" class="fr-text" maxlength="1000" rows="4"></textarea>
      <div class="fr-actions"><span class="fr-msg"></span><button type="button" class="fr-send">Send Request</button></div>`;
    const email = box.querySelector(".fr-email");
    const text = box.querySelector(".fr-text");
    const msg = box.querySelector(".fr-msg");
    const send = box.querySelector(".fr-send");
    send.addEventListener("click", async () => {
      const addr = email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) {
        msg.textContent = "Please type a valid email.";
        return email.focus();
      }
      send.disabled = true;
      msg.textContent = "Sending...";
      try {
        const res = await fetch("/api/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ kind: "refund", email: addr, text: text.value.trim() }),
        });
        if (res.status === 429) throw new Error("Too many requests today -- email gmgobetting@gmail.com instead.");
        if (!res.ok) throw new Error("Couldn't send that -- try again in a minute, or email gmgobetting@gmail.com.");
        box.innerHTML = `<h3 class="fr-title">Got It</h3><p class="fr-thanks">Your refund request was sent. I'll take care of it as soon as I can.</p>`;
      } catch (e) {
        msg.textContent = e.message;
        send.disabled = false;
      }
    });
    overlay.hidden = false;
    email.focus();
  }

  async function openRequestList() {
    const overlay = requestModal();
    const box = overlay.querySelector(".fr-content");
    box.innerHTML = `<h3 class="fr-title">Feature requests</h3><p class="fr-thanks">Loading...</p>`;
    overlay.hidden = false;
    let list = [];
    try {
      const res = await fetch("/api/requests", { credentials: "same-origin", cache: "no-store" });
      list = (await res.json()).requests || [];
    } catch (e) {
      box.innerHTML = `<h3 class="fr-title">Feature requests</h3><p class="fr-thanks">Couldn't load them -- try again.</p>`;
      return;
    }
    const fmt = (t) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const fresh = list.filter((r) => r.status === "new").length;
    const refund = (r) => String(r.text || "").startsWith(REFUND_MARK);
    box.innerHTML = `<h3 class="fr-title">Feature requests <span class="fr-count">${fresh} new &middot; ${list.length} total</span></h3>
      <button type="button" class="fr-own">+ Add my own idea</button>
      <div class="fr-list">${list.length ? list.map((r) => `<div class="fr-item${r.status === "added" ? " fr-added" : ""}" data-id="${r.id}">
        <div class="fr-meta">${refund(r) ? `<span class="fr-tag fr-tag-refund">Refund Request</span> &middot; ` : ""}<b>${escHtml(r.name || "Member")}</b> &middot; ${fmt(r.created)}${r.status === "added" ? ` &middot; <span class="fr-tag">${refund(r) ? "Done" : "Added"}</span>` : ""}</div>
        <div class="fr-body">${escHtml(refund(r) ? r.text.slice(REFUND_MARK.length) : r.text)}</div>
        <div class="fr-item-actions"><button type="button" data-status="${r.status === "added" ? "new" : "added"}">${r.status === "added" ? "Undo added" : "Mark added"}</button><button type="button" data-status="deleted">Delete</button></div>
      </div>`).join("") : `<p class="fr-thanks">No requests yet.</p>`}</div>`;
    box.querySelector(".fr-own").addEventListener("click", openRequestForm);
    box.querySelectorAll(".fr-item-actions button").forEach((b) =>
      b.addEventListener("click", async () => {
        const id = Number(b.closest(".fr-item").dataset.id);
        if (b.dataset.status === "deleted" && !confirm("Delete this request?")) return;
        b.disabled = true;
        await fetch("/api/requests", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ id, status: b.dataset.status }),
        }).catch(() => {});
        openRequestList();
      })
    );
  }

  // ---- What's new popup (GMG_UPDATES above) ----
  function updatesSeen() {
    try {
      return JSON.parse(localStorage.getItem(GMG_UPDATES_SEEN_KEY)) || "";
    } catch (e) {
      return "";
    }
  }
  // This page's updates: every sport's, plus the ones for this page's sport.
  function pageUpdates() {
    const host = /^(nba|nhl)\.gmgsports\.org$/.exec(location.hostname);
    const sport = host ? host[1] : (/\/(nba|nhl)\//.exec(location.pathname) || [0, "nfl"])[1];
    return GMG_UPDATES.filter((u) => !u.sport || u.sport === sport);
  }
  // Past its `until` (Eastern): it never opens on its own or shows as new again.
  function updateExpired(u) {
    return !!u.until && new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }) > u.until;
  }
  function freshUpdates(seen) {
    return pageUpdates().filter((u) => u.id > seen && !updateExpired(u));
  }
  function updatesDue() {
    return freshUpdates(updatesSeen()).length > 0;
  }
  function updateDate(id) {
    return new Date(`${id.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  }
  function openUpdates() {
    let overlay = document.getElementById("updates-modal");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "updates-modal";
      overlay.className = "modal-overlay";
      overlay.hidden = true;
      overlay.innerHTML = '<div class="modal-box"><button type="button" class="modal-close" aria-label="Close">&times;</button><div class="upd-content"></div></div>';
      const close = () => {
        overlay.hidden = true;
        // An unseen update's "before you go" note follows, once.
        const note = overlay.afterNote;
        overlay.afterNote = null;
        if (note) openAfterNote(note);
      };
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay || e.target.closest(".modal-close, .upd-done")) return close();
        const step = e.target.closest("[data-car], [data-car-to]");
        if (step) {
          const car = step.closest(".upd-car");
          const n = car.querySelectorAll(".upd-slide").length;
          const i = step.dataset.carTo !== undefined ? Number(step.dataset.carTo) : (Number(car.dataset.i) + Number(step.dataset.car) + n) % n;
          car.dataset.i = i;
          car.querySelector(".upd-car-track").style.transform = `translateX(-${i * 100}%)`;
          car.querySelectorAll(".upd-car-dots button").forEach((d, k) => d.classList.toggle("on", k === i));
          return;
        }
        if (e.target.closest(".upd-request")) {
          close();
          openRequestForm();
        }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !overlay.hidden) close();
      });
      document.body.appendChild(overlay);
    }
    // The ones they haven't seen on top (or the latest, opened again by hand);
    // everything older folded underneath.
    const seen = updatesSeen();
    const list = pageUpdates();
    const fresh = freshUpdates(seen);
    const shown = fresh.length ? fresh : [list.find((u) => !updateExpired(u)) || list[0]].filter(Boolean);
    const earlier = list.filter((u) => !shown.includes(u));
    // A walk-through of photos: one at a time, arrows and dots, its caption under it.
    const carousel = (u) => (!u.slides || !u.slides.length ? "" : `<div class="upd-car" data-i="0">
      <div class="upd-car-view"><div class="upd-car-track">${u.slides.map(([src, cap]) => `<figure class="upd-slide"><a href="${src}" target="_blank" rel="noopener" title="Open full size"><img src="${src}" alt="" loading="lazy"></a><figcaption>${cap}</figcaption></figure>`).join("")}</div>
      <button type="button" class="upd-car-btn prev" data-car="-1" aria-label="Previous photo">&#8249;</button><button type="button" class="upd-car-btn next" data-car="1" aria-label="Next photo">&#8250;</button></div>
      <div class="upd-car-dots">${u.slides.map((s, i) => `<button type="button" class="${i ? "" : "on"}" data-car-to="${i}" aria-label="Photo ${i + 1}"></button>`).join("")}</div></div>`);
    const hero = (u) => (!u.big ? "" : `<div class="upd-big">
      <div class="upd-big-title">${u.big.title}</div><p class="upd-big-text">${u.big.text}</p>
      <div class="upd-big-status">${u.big.status.map(([name, words, live]) => `<span class="${live ? "live" : "soon"}"><b>${name}</b>${words}</span>`).join("")}</div>
      <div class="upd-big-phones">${u.big.phones.map(([src, alt]) => `<span class="upd-phone"><img src="${src}" alt="${alt}"></span>`).join("")}</div></div>`);
    const block = (u, isNew) => `<section class="upd-day">
      <div class="upd-date">${u.heading ? `<span>${u.heading}</span><span class="upd-when">${updateDate(u.id)}</span>` : updateDate(u.id)}${isNew ? '<span class="upd-new">New</span>' : ""}</div>
      ${hero(u)}${carousel(u)}
      <ul class="upd-list">${u.items.map(([icon, text]) => `<li><span class="upd-icon" aria-hidden="true">${icon}</span><span>${text}</span></li>`).join("")}</ul>
    </section>`;
    overlay.querySelector(".upd-content").innerHTML = `<h3 class="upd-title"><span class="upd-dot" aria-hidden="true"></span>What's new</h3>
      <div class="upd-sub">GMG Sports Data Suite</div>
      ${shown.map((u) => block(u, u.id > seen && !updateExpired(u))).join("")}
      ${earlier.length ? `<details class="upd-earlier"><summary>Earlier updates (${earlier.length})</summary>${earlier.map((u) => block(u, false)).join("")}</details>` : ""}
      <div class="upd-foot">Feel free to click <button type="button" class="upd-request"><span aria-hidden="true">&#128161;</span> Request a feature</button> and send a message for what you'd like to see.</div>
      <div class="set-actions"><button type="button" class="set-done upd-done">Got it</button></div>`;
    overlay.afterNote = fresh.find((u) => u.after)?.after || null;
    overlay.querySelector(".modal-box").classList.toggle("upd-wide", shown.some((u) => u.slides && u.slides.length));
    overlay.hidden = false;
    overlay.querySelector(".modal-box").scrollTop = 0;
    // Seen once it has been shown, so leaving without closing it doesn't bring it back.
    // Only this page's: another sport's update stays unseen until its pages are opened.
    const newest = list[0]?.id;
    if (newest && seen < newest) {
      try {
        localStorage.setItem(GMG_UPDATES_SEEN_KEY, JSON.stringify(newest));
      } catch (e) {}
      window.NFLSync?.push(GMG_UPDATES_SEEN_KEY, newest);
    }
  }
  // A short note from the owner after an update's popup (GMG_UPDATES `after`).
  function openAfterNote(note) {
    let overlay = document.getElementById("after-note-modal");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "after-note-modal";
      overlay.className = "modal-overlay";
      overlay.innerHTML = '<div class="modal-box"><button type="button" class="modal-close" aria-label="Close">&times;</button><div class="upd-content"></div></div>';
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay || e.target.closest(".modal-close, .upd-done")) overlay.hidden = true;
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !overlay.hidden) overlay.hidden = true;
      });
      document.body.appendChild(overlay);
    }
    overlay.querySelector(".upd-content").innerHTML = `<h3 class="upd-title"><span class="upd-dot" aria-hidden="true"></span>${note.title}</h3>
      <p class="upd-note">${note.text}</p>
      <div class="set-actions"><button type="button" class="set-done upd-done">Got it</button></div>`;
    overlay.hidden = false;
  }
  // After the profile has loaded (it knows what this member saw on another
  // device). Never while a browser is driven by a script: the deploy's page
  // check and the tests open every page fresh, and the popup would sit over them.
  function maybeShowUpdates() {
    if (navigator.webdriver || !updatesDue()) return;
    if (document.querySelector(".modal-overlay:not([hidden])")) return; // another popup is open: next page
    openUpdates();
  }
  window.GMGUpdates = { open: openUpdates, due: updatesDue, list: () => pageUpdates().map((u) => u.id) };

  // ---- The top menu: NFL, NBA, NHL, Promo Tools (the owner, 2026-10-17) ----
  // The header was too wide on a small laptop, so every sport is one button that
  // opens a list of its pages, and Promo Tools lists every sport's promo tools.
  // The pages' own <nav> only holds four plain links; this builds the lists.
  // (It replaced the brand's suite switcher, added 2026-10-11.)
  // LAUNCHED 2026-10-13: the NBA and NHL suites are open to
  // every member (the owner: "I have been advertising it! Get it up and going.
  // You can open both to the public!"). While this was false, members who
  // opened an NHL link got the "being built" note (.nba-soon in suite.css) and
  // took the site for broken. Setting it back to false closes both suites to
  // everyone but the owner: never do that without the owner asking.
  const SUITE_SWITCH_PUBLIC = true;
  // Each sport has its own address (nba.gmgsports.org / nhl.gmgsports.org,
  // served from the site's nba/ and nhl/ folders by the middleware). On those
  // addresses the menu links across by full address; anywhere else (the NFL
  // address, local testing) the folders work as they are.
  const SPORT_HOST = /^(nba|nhl)\.gmgsports\.org$/.exec(location.hostname);
  const ORIGIN = { nfl: "https://nfl.gmgsports.org", nba: "https://nba.gmgsports.org", nhl: "https://nhl.gmgsports.org" };
  function siteHref(sport, file) {
    if (SPORT_HOST) return `${ORIGIN[sport]}/${file}`;
    return sport === "nfl" ? `/${file}` : `/${sport}/${file}`;
  }
  const CURRENT_SPORT = SPORT_HOST ? SPORT_HOST[1] : (/\/(nba|nhl)\//.exec(location.pathname) || [0, "nfl"])[1];
  const PAGE_FILE = location.pathname.split("/").pop() || "index.html";
  if (SUITE_SWITCH_PUBLIC) document.documentElement.classList.add("suite-public");
  const brandLink = document.querySelector(".topbar .brand");
  if (brandLink) brandLink.dataset.suite = CURRENT_SPORT;

  // The NHL's prop tools sit under a "Player props" heading in its list; a new
  // NHL tool is one line here.
  const PROPS = [
    { name: "Best Plays", href: "best.html" },
    { name: "Shots", href: "shots.html" },
    { name: "Goals", href: "goals.html" },
    { name: "Points", href: "points.html" },
    { name: "Saves", href: "saves.html" },
  ];
  // Every page is a shaded pill, each its own color so it reads as a button (the owner,
  // 2026-10-30 for Prop Research, every sport's menu 2026-11-04), in rows of equal pills.
  // A row is a list of [name, file, hue]; no "New" tags (the owner, 2026-11-04).
  const pills = (...items) => ({ row: items.map(([name, file, hue]) => ({ name, file, hue })) });
  const SPORT_PAGES = {
    nfl: { label: "NFL", home: "game-overview.html", items: [
      // $100 CONTEST: off the menu (the owner, 2026-12-02: "remove that contest for now"); the page and its saved
      // results stay. To bring it back, first in this list: pills(["$100 CONTEST", "contest.html", 50]),
      pills(["Game Previews", "game-overview.html", 140], ["TD Data", "index.html", 20]),
      pills(["Opening Drive Tool", "opening-drives.html", 45]),
      // Vs Position: what each defense allows to QB / RB / WR / TE (the owner, 2026-11-24: its own tool, under Opening Drive).
      // Slate Standouts: every mismatch of the week in one place, the NBA page's look (members, 2026-11-29; the owner's OK 2026-12-08).
      pills(["Vs Position", "nfl-vs-position.html", 265], ["Slate Standouts", "nfl-standouts.html", 185]),
      { head: "Player Props" },
      pills(["Best Plays", "best-plays.html", 300]),
      // One page, three views: the link's #view opens that tab (player-props.js).
      pills(["Receiving", "player-props.html#receiving", 210], ["Rushing", "player-props.html#rushing", 330], ["Passing", "player-props.html#passing", 275]),
    ] },
    // Matchup Data retired 2026-11-09 (its Matchup is Matchup Keys' Summary tab): /nba/ lands on Matchup Keys.
    nba: { label: "NBA", home: "matchup-keys.html", items: [
      // Dunk Digest: the night game by game, top to bottom (the owner, 2026-11-18); every member since 2026-12-02.
      pills(["Dunk Digest", "dunk-digest.html", 20]),
      // Slate Standouts: every mismatch of the night in one place, by category (the owner, 2026-11-11)
      pills(["Slate Standouts", "standouts.html", 45]),
      // Matchup Keys: its own page since 2026-11-04 (the owner: the League Stats Chart button was "too hidden").
      pills(["League Stats Chart", "league.html", 140], ["Matchup Keys", "matchup-keys.html", 45]),
      // Assist Spots: assists read from both sides, beside Zone Matchup Targets (the owner, 2026-11-05)
      pills(["Zone Matchup Targets", "zones.html", 300], ["Assist Spots", "assist-spots.html", 350]),
      // Player Types: players typed by how they shoot, not position (the owner, 2026-11-11)
      pills(["Player Types", "types.html", 185]),
      // The NBA side is a research site (the owner, 2026-11-03): no projections or model
      // plays; each bet category is its data and every book's line (research.js).
      { head: "Prop Research" },
      // All Props: every stat's lines on one list (the owner, 2026-11-04)
      pills(["All Props", "all-props.html", 60]),
      pills(["Points", "points.html", 210], ["Threes", "threes.html", 275]),
      pills(["Assists", "assists.html", 330], ["Rebounds", "rebounds.html", 185]),
      // 1st Basket joined them as research (2026-11-03), Shot Charts moved down with them (2026-11-04).
      pills(["1st Basket", "first-basket.html", 20], ["Shot Charts", "shot-charts.html", 95]),
    ] },
    nhl: { label: "NHL", home: "", items: [
      pills(["Game Previews", "", 140], ["Line Matchups", "lines.html", 240]),
      // Vs Position: what each defense allows to C / LW / RW / D, shots or goals (a member, 2026-11-13)
      pills(["Vs Position", "vs-position.html", 45]),
      { head: "Player Props" },
      pills(["Best Plays", PROPS[0].href, 300]),
      pills(...PROPS.slice(1, 3).map((p, i) => [p.name, p.href, [210, 330][i]])),
      pills(...PROPS.slice(3).map((p, i) => [p.name, p.href, [275, 185][i]])),
    ] },
  };
  // Each sport's own color on its Promo Tools label (the same sport, the same color).
  const SPORT_HUE = { nfl: 210, nba: 20, nhl: 185 };
  // "Promo Tools" lists every promo tool on the site, whichever sport it is
  // for, to jump straight to it. A new promo tool is one line here.
  const PROMOS = [
    { sport: "nfl", label: "NFL", name: "King of the Endzone", href: siteHref("nfl", "promo-tools.html") },
    { sport: "nba", label: "NBA", name: "King of the Court", href: siteHref("nba", "promo-tools.html") },
    { sport: "nhl", label: "NHL", name: "King of the Crease", href: siteHref("nhl", "promo-tools.html") },
    { sport: "nhl", label: "NHL", name: "Icebreaker", view: "icebreaker", href: siteHref("nhl", "promo-tools.html#icebreaker") },
    { sport: "nhl", label: "NHL", name: "King of the Hat Trick", view: "hattrick", href: siteHref("nhl", "promo-tools.html#hattrick") },
  ];
  function addTopMenu() {
    const nav = document.querySelector(".topbar .page-nav");
    const bar = document.querySelector(".topbar");
    if (!nav || !bar || bar.querySelector(".nav-menu")) return;
    const onPromo = /promo-tools\.html$/.test(location.pathname);
    // My Plays (every sport's saved plays and the Parlay Wheel).
    const onMine = PAGE_FILE === "my-plays.html";
    nav.textContent = "";
    const add = (label, href, kind, itemsHtml, current) => {
      const trigger = document.createElement("a");
      trigger.href = href;
      trigger.dataset.sport = kind;
      trigger.textContent = label;
      if (current) trigger.classList.add("page-nav-current");
      nav.appendChild(trigger);
      navMenu(trigger, kind, itemsHtml);
    };
    for (const sport of ["nfl", "nba", "nhl"]) {
      const def = SPORT_PAGES[sport];
      const link = (item, owner) => {
        const [file, view] = (item.file || "index.html").split("#");
        const current = sport === CURRENT_SPORT && !onPromo && !onMine && file === PAGE_FILE && (!view || view === location.hash.slice(1));
        return `<a href="${siteHref(sport, item.file)}"${view ? ` data-view="${view}"` : ""} class="promo-item nav-pill${current ? " promo-current" : ""}${owner ? " owner-only" : ""}" style="--pill-h:${item.hue}"><span class="promo-name">${item.name}</span></a>`;
      };
      add(def.label, siteHref(sport, def.home), sport, def.items.map((item) => {
        if (item.head) return `<div class="nav-menu-head">${item.head}</div>`;
        return `<div class="nav-pill-row${item.owner ? " owner-only" : ""}">${item.row.map((x) => link(x, item.owner)).join("")}</div>`;
      }).join(""), sport === CURRENT_SPORT && !onPromo && !onMine);
    }
    // One line a tool, a sport's tools together (sorted by sport, stable).
    const order = ["nfl", "nba", "nhl"];
    const promos = [...PROMOS].sort((a, b) => order.indexOf(a.sport) - order.indexOf(b.sport));
    add("Promo Tools", promos[0].href, "promo", promos.map(
      (p) => `<a href="${p.href}" class="promo-item${onPromo && p.sport === CURRENT_SPORT && (p.view || "") === location.hash.slice(1) ? " promo-current" : ""}"><span class="promo-sport" style="--pill-h:${SPORT_HUE[p.sport]}">${p.label}</span><span class="promo-name">${p.name}</span></a>`
    ).join(""), onPromo);
    // My Plays: a plain button, no list (the owner, 2026-10-20: saved plays in a tab of their own by Promo Tools).
    const mine = document.createElement("a");
    mine.href = siteHref("nfl", "my-plays.html");
    mine.dataset.sport = "mine";
    mine.className = "mine-trigger";
    mine.textContent = "My Plays";
    if (onMine) mine.classList.add("page-nav-current");
    nav.appendChild(mine);
  }

  // A nav button that opens a list under it: `kind` names its classes
  // (.nfl-trigger / .nfl-menu, .promo-trigger / .promo-menu, .acct-trigger / .acct-menu).
  // Only one list is open at a time (a click anywhere else closes it).
  function navMenu(trigger, kind, itemsHtml, opts) {
    const bar = document.querySelector(".topbar");
    trigger.classList.add(`${kind}-trigger`, "nav-trigger");
    trigger.setAttribute("aria-haspopup", "true");
    trigger.setAttribute("aria-expanded", "false");
    trigger.insertAdjacentHTML("beforeend", '<span class="promo-caret" aria-hidden="true">&#9662;</span>');
    const menu = document.createElement("div");
    menu.className = `${kind}-menu nav-menu`;
    menu.hidden = true;
    menu.innerHTML = itemsHtml;
    bar.appendChild(menu);
    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      menu.hidden = !menu.hidden;
      trigger.setAttribute("aria-expanded", String(!menu.hidden));
      if (menu.hidden) return;
      // Under the button, inside the top bar (the nav scrolls sideways on phones and would clip it).
      const at = trigger.getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      const width = menu.offsetWidth;
      const left = opts && opts.right ? at.right - box.left - width : at.left - box.left;
      menu.style.top = `${at.bottom - box.top + 4}px`;
      menu.style.left = `${Math.max(8, Math.min(left, box.width - width - 8))}px`;
    });
    // Any click outside this button and its list closes it (opening the other menu too).
    document.addEventListener("click", (e) => {
      if (!trigger.contains(e.target) && !menu.contains(e.target)) {
        menu.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        menu.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
      }
    });
  }
  addTopMenu();

  // "Odds powered by SmartStake" (the owner's partner; written permission to
  // show their odds, 2026-10-14) beside the suite name, on every page. Links
  // to the owner's referral, the same one gmgsports.org's links.json uses.
  function addOddsCredit() {
    const brand = document.querySelector(".topbar .brand");
    if (!brand || document.querySelector(".odds-credit")) return;
    // The brand and the badge share the top bar's first column.
    const group = document.createElement("div");
    group.className = "brand-group";
    brand.before(group);
    group.appendChild(brand);
    group.insertAdjacentHTML("beforeend", '<a class="odds-credit" href="https://www.smartstake.app/?via=GMG" target="_blank" rel="noopener" title="Odds powered by SmartStake. Code GREEN: 7 days for $1"><span>Odds powered by</span><img src="/brand/smartstake.avif" alt="" height="18"><b>SmartStake</b></a>');
  }
  addOddsCredit();

  // The owner's diary: a faint pilot beside the theme button, an easter egg
  // for members who click around (the owner, 2026-10-26: no attention drawn,
  // never in What's new). Newest entry first; each is { date, title, body }
  // with one paragraph per line of body.
  const GMG_DIARY = [
    {
      date: "October 26th, 2026",
      title: "Maybe a clown can change the world after all",
      body: [
        "I am not sure what I expected when I started this project, but I've learned a lot along the way. Truthfully, I feel overwhelmed trying to build something that is tied so closely with productive results. Almost as if people are relying on this (and me) to perform a certain way. I've always loved solving puzzles, playing games, and the feeling that comes with winning. These traits are likely why I love to sports bet, but ironically hate to be spoon-fed +EV or model based plays. But if that's the case, why am I building another replica of what's already ubiquitous in this industry?",
        "Because I've fallen into the trap. As I so often do in this industry, until something wakes me up. I've never been one who can compartmentalize feelings or ignore how I'm truly feeling. So, here's how I'm feeling:",
        "I'm overwhelmed knowing people are paying for a tool that may lose them money.<br>I'm overwhelmed at the daily updates and existing bugs - as it relates to paying customers.<br>I have no interest building a tool that blindly feeds me plays.<br>I have no interest building a tool that I'm not passionate about, even if others are.",
        "Is that selfish? Yes. But it's also sincere. I wouldn't want someone to build something they don't love just for my benefit. There are a lot of inventions that are birthed out of a 'need'. I don't think this industry 'needs' another whatever it is I'm building.",
        "I don't think it's best to pull the rug. Afterall, no one has complained about anything. People have found the site useful and told me as much. But I can't ignore my inner tension and where the site seems to be heading.",
        "To sum up my 'end goal' - I want to build a tool that allows people to solve the mystery, not spoil the ending. I want to think about sports betting in a new and unique way ~ which I'm not even sure is possible. If Claude can run a model or 10,000 simulations in seconds, so can the sportsbooks - with far more resources. Betting sports for a living is wholly uninteresting to me - creating content around sports betting, and being a unique voice in an industry that can be evil is where I gravitate.",
        'If you\'re unhappy with this product at any time, send me an email at <a href="mailto:gmgobetting@gmail.com">gmgobetting@gmail.com</a>, or write in "Feature Requests" and I\'ll happily refund you. Otherwise, I suppose the best way to continue is to continue. But with a little more self awareness.',
      ],
    },
  ];
  function addDiary() {
    const theme = document.getElementById("theme-toggle");
    if (!theme || document.getElementById("gmg-diary-btn")) return;
    theme.insertAdjacentHTML("afterend", '<button type="button" class="diary-btn" id="gmg-diary-btn" aria-label="Diary">&#129489;&#127996;&#8205;&#9992;&#65039;</button>');
    document.getElementById("gmg-diary-btn").addEventListener("click", () => {
      let overlay = document.getElementById("diary-modal");
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "diary-modal";
        overlay.className = "modal-overlay";
        overlay.innerHTML = `<div class="modal-box diary-box"><button type="button" class="modal-close" aria-label="Close">&times;</button>${GMG_DIARY.map((d) => `<article class="diary-entry"><div class="diary-date">${d.date}</div><h3 class="diary-title"><em>"${d.title}"</em></h3>${d.body.map((p) => `<p>${p}</p>`).join("")}</article>`).join("")}</div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener("click", (e) => {
          if (e.target === overlay || e.target.closest(".modal-close")) overlay.hidden = true;
        });
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape") overlay.hidden = true;
        });
      }
      overlay.hidden = false;
    });
  }
  addDiary();
  function addRefund() {
    const theme = document.getElementById("theme-toggle");
    if (!theme || document.getElementById("gmg-refund-btn")) return;
    theme.insertAdjacentHTML("afterend", '<button type="button" class="refund-btn" id="gmg-refund-btn">Refund?</button>');
    document.getElementById("gmg-refund-btn").addEventListener("click", openRefundForm);
  }
  addRefund();
  window.GMGRequests = { list: openRequestList, refund: openRefundForm };

  // The "i" beside a heading opens its explanation (the long notes stay out of
  // the way until someone asks; the owner, 2026-10-14). Capture: it sits inside
  // rows and cards that react to clicks themselves.
  document.addEventListener("click", (e) => {
    const button = e.target.closest(".info-i");
    if (!button) return;
    e.preventDefault();
    e.stopPropagation();
    const note = document.getElementById(button.getAttribute("aria-controls"));
    if (!note) return;
    note.hidden = !note.hidden;
    button.setAttribute("aria-expanded", String(!note.hidden));
  }, true);

  // ---- Touch notes (2026-12-03) ----
  // Every hover note on the site is a title="..."; a phone has no hover, so nobody on one could
  // read them. On a touch screen a tap on a plain cell shows its note. Where a tap already does
  // something (a button, a player, a row that opens) the tap stays that, and pressing and holding
  // shows the note. A column header does both: it sorts and says what it is. A mouse never gets here.
  function addTouchNotes() {
    const HOLD_MS = 450;
    const MOVED = 10; // px: past this it's a scroll, not a tap
    const CONTROLS = "a, button, label, select, input, textarea, summary";
    let box = null;
    let press = null; // { el, text, x, y, timer, held }
    let swallow = false; // the click a press-and-hold ends in
    const hide = () => { if (box) box.hidden = true; };
    const noteAt = (target) => {
      const el = target instanceof Element ? target.closest("[title]") : null;
      const text = el ? el.getAttribute("title").trim() : "";
      return text ? { el, text } : null;
    };
    function show(text, x, y) {
      if (!box) {
        box = document.createElement("div");
        box.className = "touch-note";
        box.setAttribute("role", "status");
        document.body.appendChild(box);
      }
      box.textContent = text;
      box.hidden = false;
      const w = box.offsetWidth;
      const h = box.offsetHeight;
      box.style.left = `${Math.max(8, Math.min(x - w / 2, document.documentElement.clientWidth - w - 8))}px`;
      // Above the finger, or under it when there's no room.
      box.style.top = `${y - h - 18 >= 8 ? y - h - 18 : Math.min(y + 22, window.innerHeight - h - 8)}px`;
    }
    const drop = () => {
      if (press) clearTimeout(press.timer);
      press = null;
    };
    document.addEventListener("pointerdown", (e) => {
      if (box && box.contains(e.target)) return;
      hide();
      drop();
      swallow = false;
      if (e.pointerType !== "touch" || !e.isPrimary) return;
      const note = noteAt(e.target);
      if (!note) return;
      const mine = { ...note, target: e.target, x: e.clientX, y: e.clientY, held: false };
      mine.timer = setTimeout(() => {
        mine.held = true;
        show(mine.text, mine.x, mine.y);
      }, HOLD_MS);
      press = mine;
    }, true);
    document.addEventListener("pointermove", (e) => {
      if (press && !press.held && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVED) drop();
    }, true);
    document.addEventListener("pointercancel", drop, true); // the finger started a scroll
    document.addEventListener("pointerup", () => {
      const was = press;
      drop();
      if (!was) return;
      if (was.held) {
        swallow = true;
        setTimeout(() => { swallow = false; }, 400);
        return;
      }
      const tapActs = was.target.closest(CONTROLS) || getComputedStyle(was.target).cursor === "pointer";
      if (!tapActs || (was.el.tagName === "TH" && !was.target.closest(CONTROLS))) show(was.text, was.x, was.y);
    }, true);
    document.addEventListener("click", (e) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    // A long press's own menu (copy link, save image) would cover the note.
    document.addEventListener("contextmenu", (e) => {
      if (press && press.target.closest("[title]")) e.preventDefault();
    }, true);
    window.addEventListener("scroll", (e) => { if (e.target !== box) hide(); }, { capture: true, passive: true });
    window.addEventListener("resize", hide);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
  }
  addTouchNotes();

  window.NFLSync = {
    push(key, value) {
      if (applyingRemote || !KEYS.includes(key)) return;
      const meta = readMeta();
      meta[key] = Date.now();
      writeMeta(meta);
      if (!enabled) return; // pushed on the next successful pull instead
      // Sent through a pull, never straight: the pull sees whether another device
      // saved since this one last matched the profile, and merges if so (2026-11-19).
      clearTimeout(pushTimer);
      pushTimer = setTimeout(syncNow, PUSH_DELAY_MS);
    },
  };

  if (["localhost", "127.0.0.1"].includes(location.hostname)) {
    document.documentElement.classList.add("local-dev");
    addSettingsButton();
  }
  syncNow().then(maybeShowUpdates, maybeShowUpdates);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncNow();
  });
})();
