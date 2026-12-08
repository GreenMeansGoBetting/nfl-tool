// ---- GMG NFL Suite: Slate Standouts ----
// Members, 2026-11-29: "Slate standouts like NBA but for the NFL". The NBA page's front door (nba/standouts.js:
// every mismatch on the slate in one place, by category, Standouts toward more beside Tough Spots toward less),
// built on the NFL's own numbers. Two kinds of rows, both reading BOTH sides (CLAUDE.md):
//   Team rows   -- the offense's number and what the other defense allows of the same thing (DATA.team_stats,
//                  real counts), z-scored across the league and called by common.js matchupCall. Sacks and
//                  Turnovers read from the defense's side (its sacks / takeaways vs what the offense gives up).
//                  Pace & Total are game rows: both teams pointing the same way.
//   Player rows -- players at his position against this week's defense compared with their own averages
//                  (each game minus that player's other games, leave-one-out; a game he left early doesn't count),
//                  and how often they beat it. He must do the thing himself (SS_STATS floor), a starter, not Out.
// Stacked = a player spot and a team spot of the same category in the same game, pointing the same way (parts
// shown, never blended). Numbers, not picks: no projections, no record.

const ssView = { cat: "all", open: "", byGame: (() => {
  try {
    return localStorage.getItem("nfl-tool.nss-bygame.v1") === "1";
  } catch (e) {
    return false; // localStorage unavailable -- By Category
  }
})() };
let ssLast = null; // the week drawn last (its rows, for a tile's click)

const SS_CATS = [
  ["passing", "Passing"], ["rushing", "Rushing"], ["receiving", "Receiving"], ["scoring", "Points & TDs"],
  ["sacks", "Sacks"], ["turnovers", "Turnovers"], ["pace", "Pace & Total"],
];
const SS_SHORT = { passing: "Passing", rushing: "Rushing", receiving: "Receiving", scoring: "Points / TDs", sacks: "Sacks", turnovers: "Turnovers", pace: "Pace / Total" };

// ---- team rows ----
// [category, label, the offense's key, the defense's key, unit, decimals, whose row]: both keys count the SAME
// thing (more = more of it). "def" rows belong to the defense (its sacks, its takeaways); the rest to the offense.
const SS_TEAM_KEYS = [
  ["passing", "Pass Yards", "pass_yards_per_g", "pass_yards_allowed_per_g", "/ G", 1],
  ["passing", "Yards Per Pass", "yards_per_att", "yards_per_att_allowed", "/ Att", 2],
  ["passing", "Explosive Passes", "explosive_pass_rate", "explosive_pass_rate_allowed", "%", 1],
  ["rushing", "Rush Yards", "rush_yards_per_g", "rush_yards_allowed_per_g", "/ G", 1],
  ["rushing", "Yards Per Carry", "yards_per_carry", "yards_per_carry_allowed", "/ Car", 2],
  ["rushing", "Explosive Runs", "explosive_rush_rate", "explosive_rush_rate_allowed", "%", 1],
  ["receiving", "WR Rec Yards", "pos:WR", "rec_yards_allowed_wr_per_g", "/ G", 1],
  ["receiving", "TE Rec Yards", "pos:TE", "rec_yards_allowed_te_per_g", "/ G", 1],
  ["receiving", "RB Rec Yards", "pos:RB", "rec_yards_allowed_rb_per_g", "/ G", 1],
  ["scoring", "Points", "points_for_per_g", "points_against_per_g", "/ G", 1],
  ["scoring", "Touchdowns", "total_td_per_g", "total_td_allowed_per_g", "/ G", 2],
  ["scoring", "Red Zone TD %", "rz_td_rate", "rz_td_rate_allowed", "%", 1],
  ["sacks", "Sacks", "sacks_allowed_per_g", "sacks_made_per_g", "/ G", 2, "def"],
  ["turnovers", "Takeaways", "turnovers_per_g", "takeaways_per_g", "/ G", 2, "def"],
  ["turnovers", "Interceptions", "int_thrown_per_g", "int_made_per_g", "/ G", 2, "def"],
];
// One side this far from the league (z 1.0, about the top or bottom 5 of 32) and the other side leaning the same
// way (matchupCall with no room the other way): 0.8 / 0.3 flagged about 150 team spots a week, a wall, not a front door.
const SS_TEAM_Z = 1.0;
const SS_TEAM_CONTRA = 0;
const SS_PACE_Z = 0.7; // Pace & Total: BOTH teams this far the same way (two sides already)

