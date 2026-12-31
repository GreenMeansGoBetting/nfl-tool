// ---- My Plays: every saved play, every sport (the owner, 2026-10-20) ----
// NFL plays are the Possible Plays list (common.js loadPossiblePlays, graded by
// plays-grading.js against data.json). NHL plays are the boxes on the NHL
// prop pages (sync.js loadNhlPlays), graded here from each team's box scores
// (nhl/players/<TEAM>.json). Both keep the price saved with them. Filter by
// sport, week / day and type, sort by any column, check rows, and save a
// picture with the greens and reds (Photo Export). The Parlay Wheel (the
// owner, 2026-10-21, replacing the old NFL-only Possible Plays page) asks
// which plays go on the wheel, any sport, then spins (parlay-wheel.js).

let NHL = null; // nhl/data.json (schedule, team logos)
const nhlFiles = {}; // team -> nhl/players/<TEAM>.json, fetched for grading
const mpView = { sport: "all", when: "all", type: "all" };
const mpSort = { col: "when", dir: "desc" };
const mpSelected = new Set(); // checked rows (ids), this visit only
// NBA plays (sync.js loadNbaPlays; First Basket's every-book window saves them
// since 2026-10-21) carry their own logo and color, and are graded from
// nba/data.json first_basket.results (who scored each game's first points).
let NBA_RESULTS = null;
const MP_SPORTS = [["nfl", "NFL"], ["nba", "NBA"], ["nhl", "NHL"]];
const hasNba = () => typeof loadNbaPlays === "function";

const mpHas = (n) => n !== null && n !== undefined;
const sportOf = (p) => p.sport || "nfl";
const nhlDay = (date) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
// "nfl:7" or "nhl:2026-10-18": a play's week (NFL) or day (NBA, NHL).
const periodOf = (p) => (sportOf(p) === "nfl" ? `nfl:${p.week}` : `${sportOf(p)}:${p.date}`);
const periodName = (key) => {
  const [sport, v] = key.split(":");
  return sport === "nfl" ? `Week ${v}` : nhlDay(v);
};
// The game's day, so plays from every sport sort together: an NFL play's from
// data.json's schedule (its week), the others' saved with them.
function playDate(p) {
  if (sportOf(p) !== "nfl") return p.date || "";
  const g = ((DATA || {}).schedule || []).find((x) => x.week === p.week && `${x.away} @ ${x.home}` === p.matchup);
  return (g && g.date) || "";
}

function allPlays() {
  return [...loadPossiblePlays().map((p) => ({ ...p, sport: "nfl" })), ...(hasNba() ? loadNbaPlays() : []), ...loadNhlPlays()];
}
const MP_SORTS = {
  when: (p) => `${playDate(p)}|${String(p.week || 0).padStart(3, "0")}`,
  sport: (p) => sportOf(p),
  game: (p) => p.matchup || "",
  type: (p) => p.category || "",
  play: (p) => playText(p),
  odds: (p) => (mpHas(p.odds) && p.odds !== "" ? Number(p.odds) : -Infinity),
  units: (p) => (p.result === "win" || p.result === "loss" ? unitsForPlay(p) : -Infinity),
  result: (p) => ({ win: 0, push: 1, void: 2, loss: 3 })[p.result] ?? 4,
};
const MP_SORT_FIRST_DIR = { when: "desc", odds: "desc", units: "desc" }; // the rest start A to Z
function sortPlays(list) {
  const key = MP_SORTS[mpSort.col];
  const sign = mpSort.dir === "asc" ? 1 : -1;
  const cmp = (a, b) => (typeof a === "number" ? a - b : String(a).localeCompare(String(b)));
  // Ties: newest first, then game, then type.
  return list.slice().sort((a, b) => sign * cmp(key(a), key(b)) || -cmp(MP_SORTS.when(a), MP_SORTS.when(b)) || cmp(a.matchup || "", b.matchup || "") || cmp(a.category || "", b.category || ""));
}
function shownPlays() {
  return sortPlays(allPlays()
    .filter((p) => mpView.sport === "all" || sportOf(p) === mpView.sport)
    .filter((p) => mpView.when === "all" || periodOf(p) === mpView.when)
    .filter((p) => mpView.type === "all" || `${sportOf(p)}:${p.category}` === mpView.type));
}

