"""My Plays (site/my-plays.js) and the NHL pages' save box (nhl/nhl-common.js),
run in a real browser on the saved NFL and NHL samples.

What is pinned (the owner, 2026-10-20: "a checkbox to all plays across the site",
every sport's plays in one tab by Promo Tools, self-grading, nothing saved before
changing): the NFL list stays where it was and shows up here as it is; an NHL
play saved from a page grades itself from the team's box score (shots, goals,
points, saves, Line Stacks; a player who didn't play is a Void); the sport filter
and the record; a hand result beats the grade; a stack's price can be typed in;
the NHL box saves the play without opening the row; and My Plays is its own
button in the top menu.

The Parlay Wheel (the owner, 2026-10-21: the old NFL-only Possible Plays page
goes, the wheel comes here and "prompt[s] users to select what they want in
their wheel", any sport): the button asks which plays go on it (sport, day,
type, single plays; rows checked in the list start it), a game is one sport's
matchup on one day, and the column headers sort the list."""
import unittest
from urllib.parse import quote

from helpers import nhl_data  # first: puts tools/ on the import path  # noqa: F401

from site_browser import SiteBrowser

SITE = None
# OTT @ NJD on 2026-10-12, final 4-1 (the NHL sample). NJD's file has:
# 8479996: 0 G, 0 A, 3 SOG; 8480002: 0 G, 0 A, 3 SOG; goalie 8482076: 19 shots, 3 goals (16 saves);
# 8476474 didn't play that night.
GAME = {"date": "2026-10-12", "game_id": "2026020088", "matchup": "OTT @ NJD", "sport": "nhl", "team": "NJD"}
NHL_PLAYS = [
    {**GAME, "id": "nhl:sog:2026020088:8479996", "market": "sog", "category": "Shots on goal", "player_id": "8479996", "side": "over", "line": 2.5, "odds": -120, "description": "A Over 2.5 SOG"},
    {**GAME, "id": "nhl:pts:2026020088:8479996", "market": "pts", "category": "Points", "player_id": "8479996", "side": "over", "line": 0.5, "odds": 110, "description": "A Over 0.5 points"},
    {**GAME, "id": "nhl:saves:2026020088:8482076", "market": "saves", "category": "Saves", "player_id": "8482076", "side": "under", "line": 22.5, "odds": -110, "description": "G Under 22.5 saves"},
    {**GAME, "id": "nhl:goal:2026020088:8476474", "market": "goal", "category": "Anytime goal", "player_id": "8476474", "odds": 300, "description": "C anytime goal"},
    {**GAME, "id": "nhl:stack:2026020088:8479996-8480002", "market": "stack", "category": "Line stack", "player_id": None, "odds": None,
     "description": "A + B (1+ point each)", "legs": [{"id": "8479996", "name": "A", "team": "NJD"}, {"id": "8480002", "name": "B", "team": "NJD"}]},
]
NFL_PLAYS = [
    {"id": "Josh Allen_Anytime TD_99", "week": 99, "matchup": "BUF @ KC", "category": "Anytime TD", "team": "BUF",
     "description": "Josh Allen", "odds": "+200", "book": None, "result": "win", "result_source": "manual"},
]
RESULTS = """() => Object.fromEntries([...loadPossiblePlays(), ...loadNhlPlays()].map((p) => [p.id, p.result || null]))"""


def setUpModule():
    global SITE
    SITE = SiteBrowser()


def tearDownModule():
    if SITE:
        SITE.close()


def open_my_plays():
    page = SITE.open("my-plays.html")
    page.evaluate("""([nfl, nhl]) => { localStorage.setItem('nfl-tool.possible-plays.v1', JSON.stringify(nfl)); localStorage.setItem('nfl-tool.nhl-plays.v1', JSON.stringify(nhl)); }""", [NFL_PLAYS, NHL_PLAYS])
    page.reload()
    page.wait_for_function("() => loadNhlPlays().some((p) => p.result)")
    page.wait_for_selector(".mp-table")
    return page