// ---- player rows ----
// [category, key, positions, the number from a weekly log row, the least he must average to get a row (floor),
// the least a player must average to count in a defense's sample (sample: a fill-in QB at 147 yards a game ran
// +93 against TEN and carried the whole QB number), how far over / under their own average a position must run
// against the defense, label]
const SS_STATS = [
  { cat: "passing", key: "pass", pos: ["QB"], get: (g) => g.pass_yards || 0, floor: 180, sample: 170, gap: 25, label: "Pass Yds" },
  { cat: "rushing", key: "rush", pos: ["RB"], get: (g) => g.rush_yards || 0, floor: 45, sample: 25, gap: 12, label: "Rush Yds" },
  { cat: "receiving", key: "recwr", pos: ["WR"], get: (g) => g.rec_yards || 0, floor: 45, sample: 25, gap: 12, label: "Rec Yds" },
  { cat: "receiving", key: "recte", pos: ["TE"], get: (g) => g.rec_yards || 0, floor: 30, sample: 15, gap: 10, label: "Rec Yds" },
];
const SS_MIN_N = { pass: 5, rush: 8, recwr: 10, recte: 7 }; // player-games against that defense before a row can show
const SS_HIT_HI = 0.55;
const SS_HIT_LO = 0.45;
const SS_MIN_GAMES = 3; // his own games before he counts (never off one fill-in game)