// ---- NHL grading ----
// A player's line in one game from his team's file: the box score row, null
// when his team's box score for that day is in and he isn't in it (didn't
// play), undefined when it can't be told yet.
function nhlGameRow(pid, teamAbbr, date) {
  const file = nhlFiles[teamAbbr];
  if (!file) return undefined;
  const lead = file.log_lead.length;
  const skater = (file.skaters || {})[pid];
  const goalie = (file.goalies || {})[pid];
  const find = (who, cols) => {
    const row = who && who.season.log.find((r) => r[0] === date);
    return row ? Object.fromEntries(cols.map((c, i) => [c, row[lead + i]])) : null;
  };
  const row = find(skater, file.skater_cols) || find(goalie, file.goalie_cols);
  if (row) return row;
  const teamPlayed = Object.values(file.skaters || {}).some((s) => s.season.log.some((r) => r[0] === date));
  return teamPlayed ? null : undefined;
}
function overUnder(side, actual, line) {
  if (actual === line) return "push";
  return (side === "under") === actual < line ? "win" : "loss";
}
// ---- Team bets (book-odds.js linePlayBox): the final score, overtime and shootout included ----
const LINE_MARKETS = ["spread", "total", "moneyline"];
const isLinePlay = (p) => LINE_MARKETS.includes(p.market);
// score: [away, home], or null while there's no final.
function gradeLinePlay(p, score) {
  if (!score || score.some((s) => !mpHas(s))) return null;
  const [away, home] = score.map(Number);
  if (p.market === "total") return overUnder(p.side, away + home, Number(p.line));
  const margin = (p.side === "home" ? home - away : away - home) + (p.market === "spread" ? Number(p.line) : 0);
  return margin > 0 ? "win" : margin < 0 ? "loss" : "push";
}
// Off the schedule (it starts yesterday): the home team's box scores have the game's goals.
function nhlFinal(p, game) {
  if (game) return [game.away_score, game.home_score];
  const [away, home] = p.matchup.split(" @ ");
  const file = nhlFiles[home];
  if (!file) return null;
  const at = (name) => file.log_lead.indexOf(name);
  for (const s of Object.values(file.skaters || {})) {
    const row = s.season.log.find((r) => r[at("date")] === p.date && r[at("opp")] === away);
    if (row) return [row[at("ga")], row[at("gf")]];
  }
  return null;
}
function gradeNhlPlay(p) {
  // nhl/data.json's schedule starts yesterday, so an older game is off it and
  // its box score alone decides (a play two days old stayed Pending, 2026-10-27).
  const game = ((NHL || {}).schedule || []).find((g) => g.game_id === p.game_id);
  if (game && game.status !== "final") return null;
  if (isLinePlay(p)) return gradeLinePlay(p, nhlFinal(p, game));
  if (p.market === "stack") {
    const rows = p.legs.map((l) => nhlGameRow(l.id, l.team, p.date));
    if (rows.some((r) => r === undefined)) return null;
    if (rows.some((r) => r === null)) return "void";
    return rows.every((r) => r.g + r.a >= 1) ? "win" : "loss";
  }
  const row = nhlGameRow(p.player_id, p.team, p.date);
  if (row === undefined) return null;
  if (row === null) return "void";
  // a goals ladder rung (2+ goals, a hat trick) is an over his goals line; anytime has no line
  if (p.market === "goal" && p.side === "under") return row.g > 0 ? "loss" : "win"; // No goal
  if (p.market === "goal") return mpHas(p.line) && p.line > 0.5 ? overUnder("over", row.g, p.line) : row.g > 0 ? "win" : "loss";
  if (p.market === "sog") return overUnder(p.side, row.sog, p.line);
  if (p.market === "pts") return overUnder(p.side, row.g + row.a, p.line);
  if (p.market === "ast") return overUnder(p.side, row.a, p.line);
  if (p.market === "saves") return mpHas(row.sa) ? overUnder(p.side, row.sa - row.ga, p.line) : "void";
  return null;
}
function regradeNhlPlays() {
  let changed = false;
  const updated = loadNhlPlays().map((p) => {
    if (p.result_source === "manual") return p;
    const result = gradeNhlPlay(p);
    if (result && result !== p.result) {
      changed = true;
      return { ...p, result, result_source: "auto" };
    }
    return p;
  });
  if (changed) saveNhlPlays(updated);
}
const getJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
// Only the teams with an ungraded play in a game that isn't still to come.
async function loadNhlForGrading() {
  const plays = loadNhlPlays();
  if (!plays.length) return;
  NHL = NHL || (await getJson("nhl/data.json"));
  if (!NHL) return;
  const upcoming = new Set(NHL.schedule.filter((g) => g.status !== "final").map((g) => g.game_id));
  const teams = new Set();
  plays.filter((p) => !p.result && !upcoming.has(p.game_id)).forEach((p) => (isLinePlay(p) ? teams.add(p.matchup.split(" @ ")[1]) : (p.legs || [p]).forEach((l) => teams.add(l.team))));
  await Promise.all([...teams].filter((t) => !nhlFiles[t]).map(async (t) => {
    const file = await getJson(`nhl/players/${t}.json`);
    if (file) nhlFiles[t] = file;
  }));
  regradeNhlPlays();
}

// ---- NBA grading ----
// First Basket from nba/data.json first_basket.results; every other market (the
// player card's Odds tab: points, rebounds, PRA...) from his box score in
// nba/props.json's this-season game logs (sync.js GMG_NBA_PROP_STATS).
let NBA_LOGS = null; // { block: this season's props.json block, games: game ids with box scores }
function nbaGameRow(p) {
  if (!NBA_LOGS || !NBA_LOGS.games.has(String(p.game_id))) return undefined; // no box score yet
  const { block } = NBA_LOGS;
  const me = block.players[String(p.player_id)];
  const row = me && me.log.find((r) => String(r[block.fields.indexOf("game")]) === String(p.game_id));
  return row ? Object.fromEntries(block.fields.map((f, i) => [f, row[i] === undefined ? null : row[i]])) : null;
}
// A game's final: the schedule, else the home team's last games, else the season's prediction record.
let NBA_DATA = null; // nba/data.json, fetched for grading
function nbaFinal(p) {
  if (!NBA_DATA) return null;
  const is = (x) => String(x.game_id) === String(p.game_id);
  const game = (NBA_DATA.schedule || []).find(is);
  if (game) return game.status === "final" ? [game.away_score, game.home_score] : null;
  const row = ((NBA_DATA.recent_games || {})[p.matchup.split(" @ ")[1]] || []).find(is);
  if (row) return [row.pa, row.pf];
  return ((NBA_DATA.predictions || {}).record || {})[p.game_id]?.result || null;
}
function gradeNbaPlay(p) {
  if (isLinePlay(p)) return gradeLinePlay(p, nbaFinal(p));
  if (p.market === "first_basket") {
    if (!NBA_RESULTS || !(p.game_id in NBA_RESULTS)) return null;
    const scorer = NBA_RESULTS[p.game_id];
    if (scorer === null) return "void";
    return scorer === String(p.player_id) ? "win" : "loss";
  }
  const yesNo = typeof GMG_NBA_YES_NO !== "undefined" && GMG_NBA_YES_NO[p.market];
  if (!yesNo && (typeof GMG_NBA_PROP_STATS === "undefined" || !GMG_NBA_PROP_STATS[p.market])) return null;
  const row = nbaGameRow(p);
  if (row === undefined) return null;
  if (row === null) return "void"; // the game is in, he didn't play
  if (yesNo) {
    const tens = gmgNbaTens(row);
    return tens === null ? null : (tens >= yesNo[1]) === (p.side === "yes") ? "win" : "loss";
  }
  const actual = gmgNbaStatValue(p.market, row);
  return mpHas(actual) ? overUnder(p.side, actual, p.line) : null;
}
async function loadNbaForGrading() {
  const plays = loadNbaPlays();
  const open = plays.filter((p) => !p.result);
  if (!open.length) return;
  const nba = await getJson("nba/data.json");
  NBA_DATA = nba;
  NBA_RESULTS = (nba && nba.first_basket && nba.first_basket.results) || null;
  // The schedule starts yesterday: a game off it is an older one, graded from its box score.
  const upcoming = new Set(((nba || {}).schedule || []).filter((g) => g.status !== "final").map((g) => String(g.game_id)));
  if (nba && open.some((p) => p.market !== "first_basket" && !isLinePlay(p) && !upcoming.has(String(p.game_id)))) {
    const props = await getJson("nba/props.json");
    const block = props && (props.seasons || {})[String(nba.season)];
    if (block) {
      const i = block.fields.indexOf("game");
      const games = new Set();
      Object.values(block.players).forEach((pl) => pl.log.forEach((r) => games.add(String(r[i]))));
      NBA_LOGS = { block, games };
    }
  }
  if (!NBA_DATA) return;
  // Grade the list as it is NOW, never the copy read before the downloads above: the profile
  // answers while they load and brings the plays saved on the NBA site, and saving the old copy
  // wiped them (the owner, 2026-11-20: a morning's checked plays gone from My Plays).
  let changed = false;
  const updated = loadNbaPlays().map((p) => {
    if (p.result_source === "manual") return p;
    const result = gradeNbaPlay(p);
    if (result && result !== p.result) {
      changed = true;
      return { ...p, result, result_source: "auto" };
    }
    return p;
  });
  if (changed) saveNbaPlays(updated);
}