class MyPlays(unittest.TestCase):
    def test_nhl_plays_grade_from_the_box_score(self):
        page = open_my_plays()
        try:
            results = page.evaluate(RESULTS)
            self.assertEqual(results["nhl:sog:2026020088:8479996"], "win")  # 3 shots over 2.5
            self.assertEqual(results["nhl:pts:2026020088:8479996"], "loss")  # no points
            self.assertEqual(results["nhl:saves:2026020088:8482076"], "win")  # 16 saves under 22.5
            self.assertEqual(results["nhl:goal:2026020088:8476474"], "void")  # didn't play
            self.assertEqual(results["nhl:stack:2026020088:8479996-8480002"], "loss")
            self.assertEqual(results["Josh Allen_Anytime TD_99"], "win")  # the NFL list, as it was
        finally:
            page.close()
        self.assertEqual(SITE.errors, [])

    def test_an_assists_play_from_the_player_card_grades(self):
        # The NHL player card's Odds tab saves Assists too (2026-10-21): 8479996 had no assists.
        play = {**GAME, "id": "nhl:ast:2026020088:8479996", "market": "ast", "category": "Assists", "player_id": "8479996",
                "side": "over", "line": 0.5, "odds": 150, "description": "A Over 0.5 assists"}
        page = SITE.open("my-plays.html")
        try:
            page.evaluate("(plays) => localStorage.setItem('nfl-tool.nhl-plays.v1', JSON.stringify(plays))", [play])
            page.reload()
            page.wait_for_function("() => loadNhlPlays().some((p) => p.result)")
            self.assertEqual(page.evaluate("() => loadNhlPlays()[0].result"), "loss")
        finally:
            page.evaluate("() => localStorage.removeItem('nfl-tool.nhl-plays.v1')")
            page.close()

    def test_a_goals_ladder_play_grades_on_its_line(self):
        # 2026-11-02: the NHL ladders save 2+ goals / a hat trick as a goal play with a line (an over his
        # goals); anytime has none. One goal: anytime wins, 2+ loses; two goals: 2+ wins, a hat trick loses.
        anytime = {**GAME, "game_id": "2026019999", "id": "nhl:goal:2026019999:1", "market": "goal", "player_id": "1", "odds": 150}
        two = {**anytime, "id": "nhl:goal:2026019999:1:o1.5", "side": "over", "line": 1.5}
        hat = {**anytime, "id": "nhl:goal:2026019999:1:o2.5", "side": "over", "line": 2.5}
        page = SITE.open("my-plays.html")
        try:
            got = page.evaluate("""(plays) => {
                const real = nhlGameRow;
                try {
                    return [1, 2].map((g) => { nhlGameRow = () => ({ g, a: 0, sog: 4 }); return plays.map(gradeNhlPlay); });
                } finally { nhlGameRow = real; }
            }""", [anytime, two, hat])
            self.assertEqual(got, [["win", "loss", "loss"], ["win", "win", "loss"]])
        finally:
            page.close()

    def test_a_no_goal_play_wins_when_he_doesnt_score(self):
        # a member, 2026-10-23: the Under side of Goals. No goal = under 0.5 goals, its own play (":no").
        no = {**GAME, "game_id": "2026019999", "id": "nhl:goal:2026019999:1:no", "market": "goal", "category": "No goal",
              "player_id": "1", "side": "under", "line": 0.5, "odds": -300, "description": "A no goal"}
        page = SITE.open("my-plays.html")
        try:
            got = page.evaluate("""(play) => {
                const real = nhlGameRow;
                try {
                    return [0, 1, 2].map((g) => { nhlGameRow = () => ({ g, a: 0, sog: 4 }); return gradeNhlPlay(play); });
                } finally { nhlGameRow = real; }
            }""", no)
            self.assertEqual(got, ["win", "loss", "loss"])
        finally:
            page.close()

    def test_a_game_off_the_schedule_still_grades(self):
        # nhl/data.json's schedule starts yesterday, so a play two days old has no
        # schedule game: it grades from the box score (it stayed Pending, 2026-10-27).
        old = {**GAME, "game_id": "2026019999", "id": "nhl:sog:2026019999:8479996", "market": "sog", "category": "Shots on goal",
               "player_id": "8479996", "side": "over", "line": 2.5, "odds": -120, "description": "A Over 2.5 SOG"}
        unplayed = {**old, "date": "2026-09-01", "game_id": "2026019998", "id": "nhl:sog:2026019998:8479996"}  # no NJD box score that day
        page = SITE.open("my-plays.html")
        try:
            page.evaluate("(plays) => localStorage.setItem('nfl-tool.nhl-plays.v1', JSON.stringify(plays))", [old, unplayed])
            page.reload()
            page.wait_for_function("() => loadNhlPlays().some((p) => p.result)")
            results = page.evaluate("() => Object.fromEntries(loadNhlPlays().map((p) => [p.id, p.result || null]))")
            self.assertEqual(results, {old["id"]: "win", unplayed["id"]: None})
        finally:
            page.evaluate("() => localStorage.removeItem('nfl-tool.nhl-plays.v1')")
            page.close()
        self.assertEqual(SITE.errors, [])

    def test_best_plays_short_labels_grade(self):
        # NFL Best Plays saves props as "Rec Yds", "Pass Att"... (they stayed Pending, 2026-10-27).
        # The sample: Trey McBride, week 5, 66 receiving yards.
        play = {"id": "5_receiving_yards_ARI_Trey McBride_over", "week": 5, "matchup": "ARI @ DET", "category": "Rec Yds",
                "team": "ARI", "description": "Trey McBride Over 60.5", "odds": "-110"}
        page = SITE.open("my-plays.html")
        try:
            page.evaluate("(plays) => localStorage.setItem('nfl-tool.possible-plays.v1', JSON.stringify(plays))", [play])
            page.reload()
            page.wait_for_function("() => loadPossiblePlays().some((p) => p.result)")
            self.assertEqual(page.evaluate("() => loadPossiblePlays()[0].result"), "win")
        finally:
            page.evaluate("() => localStorage.removeItem('nfl-tool.possible-plays.v1')")
            page.close()

    def test_sport_filter_record_and_hand_results(self):
        page = open_my_plays()
        try:
            self.assertEqual(page.locator(".mp-table tbody tr").count(), 6)
            page.click('.mp-sport[data-sport="nhl"]')
            self.assertEqual(page.locator(".mp-table tbody tr").count(), 5)
            # 2-2 (the stack has no price yet, so no units for it), the void apart.
            summary = page.inner_text(".mp-summary")
            self.assertIn("2-2-1", summary)
            # A hand result beats the grade; clicking it again gives the grade back.
            sel = '.result-override-btn[data-id="nhl%3Apts%3A2026020088%3A8479996"][data-result="win"]'
            page.click(sel)
            self.assertEqual(page.evaluate(RESULTS)["nhl:pts:2026020088:8479996"], "win")
            page.click(sel)
            self.assertEqual(page.evaluate(RESULTS)["nhl:pts:2026020088:8479996"], "loss")
            # The stack's price, typed in, counts in the units.
            page.fill(".mp-price", "+450")
            page.press(".mp-price", "Enter")
            self.assertEqual(page.evaluate("() => loadNhlPlays().find((p) => p.market === 'stack').odds"), 450)
            # Photo Export: the same card, the NHL plays with their results.
            page.click("#photo-export-btn")
            self.assertTrue(page.is_checked("#pe-show-results"))
            self.assertEqual(page.locator("#plays-export-card .pe-row").count(), 5)
            self.assertEqual(page.locator("#plays-export-card .pe-row-win").count(), 2)
            self.assertIn("NHL", page.inner_text("#plays-export-card .pe-title"))
        finally:
            page.close()
        self.assertEqual(SITE.errors, [])

    def test_checked_plays_grade_and_delete_together(self):
        # Members, 2026-11-24/25: "if you check all or specific plays a way to delete", "mass grade bets",
        # "a clear all plays button ... I like to reset it each day".
        page = open_my_plays()
        try:
            pts, nfl = "nhl:pts:2026020088:8479996", "Josh Allen_Anytime TD_99"
            self.assertIn("Delete All Shown (6)", page.inner_text(".mp-bulk"))  # nothing checked yet
            for pid in (pts, nfl):
                page.check(f'.mp-select[data-id="{quote(pid, safe="")}"]')
            self.assertIn("2 Checked", page.inner_text(".mp-bulk"))
            page.click('.mp-bulk-result[data-result="push"]')
            got = page.evaluate(RESULTS)
            self.assertEqual((got[pts], got[nfl]), ("push", "push"))
            self.assertEqual(got["nhl:sog:2026020088:8479996"], "win")  # an unchecked play keeps its grade
            # Auto Grade drops the hand results: the NHL play grades from its box score again (no point: a
            # loss), the NFL play's week isn't on the schedule, so it waits
            page.click('.mp-bulk-result[data-result="auto"]')
            got = page.evaluate(RESULTS)
            self.assertEqual((got[pts], got[nfl]), ("loss", None))
            # Delete asks first; saying no keeps everything
            page.once("dialog", lambda d: d.dismiss())
            page.click("#mp-delete-checked")
            self.assertEqual(page.locator(".mp-table tbody tr").count(), 6)
            page.once("dialog", lambda d: d.accept())
            page.click("#mp-delete-checked")
            self.assertEqual(page.locator(".mp-table tbody tr").count(), 4)
            self.assertNotIn(pts, page.evaluate(RESULTS))
            self.assertEqual(page.evaluate("() => loadPossiblePlays().length"), 0)
            # Delete All Shown takes only what the filters show: the NHL plays, here
            page.click('.mp-sport[data-sport="nhl"]')
            page.evaluate("() => localStorage.setItem('nfl-tool.possible-plays.v1', JSON.stringify([{ id: 'Keep Me_Anytime TD_99', week: 99, matchup: 'BUF @ KC', category: 'Anytime TD', team: 'BUF', description: 'Keep Me', odds: '+300' }]))")
            page.evaluate("() => render()")
            page.once("dialog", lambda d: d.accept())
            page.click("#mp-delete-shown")
            self.assertEqual(page.evaluate("() => [loadNhlPlays().length, loadPossiblePlays().length]"), [0, 1])
        finally:
            page.close()
        self.assertEqual(SITE.errors, [])

    def test_a_unit_size_shows_results_in_dollars(self):
        # A member, 2026-11-24: "a way to update unit size and or offer ability to $ amount vs units".
        # The units still decide the stakes (tiered by price); a unit size only turns them into dollars.
        page = open_my_plays()
        try:
            self.assertIn("+2.74u", page.inner_text(".mp-summary"))  # no unit size: units, as before
            self.assertIn("Set Unit Size", page.inner_text("#mp-unit-btn"))
            page.evaluate("() => localStorage.setItem('nfl-tool.settings.v1', JSON.stringify({ unit: 50 }))")
            page.reload()
            page.wait_for_selector(".mp-table")
            summary = page.inner_text(".mp-summary")
            self.assertIn("+$137", summary)  # 2.74u x $50
            self.assertIn("+2.74u", summary)  # the units stay beside it
            self.assertIn("1 Unit = $50", page.inner_text("#mp-unit-btn"))
            self.assertIn("Won / Lost", page.text_content(".mp-table thead"))
            cells = page.evaluate("() => [...document.querySelectorAll('.mp-table tbody tr')].map((r) => r.children[7].textContent.trim())")
            self.assertIn("+$100", cells)  # Josh Allen at +200, 1u
            self.assertIn("+$41.67", cells)  # a -120 winner: cents when there are some
            self.assertIn("-$50", cells)
            page.click("#photo-export-btn")
            self.assertIn("+$137", page.inner_text("#plays-export-card .pe-head"))
            self.assertEqual(page.evaluate("() => [fmtDollars(-0.001), fmtDollars(1234.5), fmtUnits(-1)]"), ["+$0", "+$1,234.50", "-$50"])
        finally:
            page.evaluate("() => localStorage.removeItem('nfl-tool.settings.v1')")
            page.close()
        self.assertEqual(SITE.errors, [])

    def test_type_in_the_price_you_got(self):
        # A member, 2026-11-09: the site saved -130, Novig gave him +105; the record grades on his price.
        page = open_my_plays()
        try:
            page.click('.mp-edit-price[data-id="nhl%3Asog%3A2026020088%3A8479996"]')
            page.fill(".mp-price-edit", "+105")
            page.press(".mp-price-edit", "Enter")
            got = page.evaluate("() => { const p = loadNhlPlays().find((x) => x.market === 'sog'); return [p.odds, p.odds_site]; }")
            self.assertEqual(got, [105, -120])
            self.assertEqual(page.locator(".mp-price-edit").count(), 0)  # the box closes
            self.assertIn("-120", page.get_attribute(".mp-odds-mine", "title"))
        finally:
            page.close()
        self.assertEqual(SITE.errors, [])

    def test_my_plays_is_its_own_button(self):
        page = open_my_plays()
        try:
            self.assertEqual(page.evaluate("() => [...document.querySelectorAll('.page-nav .page-nav-current')].map((a) => a.dataset.sport)"), ["mine"])
            self.assertEqual(page.get_attribute(".page-nav .mine-trigger", "href"), "/my-plays.html")
        finally:
            page.close()


