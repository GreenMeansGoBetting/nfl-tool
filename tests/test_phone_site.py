"""Phones: every button on the screen, and hover notes that open by touch.

2026-12-03, the phone overhaul's first step. What is pinned:
* no button or link sits past the edge of a phone (the NBA prop pages' last two
  tabs, three of Slate Standouts' categories and NHL Best Plays' Goalie saves did:
  the page can't scroll sideways, so nobody could reach them);
* scrolled down, only the top bar's menu row stays on a phone's screen;
* a tap on a plain cell shows its title note; where a tap already does something it
  still does only that, and press-and-hold shows the note; a mouse never sees one."""
import copy
import unittest

from helpers import SAMPLE_BUILT_UTC  # first: puts tools/ on the import path  # noqa: F401

from site_browser import SiteBrowser
import test_nba_kotc_site as kotc_site
import test_nba_research_site as research_site
import test_nba_standouts_site as standouts_site
import test_opening_drives_site as drives_site

SITE = None
PHONE = None
OFF_SCREEN = """() => [...document.querySelectorAll('a, button, label, select')].filter((e) => {
  const r = e.getBoundingClientRect();
  if (!r.width || (r.right <= innerWidth + 1 && r.left >= -1)) return false;
  for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return false;
  return true;
}).map((e) => e.textContent.trim())"""
CELLS = """() => {
  window.hits = [];
  const add = (html) => { const d = document.createElement('div'); d.innerHTML = html; document.querySelector('main').prepend(d); };
  add(`<div style="height:120px"></div><p id="t-plain" title="Plain note" style="width:120px;height:40px">cell</p>
    <button id="t-btn" title="Button note" style="width:120px;height:40px">go</button>
    <table><tr><th id="t-th" title="Header note" style="cursor:pointer;height:40px">H</th></tr></table>
    <div id="t-row" style="cursor:pointer;width:120px;height:40px"><span id="t-in" title="Row note">row cell</span></div>`);
  for (const id of ['t-btn', 't-th', 't-row']) document.getElementById(id).addEventListener('click', () => window.hits.push(id));
}"""
NOTE = "() => { const n = document.querySelector('.touch-note'); return n && !n.hidden ? n.textContent : null; }"


def setUpModule():
    global SITE, PHONE
    SITE = SiteBrowser()
    SITE.user = {"name": "Pat Lee", "owner": False}
    PHONE = SITE.browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, timezone_id="America/New_York", locale="en-US")
    PHONE.clock.set_fixed_time(SAMPLE_BUILT_UTC)
    PHONE.route("**/*", SITE._route)


def tearDownModule():
    if SITE:
        SITE.close()


def open_phone(path, selector):
    page = PHONE.new_page()
    page.goto(f"{SITE.origin}/{path}")
    page.wait_for_selector(selector, state="attached")
    page.wait_for_selector(".acct-chip")
    return page


class EveryButtonIsOnTheScreen(unittest.TestCase):
    def check(self, path, selector, width=390):
        page = open_phone(path, selector)
        try:
            page.set_viewport_size({"width": width, "height": 844})
            self.assertEqual(page.evaluate(OFF_SCREEN), [], f"{path} at {width}")
        finally:
            page.close()

    def test_the_nba_prop_tabs(self):
        for width in (360, 390):
            self.check("nba/points.html", ".sim-tabs a", width)

    def test_nhl_best_plays_markets(self):
        for width in (360, 390):
            self.check("nhl/best.html", ".best-markets button", width)

    def test_slate_standouts_categories(self):
        # The strip's own markup, so it needs no NBA night in the sample.
        page = open_phone("nba/standouts.html", "#ss-bar")
        try:
            page.evaluate("""() => {
              document.documentElement.classList.add('is-owner');
              for (let p = document.getElementById('ss-bar'); p; p = p.parentElement) p.hidden = false;
              document.getElementById('ss-bar').innerHTML = `<div class="pt-seg">${['All', ...SS_CATS.map((c) => c[1])].map((n) => `<button type="button" class="view-toggle-btn">${n}<small>10</small></button>`).join('')}</div>`;
            }""")
            self.assertGreater(page.evaluate("() => document.querySelector('#ss-bar button').getBoundingClientRect().width"), 40)
            self.assertEqual(page.evaluate(OFF_SCREEN), [])
        finally:
            page.close()