// ---- results by hand, prices, removing ----
function updatePlay(p, change) {
  if (sportOf(p) === "nhl") saveNhlPlays(loadNhlPlays().map((x) => (x.id === p.id ? change(x) : x)));
  else if (sportOf(p) === "nba") saveNbaPlays(loadNbaPlays().map((x) => (x.id === p.id ? change(x) : x)));
  else savePossiblePlays(loadPossiblePlays().map((x) => (x.id === p.id ? change(x) : x)));
}
function setResult(p, result) {
  if (sportOf(p) === "nfl") return setManualResult(p.id, result);
  updatePlay(p, (x) => {
    if (x.result_source === "manual" && x.result === result) {
      const { result: _r, result_source: _rs, ...rest } = x;
      const auto = sportOf(x) === "nba" ? gradeNbaPlay(rest) : gradeNhlPlay(rest);
      return { ...rest, result: auto, result_source: auto ? "auto" : null };
    }
    return { ...x, result, result_source: "manual" };
  });
}
function removePlay(p) {
  if (sportOf(p) === "nhl") saveNhlPlays(loadNhlPlays().filter((x) => x.id !== p.id));
  else if (sportOf(p) === "nba") saveNbaPlays(loadNbaPlays().filter((x) => x.id !== p.id));
  else savePossiblePlays(loadPossiblePlays().filter((x) => x.id !== p.id));
  mpSelected.delete(p.id);
}
// ---- many plays at once (members, 2026-11-24/25: "a clear all plays button ... I like to reset it each
// day", "if you check all or specific plays a way to delete", "mass grade bets"). One save per sport.
function changePlays(ids, change) {
  const pick = (list) => list.map((x) => (ids.has(x.id) ? change(x) : x)).filter(Boolean);
  if (allPlays().some((p) => ids.has(p.id) && sportOf(p) === "nfl")) savePossiblePlays(pick(loadPossiblePlays()));
  if (hasNba() && loadNbaPlays().some((x) => ids.has(x.id))) saveNbaPlays(pick(loadNbaPlays()));
  if (loadNhlPlays().some((x) => ids.has(x.id))) saveNhlPlays(pick(loadNhlPlays()));
}
function deletePlays(ids) {
  changePlays(ids, () => null);
  ids.forEach((id) => mpSelected.delete(id));
}
// result: win / loss / push / void (by hand), or "auto": drop any hand result and let the site grade it
function setResults(ids, result) {
  if (result !== "auto") return changePlays(ids, (x) => ({ ...x, result, result_source: "manual" }));
  changePlays(ids, (x) => {
    const { result: _r, result_source: _rs, ...rest } = x;
    if (sportOf(x) === "nfl") return rest; // NFL: regradeAllPossiblePlays below
    const auto = x.sport === "nba" ? gradeNbaPlay(rest) : gradeNhlPlay(rest);
    return auto ? { ...rest, result: auto, result_source: "auto" } : rest;
  });
  if (DATA) regradeAllPossiblePlays(DATA);
}
// "+450", "450", "-120": a price typed in for a Line Stack (the books price those, not us).
function readPrice(text) {
  const n = Math.round(Number(String(text).trim().replace(/^\+/, "")));
  return Number.isFinite(n) && Math.abs(n) >= 100 ? n : null;
}

