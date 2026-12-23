---
paths:
  - "nfl_tool/site/style.css"
  - "nfl_tool/site/*.css"
  - "nfl_tool/site/common.js"
  - "nfl_tool/site/teams.js"
  - "nfl_tool/site/sync.js"
  - "nfl_tool/site/book-odds.js"
---
# The site's look, phone layout and summary cards

Stories behind these rules: `docs/history.md`, "Styles".

## One Look: build from the League Stats Chart grid (the owner, 2026-11-03)

The owner, in capitals: "be consistent in the UI and UX of this site. I want everything to have the
same fonts and style and colors. If you look at the NFL Opening Drive Tool or the NBA League Stats
Charts - that's what I want. Colored background - compact. We waste so much time because everything
you make is spread out super wide and not colored or formatted correctly." Every new table, panel
or tile follows this, unasked:
- **Use the grid's own classes**: `table.data-table.od-grid` with a colored group band per column
  group (`.od-ggroups` + `od-g0..g3`), a label row (`.od-glabels`), the label column far left
  (`od-label`) and every number in an `.od-tile` (bold `b`, optional `small` under it). League
  chart: `league.js renderChart`; Points Research panel: `research.js grid()` / `tileTd()`.
- **Colors: the 8-step red-yellow-green rank scale** (`RANK_SCALE` / `rankStyle`; a signed
  strength through `stepStyle` in research.js). Never red / green only, never transparent tints of
  a single color, never plain colored text. A how-often number: the most = green.
- **Color every number in a comparison, both sides** (the owner, 2026-11-03: "idk why you wouldnt
  color code with but you would color code without ... write that into the logic to not be an
  idiot"). With and Without, Close and Not Close, Season and L5, Over By and Under By: each side
  gets its own color against the same baseline (his usual rate, his position, the league), never
  one side colored and its partner plain. Only counts (games, sample sizes) stay plain.
- **Order columns by cause before result**: the thing that makes the number (shots, minutes)
  before the number itself (points).
- **Compact**: fixed column widths (about 46-66 px a number), the table's width = its columns, a
  box sized to its contents and set beside the next one (flex-wrap), never `width: 100%` to fill
  the screen. **Autocut** (the owner, 2026-11-13, on a Player Types box running empty to the page edge:
  "not have so much white space ... just a bit past the last name on either side"): a box is
  `width: fit-content; max-width: 100%`, its tables `width: auto`, title bars span only that width,
  and a note under them never sets the width (`width: 0; min-width: 100%`, matchup-keys.css `.mk-tnote`). Bars in charts narrow and touching (a 1 px edge between).
- **A panel of research is a sandbox of tabs** (the owner, 2026-11-03, approving the NBA Points
  panel): same-size boxes, each tab the same grid (a header row, fixed rows, a label column and
  equal columns, 3 px gaps), tabs as the titles, header colors with one meaning everywhere (blue =
  him, purple = the defense, green = the read). New data conforms to the grid (research.js `.rs-g`).
- **Fill a row by scaling, never by widening or gaps** (the owner, 2026-11-03, red lines on every gap:
  "dont just make stuff wider to fill it, make it more readable. dont add more white space"): boxes
  sit at their compact size in a row, then the row is zoomed evenly to the full width (research.js
  `fitPanel`, at most 1.3), boxes in a row the same height, each with a solid title bar on top.
- **A header is one block, and it's the DEFAULT** (the owner, 2026-11-03, and again 2026-11-11: "the
  main header then sub heading with the weird curved corners look so stupid ... every new page we
  have to sort this out"): style.css `.od-grid` gives every grid a band and label row in one shade,
  rounded only at the band's top, no shadow or notch between. Lead columns (Player, Team) and any
  one-column group are ONE cell spanning both header rows (`rowspan="2"`, `od-gone`), never an empty
  band over a label. Never round or shadow the label row on a page (`tests/test_grid_headers.py`).
- **Match the page you're adding to, before inventing anything** (the owner, 2026-11-11, on a First
  Basket block whose cells read "2 of 10 / games" beside the table's own "9% / 1 of 11" tiles: "it
  should look uniform ... always look around the page and default to the same style of something"):
  1. New columns in an existing table copy THAT table's cell exactly: value format (a % big, "x of y"
     small), tile size, alignment, its own color function (First Basket: `zHeat`).
  2. A new group of columns gets a shaded band (blue = him, purple = the defense), like Team Share's box.
  3. A player marker above a column = his **jersey** (team color + number, research.js `jersey`), never
     a name (names widen columns). Letters / categories sit in ONE flush row of equal columns.
  4. A two-team block is labeled by the OFFENSE, big ("Boston Celtics"), with "vs TOR Defense" to the
     right; never one row that reads both directions.
  5. A new layout or section: real-page screenshots to the owner and his OK before the push
     ("if you ever have questions please ask before you push").