class NhlLists(unittest.TestCase):
    """Each play is a block a phone shows whole: the player, the bet, the price and the edge."""
    LISTS = {"nhl/best.html": "#best-content", "nhl/shots.html": "#shots-content", "nhl/goals.html": "#shots-content", "nhl/points.html": "#shots-content", "nhl/saves.html": "#shots-content"}

    def open_list(self, path, width=390):
        page = open_phone(path, f"{self.LISTS[path]} > *")
        page.set_viewport_size({"width": width, "height": 844})
        return page

    def test_a_play_shows_whole_with_no_swiping(self):
        seen = 0
        for path, box in self.LISTS.items():
            for width in (360, 390):
                page = self.open_list(path, width)
                try:
                    bad = page.evaluate("""(box) => [...document.querySelectorAll(`${box} .shots-row`)].slice(0, 40).flatMap((row) => [...row.cells].filter((td) => {
                      const r = td.getBoundingClientRect();
                      return r.width && (r.left < 0 || r.right > innerWidth);
                    }).map((td) => td.dataset.l))""", box)
                    self.assertEqual(bad, [], f"{path} at {width}")
                    self.assertEqual(page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), True, path)
                    labels = page.evaluate("(box) => { const row = document.querySelector(`${box} .shots-row`); return row && [...row.cells].filter((td) => td.offsetWidth).map((td) => td.dataset.l); }", box)
                    if labels:
                        seen += 1
                        self.assertIn("Edge", labels, path)
                        self.assertIn("Rating", labels, path)
                        self.assertNotIn("#", labels, path)
                finally:
                    page.close()
        self.assertGreaterEqual(seen, 4)  # the sample has plays to look at

    def test_the_menus_fold_behind_one_button_that_counts_them(self):
        page = self.open_list("nhl/goals.html")
        try:
            self.assertTrue(page.locator("#shots-toolbar").is_hidden())
            page.tap("#phone-filters")
            self.assertTrue(page.locator("#shots-toolbar").is_visible())
            page.select_option('#shots-toolbar select[data-filter="pos"]', index=1)
            page.wait_for_function("() => document.querySelector('#phone-filters b')?.textContent === '1'")
            self.assertTrue(page.locator("#shots-toolbar").is_visible())  # still open after the redraw
            page.tap("#phone-filters")
            self.assertTrue(page.locator("#shots-toolbar").is_hidden())
        finally:
            page.close()

    def test_a_long_list_starts_at_forty_and_the_sort_buttons_work(self):
        page = self.open_list("nhl/goals.html")
        try:
            page.wait_for_selector("#shots-content .shots-row")
            count = "() => [...document.querySelectorAll('#shots-content .shots-row')].filter((r) => r.offsetHeight).length"
            total = page.evaluate("() => document.querySelectorAll('#shots-content .shots-row').length")
            self.assertGreater(total, 40)
            self.assertEqual(page.evaluate(count), 40)
            page.tap('#shots-content th[data-sort="goals"]')
            self.assertIn("active", page.get_attribute('#shots-content th[data-sort="goals"]', "class"))
            self.assertEqual(page.evaluate(count), 40)
            page.evaluate("() => document.querySelector('.phone-more').click()")
            self.assertEqual(page.evaluate(count), total)
            page.tap('#shots-content th[data-sort="xg"]')
            self.assertEqual(page.evaluate(count), total)  # stays open through a redraw
        finally:
            page.close()

    def test_a_computer_keeps_the_table_and_every_row(self):
        page = SITE.open("nhl/goals.html")
        try:
            page.wait_for_selector("#shots-content .shots-row")
            got = page.evaluate("""() => ({
              row: getComputedStyle(document.querySelector('#shots-content .shots-row')).display,
              hidden: [...document.querySelectorAll('#shots-content .shots-row')].filter((r) => !r.offsetHeight).length,
              extra: ['#phone-filters', '.phone-more'].filter((s) => document.querySelector(s)?.offsetWidth),
              bar: !!document.getElementById('shots-toolbar').offsetHeight,
            })""")
            self.assertEqual(got, {"row": "table-row", "hidden": 0, "extra": [], "bar": True})
        finally:
            page.close()


