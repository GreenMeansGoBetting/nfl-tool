---
paths:
  - "nfl_tool/site/nfl-standouts.*"
---
# NFL: Slate Standouts

## Slate Standouts (`nfl-standouts.html/.js/.css`, 2026-12-08; next to Vs Position in the NFL menu)

Members, 2026-11-29: "Slate standouts like NBA but for the NFL". The NBA page's look and layout
(nba-standouts.md): By Category (slate strip with ▲ / ▼ counts per game, Biggest Standouts / Tough
Spots headliners, Standouts beside Tough Spots by category) and **Sort By Game** (one card per game,
per-device pref `nfl-tool.nss-bygame.v1`). The owner OK'd the screenshots 2026-12-08. **Numbers, not
picks**: no projections or model plays.

- **Class names are `nss-*`** (not the NBA's `ss-*`), so `test_stylesheets.py` can tell the page file
  owns them. JS function names stay `ss*`.
- **Categories:** Passing, Rushing, Receiving, Points & TDs, Sacks, Turnovers, Pace & Total.
- **Team rows read both sides** (`SS_TEAM_KEYS`: the offense's key and the defense's allowed key for the
  same thing; `matchupCall` at `SS_TEAM_Z` 1.0, `SS_TEAM_CONTRA` 0). 0.8 / 0.3 flagged ~150 a week, a wall.
  Ranks of 32: the producer 1st = the most, the side giving it up 1st = the fewest. Sacks / Takeaways /
  Interceptions belong to the DEFENSE (`owner: "def"`). One row per game / team / category / direction:
  the strongest key, the rest in a "+N" pill. WR / TE / RB rec yards for an offense are counted from the
  weekly logs by position (`ssPosPerGame`). Pace & Total: both teams' plays a game past z 0.7 the same
  way, and "Both Offenses / Defenses Have The Edge" when both Points rows agree.
- **Player rows** (`SS_STATS`: QB pass yds, RB rush yds, WR / TE rec yds): every player at that position
  who faced this defense, each game against his OTHER games' average (leave-one-out), weeks before the
  shown week only; games under 60% of his usual snap share don't count; a player averaging under the
  `sample` floor isn't in a defense's sample (a fill-in QB at 147 yds/g carried TEN's QB number). A row
  needs `SS_MIN_N` player-games, the position running `gap` over / under with a beat-average rate
  ≥ 0.55 / ≤ 0.45, and the player himself: ≥ max(3, half his team's games), not Out (`lineupOutOn`),
  the starting QB only (`currentStarterQb`), averaging at least `floor`. Click opens a drop-down of every
  game behind it. "Stacked" = his team also has that category's team spot the same way.
- About 100 spots for a 15-game week (week 14, 2026). Clicking a game or logo opens it in Game Previews.
- Tests: `test_nfl_standouts_site.py`.
