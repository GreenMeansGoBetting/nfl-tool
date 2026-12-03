"""Phones: every button on the screen, and hover notes that open by touch.

2026-12-03, the phone overhaul's first step. What is pinned:
* no button or link sits past the edge of a phone (the NBA prop pages' last two
  tabs, three of Slate Standouts' categories and NHL Best Plays' Goalie saves did:
  the page can't scroll sideways, so nobody could reach them);
* scrolled down, only the top bar's menu row stays on a phone's screen;
* a tap on a plain cell shows its title note; where a tap already does something it
  still does only that, and press-and-hold shows the note; a mouse never sees one."""
import unittest

from helpers import SAMPLE_BUILT_UTC  # first: puts tools/ on the import path  # noqa: F401

from site_browser import SiteBrowser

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