// ---- drawing ----
function mpLogo(p, size = 18) {
  if (sportOf(p) === "nfl") return exportPlayLogo(p);
  const img = (src, team) => (src ? `<img src="${src}" alt="${team}" class="team-logo-mini" width="${size}" height="${size}">` : "");
  if (p.logo) return img(p.logo, p.team);
  const teams = p.market === "total" ? p.matchup.split(" @ ") : [p.team]; // a total shows both teams
  if (p.logos) return p.logos.map((src, i) => img(src, teams[i])).join("");
  return teams.map((abbr) => {
    const t = NHL && NHL.teams[abbr];
    return img(t && (document.documentElement.dataset.theme === "light" ? t.logo : t.logo_dark || t.logo), abbr);
  }).join("");
}
// The play as it reads: a total names its game ("BUF @ KC Over 54.5").
const playText = exportPlayText;
function renderControls() {
  const plays = allPlays();
  // A sport's chip shows once it has plays (NBA's once its pages save them).
  const sportChips = [["all", "All"], ...MP_SPORTS].map(([key, label]) => {
    const n = key === "all" ? plays.length : plays.filter((p) => sportOf(p) === key).length;
    if (key !== "all" && !n) return "";
    return `<button type="button" class="quick-select-week-btn mp-sport${mpView.sport === key ? " active" : ""}" data-sport="${key}">${label} <span class="muted-label">(${n})</span></button>`;
  }).join("");
  const inSport = plays.filter((p) => mpView.sport === "all" || sportOf(p) === mpView.sport);
  const periods = [...new Set(inSport.map(periodOf))];
  if (mpView.when !== "all" && !periods.includes(mpView.when)) mpView.when = "all";
  const types = [...new Set(inSport.filter((p) => mpView.when === "all" || periodOf(p) === mpView.when).map((p) => `${sportOf(p)}:${p.category}`))];
  if (mpView.type !== "all" && !types.includes(mpView.type)) mpView.type = "all";
  document.getElementById("mp-controls").innerHTML = `
    <div class="mp-chips">${sportChips}</div>
    <label class="results-week-label">When <select id="mp-when"><option value="all"${mpView.when === "all" ? " selected" : ""}>Everything</option>${periodOptions(periods, mpView.when)}</select></label>
    <label class="results-week-label">Type <select id="mp-type"><option value="all"${mpView.type === "all" ? " selected" : ""}>Every Type</option>${typeOptions(types, mpView.type)}</select></label>
    <div class="mp-actions">
      <button type="button" id="mp-wheel-btn" class="wheel-spin-btn">&#127920; Parlay Wheel</button>
      <button type="button" id="photo-export-btn" class="wheel-spin-btn">&#128247; Photo Export</button>
      <button type="button" id="mp-unit-btn" class="wheel-spin-btn" title="Show results in dollars: set what 1 unit is worth to you (Settings)">&#128181; ${unitDollars() ? `1 Unit = ${fmtDollars(unitDollars()).slice(1)}` : "Set Unit Size"}</button>
    </div>`;
}
// <option>s for a When / Type select, grouped by sport (newest week / day first).
function periodOptions(periods, current) {
  return MP_SPORTS.map(([sport, label]) => {
    const keys = periods.filter((k) => k.startsWith(`${sport}:`)).sort((a, b) => (sport === "nfl" ? b.split(":")[1] - a.split(":")[1] : b.localeCompare(a)));
    const opts = keys.map((k) => `<option value="${k}"${current === k ? " selected" : ""}>${periodName(k)}</option>`).join("");
    return opts ? `<optgroup label="${label} ${sport === "nfl" ? "Weeks" : "Days"}">${opts}</optgroup>` : "";
  }).join("");
}
function typeOptions(types, current) {
  return MP_SPORTS.map(([sport, label]) => {
    const keys = types.filter((k) => k.startsWith(`${sport}:`)).sort();
    const opts = keys.map((k) => `<option value="${k}"${current === k ? " selected" : ""}>${k.slice(sport.length + 1)}</option>`).join("");
    return opts ? `<optgroup label="${label}">${opts}</optgroup>` : "";
  }).join("");
}
function recordLine(label, list) {
  const t = tallyResults(list);
  const pv = t.push + t.void;
  const tone = t.win + t.loss === 0 ? "" : t.units >= 0 ? " mp-up" : " mp-down";
  return `<div class="results-type-summary-row${tone}"><span>${label}</span><span>${t.win}-${t.loss}${pv ? `-${pv}` : ""}${t.winPct !== null ? ` (${t.winPct}%)` : ""}</span><span><b>${fmtUnits(t.units)}</b>${unitDollars() ? ` <small class="mp-units-too">${fmtUnitsOnly(t.units)}</small>` : ""}${t.pending ? ` <small class="muted-label">${t.pending} pending</small>` : ""}</span></div>`;
}
function renderSummary(list) {
  const picked = list.filter((p) => mpSelected.has(p.id));
  const use = picked.length ? picked : list;
  const lines = [recordLine(picked.length ? `${picked.length} Checked` : "All Shown", use)];
  if (mpView.sport === "all") {
    MP_SPORTS.map(([s]) => s).forEach((s) => {
      const part = use.filter((p) => sportOf(p) === s);
      if (part.length && part.length < use.length) lines.push(recordLine(s.toUpperCase(), part));
    });
  }
  const bulk = picked.length
    ? `<div class="mp-bulk"><span class="mp-bulk-label">${picked.length} Checked:</span>${["win", "loss", "push", "void"].map((r) => `<button type="button" class="results-clear-selection mp-bulk-result" data-result="${r}" title="Mark every checked play ${RESULT_LABELS[r]}">${RESULT_LABELS[r]}</button>`).join("")}<button type="button" class="results-clear-selection mp-bulk-result" data-result="auto" title="Drop hand-set results: the site grades these itself once the games are final">Auto Grade</button><button type="button" class="results-clear-selection mp-bulk-delete" id="mp-delete-checked">Delete Checked</button><button type="button" class="results-clear-selection" id="mp-clear">Uncheck All</button></div>`
    : `<div class="mp-bulk"><button type="button" class="results-clear-selection mp-bulk-delete" id="mp-delete-shown" title="Delete every play the filters above show">Delete All Shown (${list.length})</button></div>`;
  document.getElementById("mp-summary").innerHTML = list.length ? `<div class="results-type-summary mp-summary">${lines.join("")}</div>${bulk}` : "";
}
// A member's own price (a member, 2026-11-09: the site showed -130, Novig gave him +105): the pencil
// beside a price opens a box; what's typed there replaces the price and the record grades on it.
// `odds_site` keeps the price the site saved, shown in the hover.
let mpEditing = null; // the play whose price box is open
const americanText = (n) => (Number(n) > 0 ? `+${Number(n)}` : String(Number(n)));
function oddsCell(p) {
  const id = encodeURIComponent(p.id);
  if (!(mpHas(p.odds) && p.odds !== "")) return `<td class="num"><input type="text" class="mp-price" data-id="${id}" placeholder="Price" size="5" title="The price your book gave you for this stack"></td>`;
  if (mpEditing === p.id) return `<td class="num"><input type="text" class="mp-price mp-price-edit" data-id="${id}" value="${americanText(p.odds)}" size="5" title="Type the price you got (like +105 or -120), then Enter"></td>`;
  const mine = mpHas(p.odds_site) && Number(p.odds_site) !== Number(p.odds);
  const tip = mine ? `Your price (the site saved ${showOdds(p.odds_site)})` : "The price saved with the play";
  return `<td class="num mp-odds-cell"><span class="mp-odds${mine ? " mp-odds-mine" : ""}" title="${tip}">${showOdds(p.odds)}</span><button type="button" class="mp-edit-price" data-id="${id}" title="Change to the price you got">&#9998;</button></td>`;
}
// A column header that sorts the list (click again to flip it).
function sortHead(col, label, cls = "") {
  const on = mpSort.col === col;
  return `<th class="mp-sort${cls ? ` ${cls}` : ""}${on ? " mp-sort-on" : ""}" data-sort="${col}" title="Sort by ${label}">${label}${on ? (mpSort.dir === "asc" ? " &#9650;" : " &#9660;") : ""}</th>`;
}
function renderTable() {
  const list = shownPlays();
  renderSummary(list);
  const box = document.getElementById("mp-content");
  if (!allPlays().length) {
    box.innerHTML = `<div class="empty-state"><p>Nothing saved yet. Check the box beside a play on any page (NFL Game Previews, TD Data and Player Props; NBA Matchup Keys, Dunk Digest and Prop Research; NHL Game Previews, Shots, Goals, Points, Saves and Best Plays) and it shows up here.</p></div>`;
    return;
  }
  if (!list.length) {
    box.innerHTML = `<p class="no-data-note">No plays for this filter.</p>`;
    return;
  }
  const allOn = list.every((p) => mpSelected.has(p.id));
  const rows = list.map((p) => {
    const id = encodeURIComponent(p.id);
    const graded = p.result === "win" || p.result === "loss";
    const overrides = ["win", "loss", "push", "void"].map((r) => `<button type="button" class="result-override-btn${p.result === r && p.result_source === "manual" ? " active" : ""}" data-id="${id}" data-result="${r}">${RESULT_LABELS[r]}</button>`).join("");
    return `<tr class="result-row-${p.result || "pending"}${mpSelected.has(p.id) ? " result-row-selected" : ""}">
      <td><input type="checkbox" class="mp-select" data-id="${id}"${mpSelected.has(p.id) ? " checked" : ""} aria-label="Check this play"></td>
      <td><span class="mp-sport-tag">${sportOf(p).toUpperCase()}</span></td>
      <td>${periodName(periodOf(p))}</td>
      <td>${p.matchup || ""}</td>
      <td>${p.category}</td>
      <td><span class="mp-play">${mpLogo(p)}<span>${playText(p)}</span></span></td>
      ${oddsCell(p)}
      <td class="num">${graded ? fmtUnits(unitsForPlay(p)) : "--"}</td>
      <td><span class="pick-result pick-result-${p.result || "pending"}">${p.result ? RESULT_LABELS[p.result] : "Pending"}</span></td>
      <td class="result-override-group">${overrides}<button type="button" class="result-override-btn mp-remove" data-id="${id}" title="Remove this play">&times;</button></td>
    </tr>`;
  }).join("");
  box.innerHTML = `<div class="results-table-scroll"><table class="data-table results-table mp-table">
    <thead><tr><th><input type="checkbox" id="mp-select-all"${allOn ? " checked" : ""} aria-label="Check every play shown"></th>${sortHead("sport", "Sport")}${sortHead("when", "When")}${sortHead("game", "Game")}${sortHead("type", "Type")}${sortHead("play", "Play")}${sortHead("odds", "Odds", "num")}${sortHead("units", unitDollars() ? "Won / Lost" : "Units", "num")}${sortHead("result", "Result")}<th>Set Result</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}
function render() {
  renderControls();
  renderTable();
  const modal = document.getElementById("export-modal");
  if (modal && !modal.hidden) refreshExport();
}
window.render = render; // sync.js redraws after another device's change

// ---- Photo Export (the Possible Plays card, every sport) ----
let exportShowResults = false;
let exportCols = 0; // 0 = auto
const exportOrder = (p) => `${MP_SPORTS.findIndex(([s]) => s === sportOf(p))}|${p.category}`;
function exportList() {
  const list = shownPlays();
  const picked = list.filter((p) => mpSelected.has(p.id));
  return picked.length ? picked : list;
}
function exportTitleText(list) {
  const sports = new Set(list.map(sportOf));
  const periods = new Set(list.map(periodOf));
  const when = periods.size === 1 ? periodName([...periods][0]) : "";
  const sport = sports.size === 1 ? [...sports][0].toUpperCase() : "";
  return [sport, when, "Plays"].filter(Boolean).join(" · ");
}
function exportRow(p) {
  const units = !exportShowResults ? "" : p.result === "win" || p.result === "loss" ? `<span class="pe-units">${fmtUnits(unitsForPlay(p))}</span>` : `<span class="pe-units pe-units-muted">${p.result ? RESULT_LABELS[p.result] : "Pending"}</span>`;
  return `<div class="pe-row${exportShowResults ? ` pe-row-${p.result || "pending"}` : ""}">
    <span class="pe-logo">${mpLogo(p)}</span><span class="pe-play">${playText(p)}</span>
    <span class="pe-odds">${mpHas(p.odds) && p.odds !== "" ? showOdds(p.odds) : "--"}</span>${units}
  </div>`;
}
function renderExportCard() {
  const list = exportList();
  if (!list.length) return `<p class="no-data-note">No plays to show.</p>`;
  const multiSport = new Set(list.map(sportOf)).size > 1;
  const groups = [...new Set(list.map(exportOrder))].sort();
  const autoCols = (n) => (n <= 14 ? 1 : n <= 32 ? 2 : n <= 60 ? 3 : 4);
  const cols = exportCols || autoCols(list.length + groups.length * 1.5);
  const body = groups.map((key) => {
    const rows = list.filter((p) => exportOrder(p) === key);
    const head = `${multiSport ? `${sportOf(rows[0]).toUpperCase()} · ` : ""}${rows[0].category}`;
    return `<div class="pe-group-head"><span>${head}</span><span class="pe-count">${rows.length}</span></div>${rows.map(exportRow).join("")}`;
  }).join("");
  const colWidth = (list.some((p) => playText(p).length > 20) ? 300 : 250) + (exportShowResults ? 62 : 0);
  const width = Math.max(cols * colWidth + (cols - 1) * 14 + 28, exportShowResults ? 440 : 0);
  let total = `<span class="pe-total">${list.length} plays</span>`;
  if (exportShowResults) {
    const t = tallyResults(list);
    const pv = t.push + t.void;
    const tone = t.win + t.loss === 0 ? "" : t.units >= 0 ? " pe-record-up" : " pe-record-down";
    total = `<span class="pe-record${tone}">${t.win}-${t.loss}${pv ? `-${pv}` : ""}<b>${fmtUnits(t.units)}</b></span>${t.pending ? `<span class="pe-total">${t.pending} pending</span>` : ""}`;
  }
  return `<div id="plays-export-card" class="pe-card" style="width:${width}px">
    <div class="pe-head"><span class="brand-mark">GMG</span><span class="pe-title">${exportTitleText(list)}</span>${total}</div>
    <div class="pe-body" style="column-count:${cols}">${body}</div>
  </div>`;
}
function refreshExport() {
  const n = exportList().length;
  const checked = shownPlays().some((p) => mpSelected.has(p.id));
  const colButtons = [0, 1, 2, 3, 4].map((c) => `<button type="button" class="quick-select-week-btn pe-col-btn${c === exportCols ? " active" : ""}" data-cols="${c}">${c || "Auto"}</button>`).join("");
  document.getElementById("export-modal-content").innerHTML = `<h2 class="modal-title">&#128247; Photo export</h2>
    <p class="muted-label">${checked ? `The ${n} plays you checked.` : `Every play shown (${n}). Check rows in the list to picture just those.`}</p>
    <div class="pe-controls">
      <div class="pe-control-row"><label class="pe-check"><input type="checkbox" id="pe-show-results"${exportShowResults ? " checked" : ""}> Show results (wins, losses, units)</label></div>
      <div class="pe-control-row"><span class="quick-select-label">Columns:</span>${colButtons}
        <button type="button" id="pe-save-btn" class="wheel-spin-btn pe-save-btn">Save image</button></div>
    </div>
    <div class="pe-preview">${renderExportCard()}</div>`;
}
function openExport() {
  if (!document.getElementById("export-modal")) {
    const overlay = document.createElement("div");
    overlay.id = "export-modal";
    overlay.className = "modal-overlay";
    overlay.innerHTML = `<div class="modal-box"><button type="button" class="modal-close" aria-label="Close">&times;</button><div id="export-modal-content"></div></div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay || e.target.closest(".modal-close")) overlay.hidden = true;
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") overlay.hidden = true;
    });
  }
  exportShowResults = exportList().some((p) => p.result);
  refreshExport();
  document.getElementById("export-modal").hidden = false;
}
async function saveImage() {
  const btn = document.getElementById("pe-save-btn");
  const card = document.getElementById("plays-export-card");
  if (!card) return;
  btn.disabled = true;
  btn.textContent = "Saving...";
  let label = "Saved";
  try {
    if (!window.htmlToImage) {
      await new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js";
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
    }
    const url = await window.htmlToImage.toPng(card, {
      pixelRatio: 2,
      backgroundColor: getComputedStyle(document.body).backgroundColor,
      fontEmbedCSS: await summaryFontCSS(),
      includeQueryParams: true,
      width: card.offsetWidth,
      height: card.offsetHeight,
    });
    const a = document.createElement("a");
    a.href = url;
    a.download = `gmg-${exportTitleText(exportList()).toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
    a.click();
  } catch (e) {
    label = "Couldn't save -- screenshot instead";
  }
  const again = document.getElementById("pe-save-btn");
  if (!again) return;
  again.textContent = label;
  setTimeout(() => {
    const b = document.getElementById("pe-save-btn");
    if (b) {
      b.disabled = false;
      b.textContent = "Save image";
    }
  }, 2500);
}

// ---- Parlay Wheel: pick the plays, then spin (parlay-wheel.js) ----
// Opens on every pending play (or the rows checked in the list); narrow it
// by sport, week / day and type, uncheck single plays, then pick the legs.
const wheelPick = { sports: new Set(), when: "all", types: null, pending: true, off: new Set() };
const wheelGameKey = (p) => `${periodOf(p)}|${p.matchup || p.id}`;
const WHEEL_LOOK = {
  gameKey: wheelGameKey,
  text: (p) => playText(p),
  // A slice has little room: "C. Makar Goal", "N. Kucherov O2.5 SOG".
  short: (p) => playText(p).replace(/ anytime goal$/i, " Goal").replace(/ Over (\d)/, " O$1").replace(/ Under (\d)/, " U$1"),
  logo(p) {
    if (!p.team) return "";
    if (sportOf(p) === "nfl") return teamLogoUrl(p.team);
    if (p.logo) return p.logo;
    const t = sportOf(p) === "nhl" && NHL && NHL.teams[p.team];
    return (t && t.logo) || "";
  },
  color(p) {
    if (!p.team) return "";
    if (sportOf(p) === "nfl") return `rgb(${teamAccentRgb(p.team).join(",")})`;
    if (p.color) return p.color;
    const t = sportOf(p) === "nhl" && NHL && NHL.teams[p.team];
    return t && t.color ? `#${t.color}` : "";
  },
  onRestart: () => renderWheelPicker(),
};
function wheelCandidates() {
  return sortPlays(allPlays()
    .filter((p) => !wheelPick.pending || !p.result)
    .filter((p) => !wheelPick.sports.size || wheelPick.sports.has(sportOf(p)))
    .filter((p) => wheelPick.when === "all" || periodOf(p) === wheelPick.when));
}
function wheelChosen() {
  return wheelCandidates().filter((p) => (!wheelPick.types || wheelPick.types.has(`${sportOf(p)}:${p.category}`)) && !wheelPick.off.has(p.id));
}
function openWheelPicker() {
  const checked = shownPlays().filter((p) => mpSelected.has(p.id));
  wheelPick.sports = new Set();
  wheelPick.when = "all";
  wheelPick.types = null;
  wheelPick.pending = !checked.length || checked.every((p) => !p.result);
  wheelPick.off = new Set(checked.length ? allPlays().filter((p) => !mpSelected.has(p.id)).map((p) => p.id) : []);
  renderWheelPicker();
}
function renderWheelPicker() {
  const base = allPlays().filter((p) => !wheelPick.pending || !p.result);
  const sports = MP_SPORTS.filter(([s]) => base.some((p) => sportOf(p) === s));
  const sportChips = sports.length > 1 ? sports.map(([s, label]) => `<button type="button" class="quick-select-week-btn wp-sport${!wheelPick.sports.size || wheelPick.sports.has(s) ? " active" : ""}" data-sport="${s}">${label}</button>`).join("") : "";
  const inSports = base.filter((p) => !wheelPick.sports.size || wheelPick.sports.has(sportOf(p)));
  const periods = [...new Set(inSports.map(periodOf))];
  if (wheelPick.when !== "all" && !periods.includes(wheelPick.when)) wheelPick.when = "all";
  const cands = wheelCandidates();
  const types = [...new Set(cands.map((p) => `${sportOf(p)}:${p.category}`))].sort();
  const multiSport = new Set(cands.map(sportOf)).size > 1;
  const typeChips = types.length > 1 ? types.map((k) => {
    const on = !wheelPick.types || wheelPick.types.has(k);
    const [s, name] = [k.split(":")[0], k.slice(k.indexOf(":") + 1)];
    return `<button type="button" class="quick-select-week-btn wp-type${on ? " active" : ""}" data-type="${encodeURIComponent(k)}">${multiSport ? `${s.toUpperCase()} ` : ""}${name}</button>`;
  }).join("") : "";
  const shown = cands.filter((p) => !wheelPick.types || wheelPick.types.has(`${sportOf(p)}:${p.category}`));
  const games = [...new Set(shown.map(wheelGameKey))];
  const list = games.map((g) => {
    const rows = shown.filter((p) => wheelGameKey(p) === g);
    const head = `${multiSport ? `${sportOf(rows[0]).toUpperCase()} · ` : ""}${periodName(periodOf(rows[0]))} · ${rows[0].matchup || ""}`;
    return `<div class="wp-game">${head}</div>${rows.map((p) => `<label class="wp-row">
      <input type="checkbox" class="wp-play" data-id="${encodeURIComponent(p.id)}"${wheelPick.off.has(p.id) ? "" : " checked"}>
      <span class="mp-play">${mpLogo(p)}<span>${playText(p)}</span></span>
      <span class="muted-label">${p.category}</span>
      <span class="wp-odds">${mpHas(p.odds) && p.odds !== "" ? showOdds(p.odds) : "--"}</span></label>`).join("")}`;
  }).join("");
  const chosen = wheelChosen();
  const nGames = new Set(chosen.map(wheelGameKey)).size;
  const scroll = (document.querySelector(".wp-list") || {}).scrollTop || 0; // keep the list where it was
  showWheelModal(`<div class="wp-picker">
    <h3>&#127920; Parlay Wheel</h3>
    <p class="muted-label">Pick the plays that go on your wheel.</p>
    <div class="wp-filters">
      ${sportChips ? `<div class="wp-filter"><span class="quick-select-label">Sport:</span>${sportChips}</div>` : ""}
      <div class="wp-filter">
        <label class="results-week-label">When <select id="wp-when"><option value="all"${wheelPick.when === "all" ? " selected" : ""}>Everything</option>${periodOptions(periods, wheelPick.when)}</select></label>
        <label class="pe-check"><input type="checkbox" id="wp-pending"${wheelPick.pending ? " checked" : ""}> Pending Plays Only</label>
      </div>
      ${typeChips ? `<div class="wp-filter"><span class="quick-select-label">Type:</span>${typeChips}</div>` : ""}
    </div>
    <div class="wp-bulk"><button type="button" class="results-clear-selection" id="wp-all">Check All</button><button type="button" class="results-clear-selection" id="wp-none">Uncheck All</button></div>
    <div class="wp-list">${list || `<p class="no-data-note">No plays for this filter.${wheelPick.pending ? " Uncheck Pending Plays Only to use graded ones." : ""}</p>`}</div>
    <div class="wp-foot"><span><b>${chosen.length}</b> plays &middot; <b>${nGames}</b> games</span>
      <button type="button" id="wp-next" class="wheel-spin-btn"${chosen.length ? "" : " disabled"}>Pick Legs &rarr;</button></div>
  </div>`);
  document.querySelector(".wp-list").scrollTop = scroll;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".wp-picker")) return;
  const sport = e.target.closest(".wp-sport");
  if (sport) {
    // Every sport is on to start: the first click keeps just that one.
    const s = sport.dataset.sport;
    if (!wheelPick.sports.size) wheelPick.sports.add(s);
    else if (wheelPick.sports.has(s)) wheelPick.sports.delete(s);
    else wheelPick.sports.add(s);
    wheelPick.types = null;
    return renderWheelPicker();
  }
  const type = e.target.closest(".wp-type");
  if (type) {
    const all = [...new Set(wheelCandidates().map((p) => `${sportOf(p)}:${p.category}`))];
    const k = decodeURIComponent(type.dataset.type);
    wheelPick.types = wheelPick.types || new Set(all);
    if (wheelPick.types.has(k)) wheelPick.types.delete(k);
    else wheelPick.types.add(k);
    if (all.every((t) => wheelPick.types.has(t))) wheelPick.types = null;
    return renderWheelPicker();
  }
  if (e.target.closest("#wp-all, #wp-none")) {
    const ids = [...document.querySelectorAll(".wp-play")].map((b) => decodeURIComponent(b.dataset.id));
    ids.forEach((id) => (e.target.closest("#wp-all") ? wheelPick.off.delete(id) : wheelPick.off.add(id)));
    return renderWheelPicker();
  }
  if (e.target.closest("#wp-next")) return openParlayWheel(wheelChosen(), WHEEL_LOOK);
});
document.addEventListener("change", (e) => {
  if (!e.target.closest(".wp-picker")) return;
  if (e.target.id === "wp-when") wheelPick.when = e.target.value;
  else if (e.target.id === "wp-pending") wheelPick.pending = e.target.checked;
  else if (e.target.classList.contains("wp-play")) {
    const id = decodeURIComponent(e.target.dataset.id);
    if (e.target.checked) wheelPick.off.delete(id);
    else wheelPick.off.add(id);
  } else return;
  renderWheelPicker();
});