class NbaLists(unittest.TestCase):
    """The prop lists: each play a block a phone shows whole, and its opened panel too."""
    PAGES = ("all-props", "points", "threes", "rebounds", "assists")
    CUT = """(sel) => [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); })
      .map((e) => `${e.className}: ${e.textContent.trim().slice(0, 30)}`)"""

    @classmethod
    def setUpClass(cls):
        SITE.nba, SITE.nba_props = copy.deepcopy(research_site.DATA), research_site.PROPS
        quotes = SITE.nba["book_odds"]["AAA_BBB"]["props"]
        quotes["threes"], quotes["assists"] = ({"1": {"name": "Player One", "q": research_site.quotes(n)}} for n in (1.5, 6.5))

    @classmethod
    def tearDownClass(cls):
        SITE.nba = SITE.nba_props = None

    def open_list(self, name, width=390, lines=0):
        if lines:
            props = copy.deepcopy(research_site.PROPS)
            people = props["seasons"]["2027"]["players"]
            for i in range(lines):
                people[str(100 + i)] = {**people["1"], "name": f"Extra {i}", "log": [g[:5] + [5 + i] + g[6:] for g in people["1"]["log"]]}
            SITE.nba_props = props
        page = open_phone(f"nba/{name}.html", "#rs-list .sim-row")
        page.set_viewport_size({"width": width, "height": 844})
        return page

    def test_a_play_shows_whole_with_no_swiping(self):
        for name in self.PAGES:
            for width in (360, 390):
                page = self.open_list(name, width)
                try:
                    self.assertEqual(page.evaluate(self.CUT, "#rs-list .sim-row > td"), [], f"{name} at {width}")
                    self.assertTrue(page.evaluate("() => { const b = document.querySelector('#rs-list .sim-scroll'); return b.scrollWidth <= b.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth; }"), f"{name} at {width}")
                    got = page.evaluate("() => { const tr = document.querySelector('#rs-list .sim-row'); return { l: [...tr.cells].filter((td) => td.offsetWidth).map((td) => td.dataset.l), row: getComputedStyle(tr).display }; }")
                    self.assertEqual(got["row"], "grid", name)
                    self.assertNotIn(None, got["l"], name)
                    self.assertTrue({"Line", "Over", "Under"} <= set(got["l"]), f"{name}: {got['l']}")
                finally:
                    page.close()

    def test_every_tab_of_the_open_panel_fits(self):
        for name in ("points", "rebounds", "assists"):
            page = self.open_list(name, 360)
            try:
                page.evaluate("() => document.querySelector('#rs-list .sim-row').click()")
                page.wait_for_selector(".rs-panel")
                count = page.evaluate("() => document.querySelectorAll('.rs-panel .rs-tabs button').length")
                self.assertGreater(count, 3)
                for i in range(count):
                    page.evaluate("(i) => document.querySelectorAll('.rs-panel .rs-tabs button')[i]?.click()", i)
                    self.assertEqual(page.evaluate(self.CUT, ".rs-panel .rs-t, .rs-panel button"), [], f"{name}, tab {i}")
            finally:
                page.close()

    def test_the_sort_menu_and_a_long_list_starts_at_forty(self):
        page = self.open_list("points", lines=50)
        try:
            page.evaluate("() => document.querySelector('[data-list-every=\"true\"]').click()")  # no line on the extras
            count = "() => [...document.querySelectorAll('#rs-list .sim-row')].filter((r) => r.offsetHeight).length"
            total = page.evaluate("() => document.querySelectorAll('#rs-list .sim-row').length")
            self.assertGreater(total, 50)
            self.assertEqual(page.evaluate(count), 40)
            page.evaluate("() => document.querySelector('.phone-more').click()")
            self.assertEqual(page.evaluate(count), total)
            first = "() => document.querySelectorAll('#rs-list .sim-row')[1].textContent"  # the one with a line leads either way
            page.evaluate("() => { const s = document.getElementById('rs-phone-sort'); s.value = [...s.options].find((o) => /^Avg/.test(o.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true })); }")
            high = page.evaluate(first)
            self.assertIn("High To Low", page.text_content("#rs-phone-dir"))
            page.evaluate("() => document.getElementById('rs-phone-dir').click()")
            self.assertIn("Low To High", page.text_content("#rs-phone-dir"))
            self.assertNotEqual(page.evaluate(first), high)
            self.assertEqual(page.evaluate(count), total)  # stays open through a redraw
        finally:
            page.close()
            SITE.nba_props = research_site.PROPS

    def test_a_computer_keeps_the_table(self):
        page = SITE.open("nba/points.html")
        try:
            page.wait_for_selector("#rs-list .sim-row")
            got = page.evaluate("""() => ({ row: getComputedStyle(document.querySelector('#rs-list .sim-row')).display, head: !!document.querySelector('#rs-list thead').offsetHeight,
              extra: ['.phone-only', '.phone-more'].filter((s) => document.querySelector(s)?.offsetWidth) })""")
            self.assertEqual(got, {"row": "table-row", "head": True, "extra": []})
        finally:
            page.close()


