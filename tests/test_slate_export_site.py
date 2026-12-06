"""Export Slate (slate-export.js, owner only), run in a real browser.

The owner, 2026-12-06: sharing the slate to Discord meant 14 games x 2
Save image clicks. Export Slate makes one Game Pack per game: the Props
Summary card on the left and the TD Summary card on the right, each the very
same image its own Save image makes ("keep the integrity of what is presented
on both tools summary cards"), all in one ZIP.

The test browser has no internet, so html-to-image and JSZip are stood in for:
each frame's summaryCardPng draws a plain image the card's size, stamped with
the card it was handed, and a stand-in JSZip keeps the files it is given."""
import unittest

from helpers import nhl_data  # first: puts tools/ on the import path  # noqa: F401

from site_browser import SiteBrowser

SITE = None

STAND_INS = """() => {
  window.sxStamps = [];
  window.JSZip = class { constructor() { this.files = []; window.sxZip = this; }
    file(name, blob) { this.files.push({ name, blob }); }
    async generateAsync() { return new Blob(['zip']); } };
  const open = slateExportFrame;
  window.slateExportFrame = async (url) => {
    const frame = await open(url);
    frame.contentWindow.summaryCardPng = async (card) => {
      const title = card.querySelector('.sc-matchup')?.textContent.replace(/\\s+/g, ' ').trim();
      const kind = card.querySelector('.sc-brand-name')?.textContent;
      window.sxStamps.push({ kind, title, zoomed: card.style.zoom });
      const c = document.createElement('canvas');
      c.width = card.offsetWidth * 2;
      c.height = card.offsetHeight * 2;
      return c.toDataURL('image/png');
    };
    return frame;
  };
}"""


def setUpModule():
    global SITE
    SITE = SiteBrowser()


def tearDownModule():
    if SITE:
        SITE.close()


class ExportSlate(unittest.TestCase):
    def test_every_game_is_both_whole_cards_side_by_side_in_one_zip(self):
        page = SITE.open("index.html?view=summary")
        try:
            page.wait_for_selector("#slate-export-btn")
            page.evaluate("""() => {
                localStorage.setItem('nfl-tool.td-view.v1', 'season');
                localStorage.setItem('nfl-tool.props-view.v1', 'rushing');
                localStorage.removeItem('nfl-tool.selected-game.v1');
            }""")
            page.evaluate(STAND_INS)
            page.click("#slate-export-btn")
            page.click("[data-sx-pick='none']")
            self.assertEqual(page.inner_text("#sx-go"), "Export 0 Game Packs")
            chips = page.query_selector_all("#slate-export-modal .sx-game")
            self.assertGreaterEqual(len(chips), 2, "the sample week needs two games")
            chips[1].click()
            chips[0].click()
            want = [(c.get_attribute("data-away"), c.get_attribute("data-home")) for c in chips[:2]]
            self.assertEqual(page.inner_text("#sx-go"), "Export 2 Game Packs")
            with page.expect_download(timeout=90000) as dl:
                page.click("#sx-go")
            self.assertRegex(dl.value.suggested_filename, r"^Week \d+ Game Packs\.zip$")
            page.wait_for_function("() => !document.getElementById('slate-export-modal').classList.contains('sx-running')")
            self.assertIn("Saved 2 Game Packs", page.inner_text("#sx-status"))
            self.assertNotIn("Couldn't", page.inner_text("#sx-status"))

            files = page.evaluate("""async () => Promise.all(window.sxZip.files.map(async (f) => {
                const img = await createImageBitmap(f.blob);
                return { name: f.name, w: img.width, h: img.height };
            }))""")
            # kickoff order: the strip's own order, numbered from 01
            self.assertEqual([f["name"] for f in files], [f"0{i + 1} {a}-at-{h} Game Pack.png" for i, (a, h) in enumerate(want)])
            for f in files:
                self.assertEqual((f["w"], f["h"]), (1160 * 2 + 24 + 1160 * 2, 980 * 2), f["name"])

            # Each pack = the Props Summary then the TD Summary of THAT game.
            stamps = page.evaluate("window.sxStamps")
            names = page.evaluate("(games) => games.map(([a, h]) => [TEAM_NAMES[a] || a, TEAM_NAMES[h] || h])", want)
            self.assertEqual([s["kind"] for s in stamps], ["Props Summary", "TD Summary"] * 2)
            for i, s in enumerate(stamps):
                away, home = names[i // 2]
                self.assertIn(away, s["title"])
                self.assertIn(home, s["title"])

            # The hidden pages are gone and the member's own tab / game choices are back.
            self.assertEqual(page.evaluate("document.querySelectorAll('.sx-frame').length"), 0)
            self.assertEqual(page.evaluate("[localStorage.getItem('nfl-tool.td-view.v1'), localStorage.getItem('nfl-tool.props-view.v1'), localStorage.getItem('nfl-tool.selected-game.v1')]"), ["season", "rushing", None])
        finally:
            page.close()

    def test_members_never_see_the_button(self):
        page = SITE.open("player-props.html#summary")
        try:
            page.wait_for_selector("#slate-export-btn", state="attached")
            page.evaluate("() => document.documentElement.classList.remove('is-owner', 'local-dev')")
            self.assertEqual(page.evaluate("getComputedStyle(document.getElementById('slate-export-btn')).display"), "none")
            page.evaluate("() => document.documentElement.classList.add('is-owner')")
            self.assertNotEqual(page.evaluate("getComputedStyle(document.getElementById('slate-export-btn')).display"), "none")
        finally:
            page.close()

    def test_save_image_and_export_share_one_capture(self):
        # Save image goes through summaryCardPng, so a Game Pack half can never
        # drift from the single card.
        page = SITE.open("index.html?view=summary")
        try:
            src = page.evaluate("saveSummaryImage.toString()")
            self.assertIn("summaryCardPng(card)", src)
            self.assertNotIn("toPng(", src)
        finally:
            page.close()

    def test_toolbar_buttons_never_switch_the_td_data_tab(self):
        # Found 2026-12-06: the TD Summary toolbar's buttons share the tab
        # buttons' look (.view-toggle-btn), and TD Data treated every one as a
        # tab, so Hide TD Odds / Pick players switched to a tab named
        # "undefined" and blanked the page.
        page = SITE.open("index.html?view=summary")
        try:
            page.wait_for_selector("#summary-card .sc-inner", state="attached", timeout=20000)
            for btn in ("#summary-rail-btn", "#summary-pick-btn", "#slate-export-btn"):
                page.evaluate("(sel) => document.querySelector(sel).click()", btn)
                page.evaluate("() => document.querySelectorAll('.modal-overlay').forEach((m) => (m.hidden = true))")
                self.assertEqual(page.evaluate("[localStorage.getItem('nfl-tool.td-view.v1'), document.getElementById('view-summary').hidden]"), ["summary", False], btn)
            page.evaluate("() => document.querySelector('#summary-rail-btn').click()")  # put the column back
        finally:
            page.close()

    def test_no_page_errors(self):
        self.assertEqual(SITE.errors, [])


if __name__ == "__main__":
    unittest.main()