class ParlayWheel(unittest.TestCase):
    PICKED = "() => [...document.querySelectorAll('.wp-play:checked')].map((b) => decodeURIComponent(b.dataset.id))"

    def test_the_wheel_asks_which_plays_then_spins_one_leg_per_game(self):
        page = open_my_plays()
        try:
            page.click("#mp-wheel-btn")
            # Every play here is graded, so "Pending Plays Only" starts with none.
            self.assertEqual(page.locator(".wp-play").count(), 0)
            page.click("#wp-pending")
            self.assertEqual(len(page.evaluate(self.PICKED)), 6)
            self.assertIn("2</b> games", page.inner_html(".wp-foot"))  # NFL BUF @ KC and NHL OTT @ NJD
            # Sport, then type, then one play by hand.
            page.click('.wp-sport[data-sport="nhl"]')
            self.assertEqual(len(page.evaluate(self.PICKED)), 5)
            page.click('.wp-type[data-type="nhl%3ASaves"]')
            self.assertNotIn("nhl:saves:2026020088:8482076", page.evaluate(self.PICKED))
            page.click('.wp-play[data-id="nhl%3Asog%3A2026020088%3A8479996"]')
            self.assertEqual(len(page.evaluate(self.PICKED)), 3)
            page.click("#wp-next")
            legs = "() => [...document.querySelectorAll('#wheel-legs-select option')].map((x) => x.value)"
            # Yes SGP: every play can be a leg, even three from one game.
            page.click('.wheel-sgp-btn[data-sgp="true"]')
            self.assertEqual(page.evaluate(legs), ["1", "2", "3"])
            # No SGP (the default): one game left, so one leg at most.
            page.click('.wheel-sgp-btn[data-sgp="false"]')
            self.assertEqual(page.evaluate(legs), ["1"])
            page.click("#wheel-start-btn")
            self.assertEqual(page.locator("#wheel-spinner svg path").count(), 3)
            page.click("#wheel-spin-btn")
            page.wait_for_selector("#wheel-restart-btn", timeout=10000)
            self.assertEqual(page.locator(".wheel-slip li").count(), 1)
            self.assertIn("Parlay complete", page.inner_text("#wheel-arena"))
            page.click("#wheel-restart-btn")
            page.wait_for_selector(".wp-picker")
        finally:
            page.close()
        self.assertEqual(SITE.errors, [])

    def test_checked_rows_start_the_wheel_and_both_sports_share_one(self):
        page = open_my_plays()
        try:
            for pid in ["Josh Allen_Anytime TD_99", "nhl:sog:2026020088:8479996"]:
                page.check(f'.mp-select[data-id="{pid.replace(":", "%3A").replace(" ", "%20")}"]')
            page.click("#mp-wheel-btn")
            self.assertEqual(sorted(page.evaluate(self.PICKED)), ["Josh Allen_Anytime TD_99", "nhl:sog:2026020088:8479996"])
            page.click("#wp-next")
            page.select_option("#wheel-legs-select", "2")
            page.click("#wheel-start-btn")
            self.assertEqual(page.locator("#wheel-spinner svg path").count(), 2)  # two slices, two games
        finally:
            page.close()
        self.assertEqual(SITE.errors, [])