- **Fonts**: Sofia Sans only, through the grid's own sizes. No new small gray uppercase labels,
  no muted gray text for anything a member reads; titles are Title Case in the display font.
- Rules from the list table (`table.data-table.sim-list th, td`) leak into tables nested in it:
  reset them with a stronger selector (sim.css `.rs-panel table.rs-grid`).

## One font: Sofia Sans (2026-10-15)

- **Every word and number on every sport's pages is Sofia Sans** (the owner: "the new font style
  moving forward for both letters and numbers"). `--font-body` = Sofia Sans Semi Condensed,
  `--font-display` = Sofia Sans Condensed (style.css tokens). Never name a font family in a rule:
  use `var(--font-body)` / `var(--font-display)`. The login page (`page()` in _middleware.js)
  names it directly.
- **Never a second font for numbers.** A digits-only Inter was tried first and the owner hated
  the mismatch between letters and numbers.
- Each page's Google Fonts link loads 400-700 only (Support adds 900 for the hub's Black look).
  The old 800 weight made condensed text look "mushed"; rules asking for 800 draw at 700.
- Tables line digits up in columns (`table { font-variant-numeric: tabular-nums }`).
- Save image embeds the fonts from that same link (`summaryFontCSS`, NHL `embeddedFontCSS`), so a
  new font only needs the link and the tokens.

## Member Settings: the gear (sync.js, 2026-10-15)

- **Settings** in the account menu on every page (local testing has no account, so it gets a gear
  button, `#settings-btn`, alone) opens it: **Odds format** (American default, Decimal, Percent), **Colors** (Green / Red =
  the site's own, Blue / Orange for red-green color blindness, Blue / Red, Teal / Pink, Pick my
  own: good / middle / bad pickers), **My Plays Unit Size** (dollars a unit, `unit`; plays-and-promos.md) and **My Books** (moved here from the account chip and its
  own popup; "Edit my books" in a price list opens this). Saved in `nfl-tool.settings.v1`
  (synced; My Books keeps `nfl-tool.my-books.v1`). Book changes redraw price lists at once; odds
  and colors reload the page when the window closes (a synced change from another device
  reloads once too).
- **Every price shown goes through `showOdds(n)`** (n = American, number or "+150" text):
  `boOdds`, NHL `odds`, NBA `odds`, Icebreaker `american` and the NFL display spots call it.
  `fmtOddsSigned` / `fmtOdds` stay American because their text is SAVED (Possible Plays `odds`,
  parsed for units); a saved play is converted only where it is shown. A new place that shows a
  price must use `showOdds`.
- **Every red-to-green shade goes through `scaleHsla(hue, s, l, a)`** (hue 0 red, 60 yellow,
  120+ green) or the tier tokens. With the standard set it returns the same `hsla()` text as
  before (pixel-identical); another set mixes its bad / middle / good colors and a style tag
  (`#gmg-color-set`) repaints `--good/--mid/--bad` (+ `-rgb`, `-text`) for both themes. The
  middle stays the site's yellow in every preset: a gray middle made the "check" highlights look
  dead. The brand accent green never changes.