const ssEsc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ssRgb = (t) => teamAccentRgb(t).map(Math.round).join(",");
const ssOrd = (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th"}`;
const ssArrow = (side) => (side === "more" ? "&#9650;" : "&#9660;");
const ssFmt = (v, d) => (v === null || v === undefined ? "--" : Number(v).toFixed(d));
const ssPct = (key) => /rate$|rate_allowed$/.test(key);

// Each player's position (his snaps' position, else player_stats) and his team's finished games by week.
let SS_POS = null;
function ssPositions() {
  if (SS_POS) return SS_POS;
  SS_POS = {};
  Object.entries(DATA.player_stats || {}).forEach(([team, list]) => (list || []).forEach((p) => ((SS_POS[team] ||= {})[normName(p.name)] = p.position === "FB" ? "RB" : p.position)));
  Object.entries(DATA.player_snaps || {}).forEach(([team, byName]) => Object.entries(byName || {}).forEach(([name, s]) => {
    if (s && s.pos) (SS_POS[team] ||= {})[normName(name)] = s.pos === "FB" ? "RB" : s.pos;
  }));
  return SS_POS;
}
const ssPosOf = (team, name) => (ssPositions()[team] || {})[normName(name)] || null;
const ssFinal = (g) => g.away_score !== null && g.away_score !== undefined && g.home_score !== null && g.home_score !== undefined;
// The weeks a team played, before `week`.
function ssTeamWeeks(team, week) {
  return (DATA.schedule || []).filter((g) => ssFinal(g) && g.week < week && (g.away === team || g.home === team)).map((g) => g.week);
}
// A game he left early (or barely played) doesn't count: snaps under 60% of his usual share that week.
function ssFullGames(team, name, logs) {
  const w = (((DATA.player_snaps || {})[team] || {})[name] || {}).w || {};
  const shares = Object.values(w).filter((x) => x > 0).sort((a, b) => a - b);
  const usual = shares.length ? shares[Math.floor(shares.length / 2)] : null;
  return logs.filter((g) => usual === null || w[g.week] === undefined || w[g.week] >= usual * 0.6);
}

// What an offense gets from one position a game (the receiving team rows), weeks before `week`.
function ssPosPerGame(team, pos, week) {
  const weeks = new Set(ssTeamWeeks(team, week));
  if (!weeks.size) return null;
  let total = 0;
  Object.entries((DATA.player_game_logs || {})[team] || {}).forEach(([name, logs]) => {
    if (ssPosOf(team, name) !== pos) return;
    (logs || []).forEach((g) => { if (weeks.has(g.week)) total += g.rec_yards || 0; });
  });
  return total / weeks.size;
}

// Every team's value of one key: {team: value}. "pos:WR" keys are counted from the logs.
function ssValues(key, week) {
  const out = {};
  teamsWithGames().forEach((t) => {
    const v = key.startsWith("pos:") ? ssPosPerGame(t, key.slice(4), week) : (DATA.team_stats[t] || {})[key];
    out[t] = v === undefined ? null : v;
  });
  return out;
}
// z (more = more of the thing) and the rank of 32: 1 = the most (`most`) or the fewest.
function ssStand(values, team, most) {
  const pool = Object.values(values).filter((v) => v !== null);
  const v = values[team];
  if (v === null || v === undefined) return null;
  const z = zScore(v, pool, false);
  const rank = 1 + pool.filter((x) => (most ? x > v + 1e-9 : x < v - 1e-9)).length;
  return { v, z, rank, of: pool.length };
}

function ssTeamRows(games, week) {
  const cache = {};
  const vals = (key) => (cache[key] ||= ssValues(key, week));
  const rows = [];
  games.forEach((g) => {
    [[g.away, g.home], [g.home, g.away]].forEach(([off, def]) => {
      SS_TEAM_KEYS.forEach(([cat, label, offKey, defKey, unit, dec, owner]) => {
        // the producer is ranked "most = 1st", the side that gives it up "fewest = 1st"
        const o = ssStand(vals(offKey), off, owner !== "def");
        const d = ssStand(vals(defKey), def, owner === "def");
        if (!o || !d || o.z === null || d.z === null) return;
        const call = matchupCall(o.z, d.z, SS_TEAM_Z, SS_TEAM_CONTRA);
        if (!call.dir) return;
        const side = call.dir > 0 ? "more" : "less";
        const team = owner === "def" ? def : off;
        rows.push({ kind: "team", cat, side, game: g, team, opp: owner === "def" ? off : def, role: owner === "def" ? "Defense" : "Offense",
          label, unit, dec, offKey, defKey, o, d, owner, score: Math.abs(call.edge) });
      });
    });
    // Pace & Total: both teams the same way
    const plays = ssValues("off_plays_per_g", week);
    const [a, h] = [ssStand(plays, g.away, true), ssStand(plays, g.home, true)];
    if (a && h && a.z !== null && h.z !== null) {
      if (a.z >= SS_PACE_Z && h.z >= SS_PACE_Z) rows.push({ kind: "game", cat: "pace", side: "more", game: g, label: "Both Run A Lot Of Plays", key: "off_plays_per_g", a, h, dec: 1, score: (a.z + h.z) / 2 });
      if (a.z <= -SS_PACE_Z && h.z <= -SS_PACE_Z) rows.push({ kind: "game", cat: "pace", side: "less", game: g, label: "Both Run Few Plays", key: "off_plays_per_g", a, h, dec: 1, score: -(a.z + h.z) / 2 });
    }
    const pts = rows.filter((r) => r.game === g && r.kind === "team" && r.cat === "scoring" && r.offKey === "points_for_per_g");
    const ways = [g.away, g.home].map((t) => (pts.find((r) => r.team === t) || {}).side);
    if (ways[0] && ways[0] === ways[1]) {
      const [ra, rh] = [g.away, g.home].map((t) => pts.find((r) => r.team === t));
      rows.push({ kind: "game", cat: "pace", side: ways[0], game: g, label: ways[0] === "more" ? "Both Offenses Have The Edge" : "Both Defenses Have The Edge", key: "points", ra, rh, score: (ra.score + rh.score) / 2 });
    }
  });
  // one row per team, category and direction: the strongest; the others in its hover
  const best = new Map();
  rows.forEach((r) => {
    if (r.kind !== "team") return;
    const k = `${r.game.game_id}|${r.team}|${r.cat}|${r.side}`;
    const cur = best.get(k);
    if (!cur) best.set(k, { ...r, also: [] });
    else if (r.score > cur.score) best.set(k, { ...r, also: [...cur.also, cur.label] });
    else cur.also.push(r.label);
  });
  return [...best.values(), ...rows.filter((r) => r.kind === "game")];
}

// ---- player rows: players at his position vs this defense, over their own averages ----
// {defense: {stat key: {n, avg, over, rows: [{team, name, week, v, others, diff}]}}} from weeks before `week`.
function ssStick(week) {
  const out = {};
  Object.entries(DATA.player_game_logs || {}).forEach(([team, byName]) => Object.entries(byName || {}).forEach(([name, all]) => {
    const pos = ssPosOf(team, name);
    const stats = SS_STATS.filter((s) => s.pos.includes(pos));
    if (!stats.length) return;
    const logs = ssFullGames(team, name, (all || []).filter((g) => g.week < week));
    if (logs.length < SS_MIN_GAMES) return;
    stats.forEach((s) => {
      const total = logs.reduce((sum, g) => sum + s.get(g), 0);
      logs.forEach((g) => {
        const v = s.get(g);
        const others = (total - v) / (logs.length - 1);
        if (others < s.sample) return; // not a real role at it
        const cell = ((out[g.opp] ||= {})[s.key] ||= { n: 0, sum: 0, over: 0, rows: [] });
        cell.n += 1;
        cell.sum += v - others;
        if (v > others) cell.over += 1;
        cell.rows.push({ team, name, week: g.week, v, others, diff: v - others });
      });
    });
  }));
  Object.values(out).forEach((byStat) => Object.values(byStat).forEach((c) => {
    c.avg = c.sum / c.n;
    c.hit = c.over / c.n;
  }));
  return out;
}
// The defense's rank on one stat, of the defenses with enough games: 32nd = gives up the most over average (red).
function ssDefRank(stick, key, def) {
  const vals = Object.entries(stick).map(([d, bs]) => [d, bs[key]]).filter(([, c]) => c && c.n >= SS_MIN_N[key]);
  const mine = vals.find(([d]) => d === def);
  return mine ? { rank: 1 + vals.filter(([, c]) => c.avg < mine[1].avg).length, of: vals.length } : null;
}
function ssPlayerRows(games, week, stick) {
  const rows = [];
  games.forEach((g) => {
    [[g.away, g.home], [g.home, g.away]].forEach(([team, def]) => {
      const played = ssTeamWeeks(team, week).length;
      const qb = typeof currentStarterQb === "function" ? currentStarterQb(team, week) : null;
      Object.entries((DATA.player_game_logs || {})[team] || {}).forEach(([name, all]) => {
        const pos = ssPosOf(team, name);
        const logs = (all || []).filter((x) => x.week < week);
        if (logs.length < Math.max(SS_MIN_GAMES, played / 2) || lineupOutOn(team, name, week)) return;
        if (pos === "QB" && qb && normName(qb) !== normName(name)) return; // the starter only
        SS_STATS.filter((s) => s.pos.includes(pos)).forEach((s) => {
          const self = logs.reduce((sum, x) => sum + s.get(x), 0) / logs.length;
          if (self < s.floor) return;
          const c = (stick[def] || {})[s.key];
          if (!c || c.n < SS_MIN_N[s.key]) return;
          const more = c.avg >= s.gap && c.hit >= SS_HIT_HI;
          const less = c.avg <= -s.gap && c.hit <= SS_HIT_LO;
          if (!more && !less) return;
          rows.push({ kind: "player", cat: s.cat, side: more ? "more" : "less", game: g, team, opp: def, name, pos, s, c, self,
            rank: ssDefRank(stick, s.key, def), score: Math.abs(c.avg) / s.gap });
        });
      });
    });
  });
  return rows;
}

// ---- drawing ----
const ssKey = (r) => `${r.team}|${r.name}|${r.s.key}|${r.game.game_id}`;
const ssTeamName = (t) => TEAM_NAMES[t] || t;
const ssLogoBox = (t, cls = "") => `<span class="nss-logo ${cls}" style="--team:${ssRgb(t)}" title="${ssEsc(ssTeamName(t))}: open this game in Game Previews">${teamLogoMini(t, cls.includes("lg") ? 32 : 20)}</span>`;
function ssHeadshotUrl(team, name) {
  const byTeam = (DATA.player_headshots || {})[team] || {};
  const hit = Object.entries(byTeam).find(([n]) => normName(n) === normName(name));
  return hit ? hit[1] : null;
}
const ssFace = (r, cls = "") => {
  const url = ssHeadshotUrl(r.team, r.name);
  return `<span class="nss-face ${cls}" style="--team:${ssRgb(r.team)}">${url ? `<img src="${url}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : `<b>${r.pos}</b>`}</span>`;
};
const ssTime = (g) => {
  const day = g.date ? new Date(`${g.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }) : "";
  return `${day} ${typeof gmgGameTime === "function" ? gmgGameTime(g) : g.time || ""}`.trim();
};
// How far past its own cut a spot is (players: the position's +/- over the cut, 1 = right at it; teams: the
// two sides' z). Only orders the headliners and shades the category chips.
const ssStrength = (r) => (r.kind === "player" ? (r.score - 1) / 1.4 : (r.score - SS_TEAM_Z * 0.6) / 1.1);
const SS_SCALE = [[135, 0.62], [122, 0.44], [88, 0.36], [58, 0.34], [42, 0.36], [26, 0.42], [12, 0.5], [0, 0.64]];
function ssDirStyle(r) {
  const s = ssStrength(r);
  const step = r.side === "more" ? (s > 0.6 ? 0 : s > 0.3 ? 1 : 2) : (s > 0.6 ? 7 : s > 0.3 ? 6 : 5);
  const [hue, fill] = SS_SCALE[step];
  return `background:${scaleHsla(hue, 78, 44, fill)}`;
}
const ssStep = (share) => {
  const [hue, fill] = SS_SCALE[Math.min(7, Math.max(0, Math.floor((1 - share) * 8)))];
  return `background:${scaleHsla(hue, 78, 44, fill)}`;
};
const ssTile = (inner, style = "", tip = "", extra = "") => `<td><div class="od-tile nss-tile${extra}"${style} title="${ssEsc(tip)}">${inner}</div></td>`;

function ssPlayerTiles(r) {
  const { c, rank, s, self } = r;
  const sign = (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`;
  const who = Object.entries(c.rows.reduce((m, x) => ((m[x.name] = (m[x.name] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, k]) => `${n} (${k})`).join(", ");
  return ssTile(`<b>${self.toFixed(1)}</b><small>His ${s.label} / G</small>`, "", `${r.name}: ${self.toFixed(1)} ${s.label.toLowerCase()} a game this season`)
    + ssTile(`<b>${sign(c.avg)}</b><small>${r.pos}s vs ${r.opp}</small>`, rank ? rankScaleStyle(rank.rank, rank.of) : "",
      `${r.pos}s vs ${r.opp}: ${sign(c.avg)} ${s.label.toLowerCase()} over their own average, ${c.n} games${rank ? ` · ${ssOrd(rank.rank)} of ${rank.of} defenses (32nd = gives up the most)` : ""} · ${who} · click for every game`, ` nss-click" data-dd="${ssEsc(ssKey(r))}`)
    + ssTile(`<b>${c.over}/${c.n}</b><small>Beat Avg</small>`, ` style="${ssStep(c.hit)}"`, `In ${c.over} of ${c.n} games, ${r.pos}s beat their own average against ${r.opp} · click for every game`, ` nss-click" data-dd="${ssEsc(ssKey(r))}`);
}
function ssTeamTiles(r) {
  if (r.kind === "game") {
    if (r.key === "points") return [r.ra, r.rh].map((x) => ssTile(`<b>${ssOrd(x.o.rank)} / ${ssOrd(x.d.rank)}</b><small>${x.team} Off / ${x.opp} Def</small>`, "", `${x.team} scores ${ssFmt(x.o.v, 1)} a game (${ssOrd(x.o.rank)} most); ${x.opp} allows ${ssFmt(x.d.v, 1)} (${ssOrd(x.d.rank)} fewest)`)).join("") + "<td></td>";
    return [[r.game.away, r.a], [r.game.home, r.h]].map(([t, x]) => ssTile(`<b>${ssOrd(x.rank)}</b><small>${t} ${ssFmt(x.v, 1)} Plays / G</small>`, rankScaleStyle(x.rank, x.of), `${t}: ${ssFmt(x.v, 1)} offensive plays a game, ${ssOrd(x.rank)} most of ${x.of}`)).join("") + "<td></td>";
  }
  const pct = (k, v) => (ssPct(k) ? `${(v * 100).toFixed(1)}%` : ssFmt(v, r.dec));
  // the row's own team's tile first
  const offSide = [r.owner === "def" ? r.opp : r.team, r.o, r.offKey, r.owner === "def" ? "gives up" : "gets"];
  const defSide = [r.owner === "def" ? r.team : r.opp, r.d, r.defKey, r.owner === "def" ? "gets" : "allows"];
  const tiles = r.owner === "def" ? [defSide, offSide] : [offSide, defSide];
  return tiles.map(([t, x, k, verb]) => {
    const words = x.rank <= x.of / 2 ? `${ssOrd(x.rank)} ${verb === "allows" || verb === "gives up" ? "fewest" : "most"}` : `${ssOrd(x.of - x.rank + 1)} ${verb === "allows" || verb === "gives up" ? "most" : "fewest"}`;
    return ssTile(`<b>${pct(k, x.v)}</b><small>${t} ${ssOrd(x.rank)}</small>`, rankScaleStyle(x.rank, x.of), `${t} ${verb} ${pct(k, x.v)} (${r.label.toLowerCase()}${r.unit === "/ G" ? " a game" : ""}): ${words} of ${x.of}`);
  }).join("") + "<td></td>";
}
const ssTilesTds = (r) => (r.kind === "player" ? ssPlayerTiles(r) : ssTeamTiles(r));
const ssTiles = (r, cls = "") => `<table class="data-table od-grid nss-grid nss-tiles ${cls}"><tbody><tr data-game="${r.game.game_id}">${ssTilesTds(r)}</tr></tbody></table>`;

function ssWho(r) {
  const g = r.game;
  if (r.kind === "player") return `${ssFace(r)}<span class="nss-name">${playerClick(r.team, r.name, ssEsc(r.name), r.opp)}<small>${r.pos} &middot; ${r.team} vs ${r.opp}</small></span>`;
  if (r.kind === "team") return `${ssLogoBox(r.team)}<span class="nss-name nss-team" data-open="${g.game_id}"><b>${r.team}</b><small>${r.role} vs ${r.opp}</small></span>`;
  return `<span class="nss-pair">${ssLogoBox(g.away)}${ssLogoBox(g.home)}</span><span class="nss-name"><b>Both Teams</b><small>${g.away} @ ${g.home}</small></span>`;
}
function ssReadOf(r, stacked) {
  const tag = stacked ? `<span class="nss-stack" title="${ssEsc(stacked)}">Stacked</span>` : "";
  if (r.kind === "player") return `${r.pos} ${r.s.label}${tag}`;
  const also = r.also && r.also.length ? ` <span class="nss-also" title="${ssEsc(`Also: ${r.also.join(", ")}`)}">+${r.also.length}</span>` : "";
  return `${ssEsc(r.label)}${also}${tag}`;
}
const ssCounts = (rows) => {
  const up = rows.filter((r) => r.side === "more").length;
  return `<span class="nss-counts"><span class="nss-up">${ssArrow("more")}${up}</span><span class="nss-down">${ssArrow("less")}${rows.length - up}</span></span>`;
};

// a player row's drop-down: every game by his position against that defense
function ssDrop(r) {
  const sign = (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`;
  const list = r.c.rows.slice().sort((a, b) => b.week - a.week || b.diff - a.diff);
  const rows = list.map((x) => `<tr><td>Wk ${x.week}</td><td class="pt-name">${teamLogoMini(x.team, 16)} ${playerClick(x.team, x.name, ssEsc(x.name), r.opp)}</td>
      <td><div class="od-tile">${x.v.toFixed(0)}</div></td><td><div class="od-tile">${x.others.toFixed(1)}</div></td>
      <td><div class="od-tile" style="${ssStep(x.diff > 0 ? Math.min(1, 0.5 + x.diff / (r.s.gap * 4)) : Math.max(0, 0.5 + x.diff / (r.s.gap * 4)))}"><b>${sign(x.diff)}</b></div></td></tr>`).join("");
  return `<tr class="nss-drop"><td colspan="6"><div class="nss-dbox"><p class="nss-dsum"><b>${r.pos}s vs ${r.opp}</b>: ${sign(r.c.avg)} ${r.s.label.toLowerCase()} over their own average; beat it in ${r.c.over} of ${r.c.n} games.</p>
    <div class="nss-dscroll"><table class="data-table od-grid nss-dgrid"><thead><tr class="od-glabels"><th>Week</th><th>Player</th><th>${r.s.label}</th><th>His Avg</th><th>+/-</th></tr></thead><tbody>${rows}</tbody></table></div></div></td></tr>`;
}

function ssSlateStrip(b) {
  return `<div class="nss-slate">${b.games.map((g) => `<div class="nss-slate-game" data-open="${g.game_id}" title="Open this game in Game Previews">
      <div class="nss-slate-teams">${ssLogoBox(g.away)}<span>@</span>${ssLogoBox(g.home)}</div>
      <div class="nss-slate-info"><b>${g.away} @ ${g.home}</b><small>${ssTime(g)}</small></div>
      ${ssCounts(b.shown.filter((r) => r.game === g))}</div>`).join("")}</div>`;
}
// The three biggest spots on a side: the strongest player spot and team spot always make it.
function ssHeroPick(list) {
  const seen = new Set();
  const sorted = list.slice().sort((x, y) => ssStrength(y) - ssStrength(x)).filter((r) => {
    const id = r.kind === "player" ? `${r.team}|${r.name}` : `${r.game.game_id}|${r.team || "both"}|${r.cat}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const pick = [sorted.find((r) => r.kind === "player"), sorted.find((r) => r.kind !== "player")].filter(Boolean);
  sorted.forEach((r) => { if (pick.length < 3 && !pick.includes(r)) pick.push(r); });
  return pick.sort((x, y) => ssStrength(y) - ssStrength(x));
}
function ssHeroCard(r, b) {
  const g = r.game;
  const pic = r.kind === "player" ? ssFace(r, "nss-face-lg") : r.kind === "team" ? ssLogoBox(r.team, "nss-logo-lg") : `<span class="nss-pair">${ssLogoBox(g.away, "nss-logo-lg")}${ssLogoBox(g.home, "nss-logo-lg")}</span>`;
  const name = r.kind === "player" ? playerClick(r.team, r.name, ssEsc(r.name), r.opp) : `<b>${r.kind === "team" ? `${r.team} ${r.role}` : "Both Teams"}</b>`;
  return `<div class="nss-hero-card" style="--team:${ssRgb(r.team || g.home)}">
    <div class="nss-hero-top">${pic}<div class="nss-hero-who">${name}<small>${g.away} @ ${g.home} &middot; ${ssTime(g)}</small></div></div>
    <div class="nss-hero-read"><span class="nss-cat-chip" style="${ssDirStyle(r)}">${ssArrow(r.side)} ${SS_SHORT[r.cat]}</span>${ssReadOf(r, b.stacks.get(r))}</div>
    ${ssTiles(r, "nss-tiles-lg")}</div>`;
}
function ssHeroes(b) {
  const col = (side, title) => {
    const cards = ssHeroPick(b.shown.filter((r) => r.side === side));
    return cards.length ? `<div class="nss-hero-col nss-${side}"><div class="nss-band nss-${side} nss-hero-band">${ssArrow(side)} ${title}</div>
      <div class="nss-hero-cards">${cards.map((r) => ssHeroCard(r, b)).join("")}</div></div>` : "";
  };
  return `<div class="nss-hero">${col("more", "Biggest Standouts This Week")}${col("less", "Biggest Tough Spots This Week")}</div>`;
}
const ssOrder = (a, b) => (a.kind === "player") === (b.kind === "player") ? b.score - a.score : a.kind === "player" ? -1 : 1;
function ssSection(title, side, b) {
  const rows = b.shown.filter((r) => r.side === side);
  const cats = SS_CATS.filter(([c]) => ssView.cat === "all" || ssView.cat === c);
  const body = cats.map(([c, name]) => {
    const list = rows.filter((r) => r.cat === c).sort(ssOrder); // players first, then teams, strongest first
    if (!list.length) return "";
    return `<tr class="nss-cat"><td colspan="6"><div class="nss-catband nss-${side}">${name}<span>${list.length}</span></div></td></tr>${list.map((r) => {
      const g = r.game;
      return `<tr data-game="${g.game_id}"><td class="nss-game" data-open="${g.game_id}" title="Open this game in Game Previews">${g.away} @ ${g.home}<small>${ssTime(g)}</small></td>
        <td class="pt-name"><div class="nss-who">${ssWho(r)}</div></td><td class="nss-read">${ssReadOf(r, b.stacks.get(r))}</td>${ssTilesTds(r)}</tr>${r.kind === "player" && ssView.open === ssKey(r) ? ssDrop(r) : ""}`;
    }).join("")}`;
  }).join("");
  return `<div class="nss-box"><table class="data-table od-grid nss-grid nss-list">
    <colgroup><col style="width:76px"><col style="width:196px"><col style="width:170px"><col style="width:84px"><col style="width:84px"><col style="width:84px"></colgroup>
    <thead><tr class="od-ggroups"><th class="nss-band nss-${side}" colspan="6">${ssArrow(side)} <span class="nss-title">${title}</span> <span class="nss-n">${rows.length}</span></th></tr></thead>
    <tbody>${body || `<tr><td colspan="6" class="nss-none">Nothing ${side === "more" ? "stands out" : "tough"} in this category this week.</td></tr>`}</tbody></table></div>`;
}
function ssGameCard(g, b) {
  const mine = b.shown.filter((r) => r.game === g);
  const band = (side, title) => {
    const list = SS_CATS.flatMap(([c]) => mine.filter((r) => r.side === side && r.cat === c).sort(ssOrder));
    return `<div class="nss-band nss-${side} nss-cband">${ssArrow(side)} ${title} <span class="nss-n">${list.length}</span></div>
      <div class="nss-cbody">${list.length ? list.map((r) => `<div class="nss-crow"><span class="nss-cat-chip" style="${ssDirStyle(r)}">${SS_SHORT[r.cat]}</span>
        <div class="nss-cwho">${ssWho(r)}</div><div class="nss-cread">${ssReadOf(r, b.stacks.get(r))}</div>${ssTiles(r)}</div>`).join("")
        : `<p class="nss-none">Nothing ${side === "more" ? "stands out" : "tough"} in this game.</p>`}</div>`;
  };
  const team = (t) => `<div class="nss-gteam" data-open="${g.game_id}" style="--team:${ssRgb(t)}" title="Open this game in Game Previews">${ssLogoBox(t, "nss-logo-lg")}<div><b>${ssEsc(ssTeamName(t))}</b><small>${t === g.away ? "Away" : "Home"}</small></div></div>`;
  return `<section class="nss-gcard"><header class="nss-ghead">${team(g.away)}<div class="nss-gmid"><b>${ssTime(g)}</b>${ssCounts(mine)}</div>${team(g.home)}</header>
    ${band("more", "Standouts")}${band("less", "Tough Spots")}</section>`;
}

function ssBuild(week) {
  const games = (DATA.schedule || []).filter((g) => g.week === week);
  const stick = ssStick(week);
  const rows = [...ssPlayerRows(games, week, stick), ...ssTeamRows(games, week)];
  const stacks = new Map();
  rows.filter((r) => r.kind === "player").forEach((pr) => {
    const match = rows.find((tr) => tr.kind === "team" && tr.game === pr.game && tr.cat === pr.cat && tr.side === pr.side && tr.team === pr.team && tr.owner !== "def");
    if (match) stacks.set(pr, `Also a team spot: ${match.team} ${match.label}`);
  });
  const shown = rows.filter((r) => ssView.cat === "all" || r.cat === ssView.cat);
  return { games, rows, shown, stacks };
}

function ssRender() {
  const week = scheduleWeek;
  const b = ssBuild(week);
  ssLast = b;
  const counts = Object.fromEntries(SS_CATS.map(([c]) => [c, b.rows.filter((r) => r.cat === c).length]));
  const more = b.shown.filter((r) => r.side === "more").length;
  document.getElementById("nss-bar").innerHTML = `<div class="nss-seg">${[["all", "All"], ...SS_CATS].map(([c, name]) => `<button type="button" class="view-toggle-btn${ssView.cat === c ? " active" : ""}" data-cat="${c}">${name}${c === "all" ? "" : ` <small>${counts[c]}</small>`}</button>`).join("")}</div>
    <button type="button" class="view-toggle-btn nss-bygame${ssView.byGame ? " active" : ""}" data-bygame aria-pressed="${ssView.byGame}" title="One card per game (for same-game parlays)">Sort By Game</button>
    <span class="nss-tally"><span class="nss-up">${ssArrow("more")} ${more} Standouts</span><span class="nss-down">${ssArrow("less")} ${b.shown.length - more} Tough Spots</span><span class="nss-games">${b.games.length} Games</span></span>`;
  document.getElementById("nss-body").innerHTML = !b.games.length ? '<p class="no-data-note">No games this week.</p>' : ssView.byGame
    ? `<div class="nss-gcards">${b.games.map((g) => ssGameCard(g, b)).join("")}</div>`
    : `${ssSlateStrip(b)}${ssHeroes(b)}<div class="nss-cols">${ssSection("Standouts", "more", b)}${ssSection("Tough Spots", "less", b)}</div>`;
}

function ssOpenGame(id) {
  const g = (DATA.schedule || []).find((x) => x.game_id === id);
  if (!g) return;
  saveSelectedGame(g.week, g.away, g.home);
  location.href = "game-overview.html";
}
document.addEventListener("click", (e) => {
  if (e.target.closest(".player-click")) return;
  const bar = e.target.closest("#nss-bar [data-cat]");
  if (bar) {
    ssView.cat = bar.dataset.cat;
    return ssRender();
  }
  if (e.target.closest("#nss-bar [data-bygame]")) {
    ssView.byGame = !ssView.byGame;
    try {
      localStorage.setItem("nfl-tool.nss-bygame.v1", ssView.byGame ? "1" : "0");
    } catch (err) {
      // localStorage unavailable -- the view just won't stick
    }
    return ssRender();
  }
  const dd = e.target.closest(".nss-list [data-dd]");
  if (dd) {
    ssView.open = ssView.open === dd.dataset.dd ? "" : dd.dataset.dd;
    return ssRender();
  }
  const open = e.target.closest("[data-open]");
  if (open && !e.target.closest(".nss-click")) return ssOpenGame(open.dataset.open);
  const logo = e.target.closest(".nss-logo");
  const row = logo && logo.closest("[data-game]");
  if (row) ssOpenGame(row.dataset.game);
});

fetch("data.json")
  .then((r) => r.json())
  .then((data) => {
    DATA = data;
    document.getElementById("empty-state").hidden = true;
    document.getElementById("nss-wrap").hidden = false;
    const weeks = [...new Set(DATA.schedule.map((g) => g.week))].sort((a, b) => a - b);
    scheduleWeek = weeks.includes(DATA.current_week) ? DATA.current_week : weeks[0];
    const step = (d) => {
      const i = weeks.indexOf(scheduleWeek) + d;
      if (i < 0 || i >= weeks.length) return;
      scheduleWeek = weeks[i];
      ssView.open = "";
      paint();
    };
    const paint = () => {
      document.getElementById("week-label").textContent = `Week ${scheduleWeek}`;
      document.getElementById("week-prev").disabled = scheduleWeek <= weeks[0];
      document.getElementById("week-next").disabled = scheduleWeek >= weeks[weeks.length - 1];
      ssRender();
    };
    document.getElementById("week-prev").addEventListener("click", () => step(-1));
    document.getElementById("week-next").addEventListener("click", () => step(1));
    paint();
  })
  .catch((err) => {
    document.getElementById("empty-state").innerHTML = "<p>Couldn't load this week's data. Try a refresh.</p>";
    console.error(err);
  });