class NbaTables(unittest.TestCase):
    """The wide tables: two teams on one screen, or a pinned name column and slimmer columns."""
    @classmethod
    def setUpClass(cls):
        SITE.nba, SITE.nba_props = standouts_site.DATA, {"default": "2027", "seasons": {}}

    @classmethod
    def tearDownClass(cls):
        SITE.nba = SITE.nba_props = None

    def fits(self, page, sel):
        self.assertEqual(page.evaluate("""(sel) => [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map((e) => e.className + e.textContent.trim().slice(0, 30))""", sel), [], sel)

    def test_matchup_keys_shows_both_teams(self):
        page = open_phone("nba/matchup-keys.html", "[data-mk-tab]")
        try:
            page.set_viewport_size({"width": 360, "height": 844})
            for tab in page.evaluate("() => [...document.querySelectorAll('[data-mk-tab]')].map((b) => b.dataset.mkTab)"):
                page.evaluate("(t) => document.querySelector(`[data-mk-tab=\"${t}\"]`).click()", tab)
                page.evaluate("() => document.querySelectorAll('.mk-cats .mk-crow:first-of-type .mk-cline').forEach((e) => e.click())")
                self.fits(page, ".mb-matchup td, .mk-cline > *, .mk-open .rs-t, .mk-tgrid td, .mk-tgrid th")
        finally:
            page.close()

    def test_slate_standouts_rows_fit(self):
        page = open_phone("nba/standouts.html", "#ss-body .ss-list tr[data-game]")
        try:
            page.set_viewport_size({"width": 360, "height": 844})
            self.fits(page, "#ss-body .ss-list td")
        finally:
            page.close()

    def test_the_league_chart_jumps_to_a_group(self):
        page = open_phone("nba/league.html", "#lsc-body table")
        try:
            names = page.evaluate("() => [...document.querySelectorAll('.lsc-jump button')].map((b) => b.textContent)")
            self.assertEqual(len(names), 3)
            self.assertEqual(page.evaluate("() => COL_W()"), 38)
            page.click(".lsc-jump button:last-child")
            page.wait_for_function("() => { const box = document.getElementById('lsc-body'), h = [...box.querySelectorAll('.lsc-band')].pop().closest('th').getBoundingClientRect(); return box.scrollLeft > 300 && h.left < innerWidth / 2; }")
            self.assertTrue(page.evaluate("() => { const td = document.querySelector('#lsc-body tbody td'); return td.getBoundingClientRect().left >= 0; }"))  # the team stays
        finally:
            page.close()
        page = SITE.open("nba/league.html")
        try:
            page.wait_for_selector("#lsc-body table")
            self.assertEqual(page.evaluate("() => [COL_W(), !!document.querySelector('.lsc-jump, .lsc-band')]"), [46, False])
        finally:
            page.close()

    def test_king_of_the_court_keeps_the_name_in_view(self):
        SITE.nba = kotc_site.nba_data()
        page = open_phone("nba/promo-tools.html", ".kotc-table td.kotc-player")
        try:
            page.evaluate("() => { const t = document.querySelector('.kotc-table'); let b = t.parentElement; while (b.scrollWidth <= b.clientWidth + 1) b = b.parentElement; b.scrollLeft = 9999; }")
            left = page.evaluate("() => document.querySelector('.kotc-table td.kotc-player').getBoundingClientRect().left")
            self.assertTrue(0 <= left < 40, left)
        finally:
            page.close()
            SITE.nba = standouts_site.DATA