- **Time Zone** (2026-10-29): `tz` in the same settings, "Auto (Detect My Location)" (the
  default, the browser's own zone) or a zone from `GMG_TIME_ZONES` (US zones, Puerto Rico, UK).
  **Every game time goes through `gmgGameTime(g, abbr)`** (g = `{start_utc}` or Eastern
  `{date, time}`; "7:00 PM CT", abbr false drops the letters) and any other clock time through
  `gmgClock(at)`; each sport's `fmtTime(g)` / NFL `fmtGameTime(time, date)` call it. Dates stay
  the Eastern game day. A new place that shows a time must use them. Tests: `tests/test_time_zone_site.py`.
- **Every game day label goes through `gmgDayLabel(date)`** ("Mon, Nov 23") and the NBA / NHL day bar
  over the games (`#day-label`, `#day-prev` / `#day-next`) through `gmgDayBar(all, index)` (sync.js, 2026-11-23:
  it had been pasted into 14 pages). Each page still draws its own game cards. Test: `tests/test_day_bar_site.py`.
- Never mention a state for bet links (the owner: the "Links open for New Jersey" note confused
  members, and the links opened fine in their own state).
- Tests: `tests/test_settings_site.py`.

## One look across the whole site (the summary-card look)

It lives in the "Facelift v2" block of `style.css`. New UI should reuse these patterns rather
than add a new look.

- Every `.data-table` is rounded tiles with 3px gaps, not hairline grid lines.
- Colored values are shaded boxes (tint plus a matching 1px edge) in the bold display font.
- Headers are small uppercase muted labels.
- Team banners are team-color tints with a 4px team-color left edge (`teamBannerHeader`).
- Rush lanes are big tiles like the pass zones.
- Pick Tracker buttons match the Summary card's My Picks strip.
- Tier cells are **filled** (tint plus a soft edge), never outline-only, in both themes.
- Group headers inside tables (Production, Turnovers & Pressure, Run Defense, Team Grades...) are
  solid bars with an accent left edge and a small gap above (`group-gap` spacer rows).
- Schedule strip (top of every page): finished games show each team's score under its logo
  (winner bold), not the date.
- Every color comes from the theme tokens at the top of style.css so dark and light both hold.
- `teams.js`: team names, colors and logo URLs.

## YTD Model Performance: one tracker on every sport (2026-10-22)

The owner: "streamline all the YTD model performance functions to be identical with filters and
sliders. Make this standard in the files so when we add new nba or nfl tools, this happens
automatically." It was NHL Best Plays' popup; now `site/ytd.js` draws it for every page.
- **The look:** a **Time Frame** dropdown (the owner, 2026-10-23: one menu, not a row of buttons;
  `[data-ytd-window]`) of **Yesterday / Last 3 / 7 / 15 / 30 Days / Season** ("Yesterday" =
  that one date; "Last N" counts today), then a tile per market (W-L, win %, units) with its own
  slider, an optional **All Plays** tile adding them up, and **split tiles** (Overs, Unders, Strong,
  Lean, Against / With His Avg...) that follow their market's slider. Styles `.ytd-*` in style.css.
  Choices remembered per device (`nfl-tool.ytd.<key>.v1`).
- **What a page hands it** (`ytdTracker(box, {key, all, markets, onChange})`, header of ytd.js):
  per market a `ledger` of every graded play of the season, `[date, value, won, units, tags]`.
  `value` is what the slider cuts on (an edge, or a pick's chance), compared as the table rounds it;
  `units` null = a pick with no price (win % only). `only` keeps a market to rows with those tags
  (Goals / Saves: Plays = strong + lean, Check First its own tile).
- **Odds menu** (2026-11-24; members: "O/U records by Plus vs Minus odds", "+ or - consensus money"):
  a sixth ledger column, the American price it was graded at, turns on an **Odds** dropdown beside
  Time Frame (`YTD_ODDS`, `ytdOddsOk`, `[data-ytd-odds]`, remembered as `odds`): All Odds, Plus Money
  (+100 or longer), Minus Money, +200 Or Longer, **Model Favorite, Plus Money** (tag `flip`: the model
  over 50% at a plus price; builds set it: `ledger_flip` in nhl_records.py, best_plays_record.py,
  nba/sim.py). No price column = no menu; a row without a price passes only All Odds. Page lists pass
  `ytdKeeps(key, market, date, edge, price, chance)`. NHL Best Plays' live list has the same menu.
- The page's own list under the tiles follows the same window and slider (`ytdKeeps`), so they
  always agree. Tiles the ledger can't filter (Not Plays, closing line value, Said vs scored) sit
  under a "Season To Date" label (NHL: `nhlYtd` in nhl-common.js lays every prop page out the same).
- NHL ledgers come from `record_ledger` (nhl/nhl_records.py); First Basket builds its own from
  `record.history` (a Min Chance slider on the tip and Scores First picks, Min Edge on Value Plays).
- **A new model tool:** send a ledger, load `../ytd.js`, call `ytdTracker`; button worded "YTD Model
  Performance". `tests/test_ytd_site.py` fails a page that mentions YTD without it, a page that
  builds its own window chips, or another button name. NFL Best Plays (2026-10-22): the deploy
  captures the page's own list and grades it (player-props.md); its popup is a tile per market
  (Receiving / Rushing / Passing with Overs / Unders, Anytime TD, First TD) plus All Plays.
- **A root file a sport page loads (`../ytd.js`) must be in the login gate's `SHARED_FILES`**
  (hosting.md): ytd.js wasn't, and on 2026-10-22 the NHL prop pages drew no plays
  for about 45 minutes. `tests/test_sport_hosts.py`.

## One stylesheet per sport (2026-10-13)

- `style.css`: the tokens, the site-wide look, the building blocks (tiles, chips, tags, rank
  colors, tables, pop-ups, top menu) and every rule two or more NFL page groups use. It holds no `.nba-*`, `.nhl-*`,
  `.shots-*` or `.crease-*` rule (a test fails if one comes back).
- **One file per NFL page group (2026-11-23), loaded right after style.css by its pages only:**
  `game-previews.css` (game-overview), `td-data.css` (index, opening-drives), `player-props.css`
  (player-props, best-plays), `my-plays.css`, `promos.css` (promo-tools, contest), `support.css`,
  `activity.css`, `nfl-vs-position.css`, `nfl-standouts.css`. A rule goes in a page file only when every name in it exists on that group's
  pages alone; best-plays loads app.js, so most TD Data rules are shared and stay in style.css.
  A new rule for one page goes at the end of that page's file (its own phone block last).
  `tests/test_stylesheets.py` checks the links and that no page file's class shows up elsewhere.
- **Moving a rule between files changes the cascade:** a page file loads after all of style.css, so
  a moved rule now beats any later style.css rule of the same specificity that hits the same
  element. The split kept such rules in style.css (169 of them) and was proven by every element's
  computed style on every NFL page, desktop and phone, dark and light, every view tab, three
  Summary cards and a player card: zero differences (the 2026-10-13 method, below).
- `suite.css`: the layout the NBA and NHL pages share (`.nba-*`: the owner-only guard, boxes,
  tiles, banners). Loaded after style.css by every NBA and NHL page, never by an NFL page.
- `nhl/nhl.css`: everything hockey-only, loaded last by the NHL pages. Each has its own phone
  block at its end.
- Why: the deploy tests only the sport a push is about, and a hockey style in the shared file
  made every hockey change count as "everything". A new sport or suite page gets its own file.
- The move was checked by comparing every element's computed style on every NBA and NHL page,
  desktop and phone, against the old single file: no differences. Later files win ties, so one
  phone rule had to be restated in nhl.css (`.shots-allows`, four tiles across).

## Phone layout

- style.css and each NFL page file end with an `@media (max-width: 760px)` block.
  **Put new phone-only rules in the last block of the file the rule belongs to** (a page's own rule:
  its page file, which loads after style.css) so they win over everything above and desktop stays
  pixel-identical.
- Nothing is hidden on phones: wide sections scroll sideways inside their own box with the first
  (name) column pinned, side-by-side columns stack, Target Zones cards go two across, and the tab
  menu tightens (edge fade under 380px).
- New wide tables/grids should live inside `.stat-columns > section` (or get
  `min-width: 0; overflow-x: auto` in a phone block) so they don't widen the page on phones.
- Phones also get: `html, body { overflow-x: clip }`; a compact topbar (the account button is just
  its initials), since the live logged-in topbar is wider than the local copy's; and
  `wrapWideTablesForPhone` (common.js), which wraps any table wider than its box in `.m-scroll` so
  only that table scrolls, not its whole section.
- **No button past the edge of a phone** (2026-12-03): the page can't scroll sideways, so a button
  row that doesn't wrap hides its last buttons for good. Wrap it or make it a grid.
- **Hover notes by touch** (sync.js `addTouchNotes`, 2026-12-03): any `title="..."` opens on a phone
  by itself: a tap on a plain cell, press-and-hold where a tap already does something (a control or
  `cursor: pointer`), both on a column header. A new note needs only its `title`; a new clickable
  thing needs `cursor: pointer`, or a tap on it also pops its note.
- The phone top bar's logo row scrolls away and only the menu row stays (`.topbar` `top: -44px`,
  the 36px row + 8px padding). Test for all of these: `tests/test_phone_site.py`.
- **Wide NBA tables on a phone** (2026-12-03): a table stays a table where comparing columns is the
  point, with slimmer columns and its name pinned (League Stats Chart, Player Types, First Basket, King of
  the Court, Zone Matchup Targets, the player card's game log); a two-team table or a read list shows
  whole, no swiping (Matchup Keys' Categories, Summary and Player Types; Slate Standouts; the card's Odds
  and Shot Chart). Column widths set in JS come from a `matchMedia` check (`COL_W()` in league.js,
  `ptColW()` / `ptLead()` in types.js), so a computer's HTML never changes. League's three buttons slide
  to a group (`phoneJump`). King of the Court's saved image keeps the computer look
  (`:not(.kotc-capturing)`). Tests: `NbaTables` in `tests/test_phone_site.py`.
- **NFL on a phone** (2026-12-04): Best Plays is blocks (`data-l` on each cell names its tile; first
  `BP_PHONE_FIRST` 40 + Show All, as in NHL). Receiving keeps columns lined up: the name on its own line,
  his 11 numbers under it. Build Your Model and the GMG record fold each game to two lines, the header row
  the same way. Opening Drive's fair table reads its short headers from `data-s`, and its week boxes sit
  six across under their label. Only the two league-wide tables (Opening Drive's All Teams, King of the
  Endzone) still swipe, name pinned; King of the Endzone's saved image keeps the computer look
  (`:not(.koe-capturing)`). NFL-only rules in style.css use `body:not([class*="-suite"])`.
- **Tap a Summary card to enlarge it** (common.js `openCardZoom`): the card itself moves into `#card-zoom`
  (not a copy, so its checkboxes and pick buttons work) and goes back on Close; small, any tap on it opens
  it. `zoomSummaryCardForPhone` sizes both. Tests: `NflPages` in `tests/test_phone_site.py`.
- Test phone layout with a signed-in account (`SiteBrowser.user`), or the topbar overflow won't
  show up locally. The Settings gear in the top bar is local only: remove it before judging widths.

## Summary cards (shared helpers in common.js)

- Summary cards are 1160×980. `fitSummaryCard()` scales the content down if it overflows, and a
  scale near 1 is the goal.
- The cards are fixed 1160px images; on phones `zoomSummaryCardForPhone` (same 760px breakpoint)
  shrinks the card to fit, and `saveSummaryImage` lifts the zoom while capturing, so saved PNGs
  are identical on every device.
- Save image uses html-to-image with `includeQueryParams: true`. Without it, ESPN logo URLs that
  differ only by query string collapse to one image. Fonts are inlined by `summaryFontCSS`.
  **It draws through `settledPng`, never `toPng`** (2026-12-23): the browser can call the picture
  ready before the embedded fonts load (a saved card's body text came out in a wide fallback font,
  spilling out of every box), so it redraws until three draws match. While capturing, the card
  carries `data-capturing` so the phone zoom's ResizeObserver can't shrink it mid-capture (a phone
  save was a small card in a blank picture). Test: `tests/test_summary_save_site.py`.
- **Hide the picks column on any Summary card:** a toolbar button `#summary-rail-btn` ("Hide Prop
  Picks" / "Hide My Picks" / "Hide TD Odds") drops the right rail; the card gets `.sc-no-rail`,
  and `fitWideSummaryCard` zooms `.sc-main` to the biggest size that still fits (max
  `SUMMARY_WIDE_ZOOM_MAX` 1.6), then the usual shrink-only fit. html-to-image keeps the zoom, so
  saved images come out big too. Per-device view pref per card (`SUMMARY_RAIL_KEYS`), not synced.
  On Game Previews the picks are a bottom strip, so the button just hides that strip.
- The Props card has spare height so it grows a lot; the Game and TD cards are already
  height-bound, so making them bigger needs less content or a different layout.
- **Two safeguards keep cards readable** (added 2026-10-11 after `tools/check_site.py` found TD
  cards with spilling labels and one shrunk to 0.85):
  - `fitWideSummaryCard` backs off its zoom when anything is squeezed. Besides a hand-kept list
    of selectors, it watches **every one-line text label that fits at normal size**, so growing a
    card can never make a label spill out of its box, whatever class it has.
  - `fitSummaryCard` adds `.sc-tight` to a card that would otherwise be shrunk below
    `SUMMARY_TIGHT_BELOW` (0.92): padding and gaps are trimmed first (rules per card in style.css,
    `.td-card.sc-tight ...`, `.gs-card.sc-tight ...`), then it shrinks only as far as still
    needed. Nothing is hidden. A new card type should define its own `.sc-tight` rules.
- The check flags a card scaled below 0.85 and any cut-off text; run it after changing a card.
- **Export Slate** (`slate-export.js`, owner-only button on the TD Data and Player Props Summary
  toolbars, 2026-12-06): one ZIP of "Game Packs", each game's Props Summary (left) and TD Summary
  (right) side by side. It opens both pages in hidden frames, clicks each game and takes each card
  with `summaryCardPng` (common.js), the same capture Save image uses, so a half is pixel-identical
  to the single card (picks and Hide column choices come along). **Never condense the cards for
  sharing** (the owner rejected "Slate Boards": "summaries of summaries"). Test: `test_slate_export_site.py`.