class Sorting(unittest.TestCase):
    def test_a_column_header_sorts_and_flips(self):
        page = open_my_plays()
        odds = "() => [...document.querySelectorAll('.mp-table tbody tr')].map((r) => (r.children[6].querySelector('.mp-odds') || r.children[6]).textContent.trim())"  # the price, not its pencil
        try:
            page.click('.mp-sort[data-sort="odds"]')
            self.assertEqual(page.evaluate(odds)[:2], ["+300", "+200"])  # longest first
            page.click('.mp-sort[data-sort="odds"]')
            self.assertEqual(page.evaluate(odds)[1], "-120")
            page.click('.mp-sort[data-sort="sport"]')
            self.assertEqual(page.locator(".mp-table tbody tr").count(), 6)
            self.assertEqual(page.evaluate("() => document.querySelector('.mp-table tbody tr td:nth-child(2)').textContent"), "NFL")
        finally:
            page.close()
        self.assertEqual(SITE.errors, [])


class SaveBox(unittest.TestCase):
    def test_the_goals_page_box_saves_the_play_without_opening_the_row(self):
        page = SITE.open("nhl/goals.html")
        try:
            page.wait_for_function("() => typeof GOALS !== 'undefined' && GOALS !== null && !document.getElementById('shots-app').hidden")
            page.evaluate("() => { dayIndex = days().indexOf('2026-10-13'); render(); }")  # tonight in the sample: priced, not started
            page.evaluate("() => localStorage.removeItem('nfl-tool.nhl-plays.v1')")
            box = page.locator(".nhl-play-toggle").first
            row_key = box.evaluate("(b) => b.closest('.shots-row').dataset.row")
            box.click()
            saved = page.evaluate("() => loadNhlPlays()")
            self.assertEqual(len(saved), 1)
            game_id, player_id = row_key.split(":")
            self.assertEqual(saved[0]["id"], f"nhl:goal:{game_id}:{player_id}")
            self.assertEqual((saved[0]["sport"], saved[0]["market"], saved[0]["game_id"]), ("nhl", "goal", game_id))
            self.assertIsNotNone(saved[0]["odds"])
            self.assertEqual(page.evaluate("() => goalsView.open"), None)
            box.click()
            self.assertEqual(page.evaluate("() => loadNhlPlays()"), [])
        finally:
            page.close()
        self.assertEqual(SITE.errors, [])