class NflPages(unittest.TestCase):
    """The NFL pages show their numbers with no swiping, and a Summary card opens big (2026-12-04)."""
    PAST = """(sel) => [...document.querySelectorAll(sel)].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width && r.height && (r.right > innerWidth || r.left < 0);
    }).length"""

    def test_every_column_is_on_the_screen(self):
        views = [
            ("player-props.html", '[data-view="receiving"]', ".props-rec-table", ".props-rec-table :is(td, th), .pass-zone-grid-mini td"),
            ("player-props.html", '[data-view="rushing"]', ".props-rush-table", ".props-rush-table :is(td, th), .rush-lane-off-success"),
            ("player-props.html", '[data-view="passing"]', "#section-passing .pc-log-table", "#section-passing .pc-log-table :is(td, th), .pzm-table :is(td, th)"),
            ("game-overview.html", '[data-view="full"]', ".recent-games-table", ".recent-games-table :is(td, th)"),
            ("game-overview.html", '[data-view="model"]', ".mw-table", ".mw-table :is(td, th), .gm-table :is(td, th)"),
            ("opening-drives.html", None, ".od-fair-table", ".od-fair-table :is(td, th), .od-detail :is(td, th), .od-pick-btn"),
            ("nfl-vs-position.html", None, ".nvp-side", ".nvp-side :is(td, th), .nvp-all :is(td, th)"),
        ]
        for path, view, ready, cells in views:
            page = open_phone(path, "#matchup-row .matchup-card")
            try:
                page.evaluate("() => document.querySelector('#matchup-row .matchup-card').click()")
                if view:
                    page.evaluate("(s) => document.querySelector(`.view-toggle ${s}, ${s}`).click()", view)
                if path == "opening-drives.html":  # the sample is older than this page's data
                    page.evaluate("(d) => { DATA.opening_drives = d; renderOd(); }", drives_site.drives())
                page.wait_for_selector(ready)
                for width in (360, 390):
                    page.set_viewport_size({"width": width, "height": 844})
                    page.wait_for_timeout(200)
                    self.assertEqual(page.evaluate(self.PAST, cells), 0, f"{path} {view} at {width}")
            finally:
                page.close()

    def test_the_weather_popup_stays_a_table_on_the_opening_drive_page(self):
        # It wears the Opening Drive table's class (od-detail), whose phone layout is that page's only.
        page = open_phone("opening-drives.html", "#matchup-row .matchup-card")
        try:
            got = page.evaluate("""() => {
              document.body.insertAdjacentHTML('beforeend', '<table id="t-wx" class="data-table od-grid od-detail wx-table"><tbody><tr><td>1 PM</td><td>54</td></tr></tbody></table>');
              return getComputedStyle(document.querySelector('#t-wx tr')).display;
            }""")
            self.assertEqual(got, "table-row")
        finally:
            page.close()

    def test_best_plays_are_blocks_and_start_at_forty(self):
        page = open_phone("best-plays.html", "#bp-content > *")
        try:
            page.wait_for_selector("#bp-content tbody tr")
            shown = "() => [...document.querySelectorAll('#bp-content tbody tr')].filter((r) => r.offsetHeight).length"
            total = page.evaluate("() => document.querySelectorAll('#bp-content tbody tr').length")
            self.assertEqual(page.evaluate(shown), min(40, total))
            self.assertEqual(page.evaluate(self.PAST, "#bp-content :is(td, th, button)"), 0)
            tiles = page.evaluate("() => [...document.querySelector('#bp-content tbody tr').cells].filter((td) => td.offsetWidth).map((td) => td.dataset.l || td.className)")
            self.assertEqual(tiles, ["Rating", "bp-player", "bp-bet", "GMG", "Chance", "Fair", "num bp-price", "Edge", "Hit", "bp-why"])
            if total > 40:
                page.evaluate("() => document.querySelector('#bp-content .phone-more').click()")
                self.assertEqual(page.evaluate(shown), total)
                page.tap('#bp-content th[data-sort="chance"]')
                self.assertEqual(page.evaluate(shown), total)  # stays open through a redraw
        finally:
            page.close()

    def test_a_computer_keeps_the_best_plays_table(self):
        page = SITE.open("best-plays.html")
        try:
            page.wait_for_selector("#bp-content tbody tr")
            got = page.evaluate("() => [getComputedStyle(document.querySelector('#bp-content tbody tr')).display, [...document.querySelectorAll('#bp-content tbody tr')].filter((r) => !r.offsetHeight).length, document.querySelector('.phone-more')?.offsetWidth || 0]")
            self.assertEqual(got, ["table-row", 0, 0])
        finally:
            page.close()

    def test_a_tap_opens_the_summary_card_big_and_its_buttons_work_there(self):
        for path in ("game-overview.html", "index.html", "player-props.html"):
            page = open_phone(path, "#matchup-row .matchup-card")
            try:
                page.evaluate("() => document.querySelector('#matchup-row .matchup-card').click()")
                page.evaluate("() => document.querySelector('[data-view=\"summary\"]').click()")
                page.wait_for_selector("#summary-card .sc-inner")
                page.wait_for_timeout(300)
                state = "() => { const c = document.getElementById('summary-card'); return [!!c.closest('#card-zoom'), Number(c.style.zoom), document.querySelectorAll('#summary-card').length]; }"
                inside, small, _ = page.evaluate(state)
                self.assertFalse(inside)
                self.assertLess(small, 0.35)
                page.locator("#summary-card").scroll_into_view_if_needed()
                page.tap("#summary-card")
                inside, big, cards = page.evaluate(state)
                self.assertTrue(inside, path)
                self.assertGreater(big, 0.7)
                self.assertEqual(cards, 1)
                if path == "game-overview.html" and page.locator("#summary-card .gs-pick-side").count():
                    page.evaluate("() => document.querySelector('#summary-card .gs-pick-side').click()")
                    self.assertTrue(page.evaluate(state)[0])  # its own click, not another "bigger"
                page.tap(".card-zoom-close")
                inside, again, cards = page.evaluate(state)
                self.assertFalse(inside)
                self.assertAlmostEqual(again, small, places=2)
                self.assertEqual(cards, 1)
            finally:
                page.close()

    def test_a_computer_never_opens_the_viewer(self):
        page = SITE.open("game-overview.html")
        try:
            page.wait_for_selector("#matchup-row .matchup-card")
            page.evaluate("() => { document.querySelector('#matchup-row .matchup-card').click(); document.querySelector('[data-view=\"summary\"]').click(); }")
            page.wait_for_selector("#summary-card .sc-inner")
            page.evaluate("() => document.querySelector('#summary-card .sc-inner').click()")
            self.assertEqual(page.locator("#card-zoom").count(), 0)
        finally:
            page.close()