// ---- events ----
const playById = (encoded) => allPlays().find((p) => p.id === decodeURIComponent(encoded));
document.addEventListener("click", (e) => {
  const sport = e.target.closest(".mp-sport");
  if (sport) {
    mpView.sport = sport.dataset.sport;
    return render();
  }
  if (e.target.closest("#photo-export-btn")) return openExport();
  if (e.target.closest("#mp-wheel-btn")) return openWheelPicker();
  if (e.target.closest("#mp-unit-btn")) return window.GMGSettings?.open("units");
  const head = e.target.closest(".mp-sort");
  if (head) {
    const col = head.dataset.sort;
    mpSort.dir = mpSort.col === col ? (mpSort.dir === "asc" ? "desc" : "asc") : MP_SORT_FIRST_DIR[col] || "asc";
    mpSort.col = col;
    return renderTable();
  }
  if (e.target.closest("#pe-save-btn")) return saveImage();
  const col = e.target.closest(".pe-col-btn");
  if (col) {
    exportCols = Number(col.dataset.cols);
    return refreshExport();
  }
  const bulkResult = e.target.closest(".mp-bulk-result");
  if (bulkResult) {
    const ids = new Set(shownPlays().filter((p) => mpSelected.has(p.id)).map((p) => p.id));
    if (ids.size) setResults(ids, bulkResult.dataset.result);
    return render();
  }
  if (e.target.closest("#mp-delete-checked") || e.target.closest("#mp-delete-shown")) {
    const checked = !!e.target.closest("#mp-delete-checked");
    const list = shownPlays().filter((p) => !checked || mpSelected.has(p.id));
    if (list.length && confirm(`Delete ${list.length === 1 ? "this play" : `these ${list.length} plays`}${checked ? "" : " (every play shown)"}? This can't be undone.`)) deletePlays(new Set(list.map((p) => p.id)));
    return render();
  }
  if (e.target.closest("#mp-clear")) {
    mpSelected.clear();
    return renderTable();
  }
  const edit = e.target.closest(".mp-edit-price");
  if (edit) {
    mpEditing = decodeURIComponent(edit.dataset.id);
    renderTable();
    const box = document.querySelector(".mp-price-edit");
    if (box) { box.focus(); box.select(); }
    return;
  }
  const remove = e.target.closest(".mp-remove");
  if (remove) {
    const p = playById(remove.dataset.id);
    if (p && confirm(`Remove "${playText(p)}" from your plays?`)) removePlay(p);
    return render();
  }
  const override = e.target.closest(".result-override-btn");
  if (override) {
    const p = playById(override.dataset.id);
    if (p) setResult(p, override.dataset.result);
    return render();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "mp-when") {
    mpView.when = e.target.value;
    return render();
  }
  if (e.target.id === "mp-type") {
    mpView.type = e.target.value;
    return render();
  }
  if (e.target.id === "pe-show-results") {
    exportShowResults = e.target.checked;
    return refreshExport();
  }
  if (e.target.id === "mp-select-all") {
    shownPlays().forEach((p) => (e.target.checked ? mpSelected.add(p.id) : mpSelected.delete(p.id)));
    return renderTable();
  }
  const box = e.target.closest(".mp-select");
  if (box) {
    const id = decodeURIComponent(box.dataset.id);
    if (box.checked) mpSelected.add(id);
    else mpSelected.delete(id);
    return renderTable();
  }
  const price = e.target.closest(".mp-price");
  if (price) {
    const p = playById(price.dataset.id);
    const n = readPrice(price.value);
    // the site's price is kept once, the first time the member changes it
    if (p && n !== null) updatePlay(p, (x) => ({ ...x, odds: n, ...(mpHas(x.odds) && x.odds !== "" && !mpHas(x.odds_site) ? { odds_site: x.odds } : {}) }));
    mpEditing = null;
    return render();
  }
});

// Draw from what's saved right away, then grade and draw again.
render();
Promise.all([
  getJson("data.json").then((data) => {
    if (!data) return;
    DATA = data;
    regradeAllPossiblePlays(DATA);
  }),
  loadNhlForGrading(),
  loadNbaForGrading(),
]).then(render);