class NbaPlays(unittest.TestCase):
    """NBA First Basket plays (saved from the every-book window) grade from nba/data.json first_basket.results;
    the player card's other markets from nba/props.json's game logs."""

    def test_first_basket_plays_grade_from_who_scored_first(self):
        game = {"sport": "nba", "market": "first_basket", "category": "First Basket", "date": "2026-10-21", "game_id": "77",
                "matchup": "BBB @ AAA", "team": "AAA", "logo": "", "color": "#336699"}
        plays = [{**game, "id": "nba:fb:77:12", "player_id": "12", "odds": 500, "book": "draftkings", "description": "P12 first basket"},
                 {**game, "id": "nba:fb:77:10", "player_id": "10", "odds": 800, "book": "fanduel", "description": "P10 first basket"},
                 {**game, "id": "nba:fb:78:10", "game_id": "78", "player_id": "10", "odds": 800, "book": "fanduel", "description": "P10 first basket"}]
        SITE.nba = {"first_basket": {"results": {"77": "12"}}}
        page = SITE.open("my-plays.html")
        try:
            page.evaluate("(plays) => localStorage.setItem('nfl-tool.nba-plays.v1', JSON.stringify(plays))", plays)
            page.reload()
            page.wait_for_function("() => loadNbaPlays().some((p) => p.result)")
            results = page.evaluate("() => Object.fromEntries(loadNbaPlays().map((p) => [p.id, p.result || null]))")
            self.assertEqual(results, {"nba:fb:77:12": "win", "nba:fb:77:10": "loss", "nba:fb:78:10": None})
            self.assertIn("P12 first basket", page.inner_text(".mp-table"))
        finally:
            SITE.nba = None
            page.evaluate("() => localStorage.removeItem('nfl-tool.nba-plays.v1')")
            page.close()

    def test_grading_keeps_plays_the_profile_brings_in_while_it_loads(self):
        # 2026-11-20: My Plays read the NBA list, waited for nba/data.json, then saved its graded
        # copy of the OLD list over the plays the profile had brought in meanwhile (checked that
        # morning on the NBA site), and that copy went back up to the profile.
        game = {"sport": "nba", "market": "first_basket", "category": "First Basket", "game_id": "77",
                "matchup": "BBB @ AAA", "team": "AAA", "logo": "", "color": "#336699", "odds": 500, "book": "draftkings"}
        yesterday = {**game, "id": "nba:fb:77:12", "date": "2026-10-21", "player_id": "12", "description": "P12 first basket"}
        this_morning = {**game, "id": "nba:fb:90:10", "game_id": "90", "date": "2026-10-22", "player_id": "10", "description": "P10 first basket"}
        SITE.nba = {"first_basket": {"results": {"77": "12"}}}
        page = SITE.open("my-plays.html")
        held, hold = [], [True]
        page.route("**/nba/data.json", lambda r: held.append(r) if hold[0] else r.fallback())
        try:
            page.evaluate("(plays) => localStorage.setItem('nfl-tool.nba-plays.v1', JSON.stringify(plays))", [yesterday])
            page.reload()
            while not held:
                page.wait_for_timeout(20)
            # the profile answers while nba/data.json is still loading
            page.evaluate("(plays) => localStorage.setItem('nfl-tool.nba-plays.v1', JSON.stringify(plays))", [yesterday, this_morning])
            hold[0] = False
            for r in held:
                r.fallback()
            page.wait_for_function("() => loadNbaPlays().some((p) => p.result)")
            results = page.evaluate("() => Object.fromEntries(loadNbaPlays().map((p) => [p.id, p.result || null]))")
            self.assertEqual(results, {"nba:fb:77:12": "win", "nba:fb:90:10": None})
        finally:
            SITE.nba = None
            page.evaluate("() => localStorage.removeItem('nfl-tool.nba-plays.v1')")
            page.close()

    def test_player_card_plays_grade_from_this_seasons_box_scores(self):
        # The NBA player card's Odds tab (2026-10-21): any market, graded from nba/props.json's game log.
        fields = ["date", "game", "opp", "home", "start", "min", "pts", "fga", "fg3m", "fg3a", "fta",
                  "fgm", "ftm", "reb", "ast", "stl", "blk", "tov", "pf", "pm", "score", "opp_score"]
        game = {"sport": "nba", "date": "2026-10-21", "game_id": "77", "matchup": "BBB @ AAA", "team": "AAA",
                "logo": "", "color": "#336699", "book": "draftkings", "odds": -110}
        plays = [{**game, "id": "nba:points:77:10", "market": "points", "category": "Points", "player_id": "10", "side": "over", "line": 24.5, "description": "P10 Over 24.5 points"},
                 {**game, "id": "nba:pra:77:10", "market": "pra", "category": "Pts + Reb + Ast", "player_id": "10", "side": "under", "line": 40.5, "description": "P10 Under 40.5 PRA"},
                 {**game, "id": "nba:threes:77:10", "market": "threes", "category": "3-Pointers Made", "player_id": "10", "side": "over", "line": 3, "description": "P10 Over 3 3s"},
                 {**game, "id": "nba:rebounds:77:11", "market": "rebounds", "category": "Rebounds", "player_id": "11", "side": "over", "line": 8.5, "description": "P11 Over 8.5 rebounds"},
                 {**game, "id": "nba:assists:78:10", "game_id": "78", "market": "assists", "category": "Assists", "player_id": "10", "side": "over", "line": 5.5, "description": "P10 Over 5.5 assists"},
                 # Yes / No (2026-11-20): 26 points and 9 rebounds is no double double
                 {**game, "id": "nba:double_double:77:10", "market": "double_double", "category": "Double Double", "player_id": "10", "side": "yes", "line": None, "description": "P10 Double Double Yes"},
                 {**game, "id": "nba:triple_double:77:10", "market": "triple_double", "category": "Triple Double", "player_id": "10", "side": "no", "line": None, "description": "P10 Triple Double No"},
                 {**game, "id": "nba:double_double:77:12", "market": "double_double", "category": "Double Double", "player_id": "12", "side": "yes", "line": None, "description": "P12 Double Double Yes"}]
        # P10 in game 77: 26 points, 9 rebounds, 7 assists (42 PRA), 3 threes; P11 didn't play; game 78 has no box score yet.
        # P12 in game 77: 12 points, 4 rebounds, 11 assists: a double double.
        row = ["2026-10-21", 77, "BBB", 1, 1, 34, 26, 18, 3, 8, 6, 9, 5, 9, 7, 1, 0, 2, 3, 5, 110, 104]
        SITE.nba = {"season": 2027, "schedule": [{"game_id": "77", "status": "final"}, {"game_id": "78", "status": "final"}], "first_basket": {"results": {}}}
        row12 = ["2026-10-21", 77, "BBB", 1, 1, 34, 12, 10, 0, 2, 2, 5, 2, 4, 11, 2, 0, 3, 1, 5, 110, 104]
        SITE.nba_props = {"seasons": {"2027": {"fields": fields, "players": {"10": {"name": "P10", "team": "AAA", "log": [row]},
                                                                              "12": {"name": "P12", "team": "AAA", "log": [row12]}}}}}
        page = SITE.open("my-plays.html")
        try:
            page.evaluate("(plays) => localStorage.setItem('nfl-tool.nba-plays.v1', JSON.stringify(plays))", plays)
            page.reload()
            page.wait_for_function("() => loadNbaPlays().some((p) => p.result)")
            results = page.evaluate("() => Object.fromEntries(loadNbaPlays().map((p) => [p.id, p.result || null]))")
            self.assertEqual(results, {"nba:points:77:10": "win", "nba:pra:77:10": "loss", "nba:threes:77:10": "push",
                                       "nba:rebounds:77:11": "void", "nba:assists:78:10": None,
                                       "nba:double_double:77:10": "loss", "nba:triple_double:77:10": "win",
                                       "nba:double_double:77:12": "win"})
        finally:
            SITE.nba = SITE.nba_props = None
            page.evaluate("() => localStorage.removeItem('nfl-tool.nba-plays.v1')")
            page.close()
        self.assertEqual(SITE.errors, [])

    def test_nba_game_off_the_schedule_still_grades(self):
        # nba/data.json's schedule starts yesterday: game 77 is off it but has a box
        # score, game 79 is still to come (a play two days old stayed Pending, 2026-10-27).
        fields = ["date", "game", "opp", "home", "start", "min", "pts", "fga", "fg3m", "fg3a", "fta",
                  "fgm", "ftm", "reb", "ast", "stl", "blk", "tov", "pf", "pm", "score", "opp_score"]
        game = {"sport": "nba", "date": "2026-10-21", "game_id": "77", "matchup": "BBB @ AAA", "team": "AAA",
                "logo": "", "color": "#336699", "book": "draftkings", "odds": -110, "market": "threes", "category": "3-Pointers Made",
                "player_id": "10", "side": "over", "line": 2.5}
        plays = [{**game, "id": "nba:threes:77:10", "description": "P10 Over 2.5 3s"},
                 {**game, "id": "nba:threes:79:10", "game_id": "79", "date": "2026-10-27", "description": "P10 Over 2.5 3s"}]
        row = ["2026-10-21", 77, "BBB", 1, 1, 34, 26, 18, 3, 8, 6, 9, 5, 9, 7, 1, 0, 2, 3, 5, 110, 104]
        SITE.nba = {"season": 2027, "schedule": [{"game_id": "79", "status": "scheduled"}], "first_basket": {"results": {}}}
        SITE.nba_props = {"seasons": {"2027": {"fields": fields, "players": {"10": {"name": "P10", "team": "AAA", "log": [row]}}}}}
        page = SITE.open("my-plays.html")
        try:
            page.evaluate("(plays) => localStorage.setItem('nfl-tool.nba-plays.v1', JSON.stringify(plays))", plays)
            page.reload()
            page.wait_for_function("() => loadNbaPlays().some((p) => p.result)")
            results = page.evaluate("() => Object.fromEntries(loadNbaPlays().map((p) => [p.id, p.result || null]))")
            self.assertEqual(results, {"nba:threes:77:10": "win", "nba:threes:79:10": None})
        finally:
            SITE.nba = SITE.nba_props = None
            page.evaluate("() => localStorage.removeItem('nfl-tool.nba-plays.v1')")
            page.close()
        self.assertEqual(SITE.errors, [])

if __name__ == "__main__":
    unittest.main()