class TopBar(unittest.TestCase):
    def test_only_the_menu_row_stays_when_you_scroll(self):
        page = open_phone("game-overview.html", "#matchup-row .matchup-card")
        try:
            self.assertEqual(page.evaluate("() => document.querySelector('.topbar').getBoundingClientRect().top"), 0)
            page.evaluate("() => window.scrollTo(0, 600)")
            page.wait_for_timeout(100)
            nav, bar = page.evaluate("() => ['.page-nav', '.topbar'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top, r.bottom]; })")
            self.assertGreaterEqual(nav[0], 0)
            self.assertLess(bar[1], 75)
            page.tap(".nfl-trigger")
            self.assertTrue(page.locator(".nfl-menu").is_visible())
        finally:
            page.close()


class TouchNotes(unittest.TestCase):
    def setUp(self):
        self.page = open_phone("support.html", "main")
        self.page.evaluate(CELLS)

    def tearDown(self):
        self.page.close()

    def hold(self, selector, ms=600):
        box = self.page.locator(selector).bounding_box()
        cdp = PHONE.new_cdp_session(self.page)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": box["x"] + 10, "y": box["y"] + 10}]})
        self.page.wait_for_timeout(ms)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        self.page.wait_for_timeout(60)

    def test_a_tap_on_a_plain_cell_shows_its_note_and_the_next_tap_closes_it(self):
        self.page.tap("#t-plain")
        self.assertEqual(self.page.evaluate(NOTE), "Plain note")
        r = self.page.evaluate("() => { const r = document.querySelector('.touch-note').getBoundingClientRect(); return [r.left, r.right, r.top]; }")
        self.assertTrue(r[0] >= 0 and r[1] <= 390 and r[2] >= 0, r)
        self.page.touchscreen.tap(300, 700)
        self.assertIsNone(self.page.evaluate(NOTE))

    def test_a_tap_that_already_does_something_still_does_only_that(self):
        self.page.tap("#t-btn")
        self.assertIsNone(self.page.evaluate(NOTE))
        self.page.tap("#t-in")
        self.assertIsNone(self.page.evaluate(NOTE))
        self.assertEqual(self.page.evaluate("() => window.hits"), ["t-btn", "t-row"])

    def test_a_column_header_sorts_and_says_what_it_is(self):
        self.page.tap("#t-th")
        self.assertEqual(self.page.evaluate(NOTE), "Header note")
        self.assertEqual(self.page.evaluate("() => window.hits"), ["t-th"])

    def test_press_and_hold_shows_the_note_without_pressing_the_button(self):
        for sel, text in (("#t-btn", "Button note"), ("#t-in", "Row note")):
            self.hold(sel)
            self.assertEqual(self.page.evaluate(NOTE), text)
        self.assertEqual(self.page.evaluate("() => window.hits"), [])

    def test_a_mouse_never_gets_one(self):
        page = SITE.open("game-overview.html")
        try:
            page.evaluate(CELLS)
            page.click("#t-plain")
            page.click("#t-th")
            self.assertIsNone(page.evaluate(NOTE))
        finally:
            page.close()


if __name__ == "__main__":
    unittest.main()
