"""Team bets in My Plays (book-odds.js linePlayBox, my-plays.js gradeLinePlay), in a real browser.

What is pinned (a member, 2026-12-31: "pick team spreads and money line to get on my plays"): a box
beside each side of the spread, total and moneyline on the NFL's Odds table, NBA Matchup Keys and Dunk
Digest and the NHL's The Line saves the play at the price shown; a started game takes no new play; every
sport's team bets grade from the final score, also once the game has left the schedule."""
import copy
import unittest

from helpers import site_data  # first: puts tools/ on the import path  # noqa: F401

from site_browser import SiteBrowser
from test_nba_digest_site import DATA as DIGEST_DATA

SITE = None
LINES = {"away_team_spread": 3.5, "home_team_spread": -3.5, "away_spread_odds": -105, "home_spread_odds": -115, "total_line": 220.5,
         "over_odds": -110, "under_odds": -108, "away_moneyline": 140, "home_moneyline": -160}
STORES = {"nfl": "nfl-tool.possible-plays.v1", "nba": "nfl-tool.nba-plays.v1", "nhl": "nfl-tool.nhl-plays.v1"}


def setUpModule():
    global SITE
    SITE = SiteBrowser()


def tearDownModule():
    if SITE:
        SITE.close()


def saved(page, sport):
    return page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || '[]')", STORES[sport])


class LinePlays(unittest.TestCase):
    def setUp(self):
        SITE.errors.clear()

    def tearDown(self):
        SITE.nba = SITE.nba_props = None
        page = SITE.context.new_page()
        page.goto(f"{SITE.origin}/version.json")
        page.evaluate("() => localStorage.clear()")
        page.close()
        self.assertEqual(SITE.errors, [])

    def nba_page(self, path, **game):
        data = copy.deepcopy(DIGEST_DATA)
        for g in data["schedule"]:
            g.update(LINES, **game)
        SITE.nba, SITE.nba_props = data, {"default": "2027", "seasons": {}, "research": {"players": {}}}
        return SITE.open(path)

    def test_nfl_odds_table_saves_and_the_pick_tracker_follows(self):
        page = SITE.open("game-overview.html")
        # the sample's one game still to play is BUF @ LA, week 5
        page.evaluate("""() => { const g = DATA.schedule.find((x) => x.week === 5 && x.away === 'BUF');
            document.getElementById('odds-content').innerHTML = renderOddsBar(g); renderPickTracker(g); }""")
        table = page.locator("#odds-content .line-toggle")
        self.assertEqual(table.count(), 6)
        ids = [table.nth(i).get_attribute("data-line-id") for i in range(6)]
        self.assertEqual(sorted(i.split("_", 4)[-1] for i in ids), ["moneyline_away", "moneyline_home", "spread_away", "spread_home", "total_over", "total_under"])
        page.evaluate("() => [...document.querySelectorAll('#odds-content .line-toggle')].find((b) => b.dataset.lineId.endsWith('spread_home')).click()")
        play, = saved(page, "nfl")
        self.assertEqual((play["category"], play["week"], play["matchup"]), ("Spread", 5, "BUF @ LA"))
        self.assertRegex(play["description"], r"^LA [+-]?[\d.]+$")
        self.assertRegex(play["odds"], r"^[+-]\d{3,}$")
        both = "() => [...document.querySelectorAll('.line-toggle')].filter((b) => b.dataset.lineId.endsWith('spread_home')).map((b) => b.checked)"
        self.assertEqual(page.evaluate(both), [True, True])
        # graded by the same rules as ever, from the id and the line in the text
        self.assertEqual(page.evaluate("""(p) => { const s = document.createElement('script'); s.src = 'plays-grading.js'; document.head.appendChild(s);
            return new Promise((r) => (s.onload = () => { const id = p.id.split('_spread_')[0];
              r([[0, 40], [40, 0]].map(([a, h]) => gradeGameLinePlay(p, [{ game_id: id, away_score: a, home_score: h }]))); })); }""", play), ["win", "loss"])
        page.evaluate("() => [...document.querySelectorAll('#section-picks .line-toggle')].find((b) => b.dataset.lineId.endsWith('spread_home')).click()")
        self.assertEqual(saved(page, "nfl"), [])
        self.assertEqual(page.evaluate(both), [False, False])
        page.close()

    def test_a_finished_nfl_game_takes_no_new_play(self):
        page = SITE.open("game-overview.html")
        self.assertEqual(page.evaluate("""() => { const g = DATA.schedule.find((x) => x.week === 5 && x.away_score !== null);
            return linePlayBox('nfl', g, 'moneyline', 'home', null, -120); }"""), "")
        page.close()

    def test_nba_matchup_keys_and_dunk_digest_save_the_same_play(self):
        page = self.nba_page("nba/dunk-digest.html")
        page.wait_for_selector("#dd-body .dd-game")
        self.assertEqual(page.locator('.dd-game[data-game="900"] .mk-line .line-toggle').count(), 6)
        for end in ("spread:900:away", "total:900:over", "moneyline:900:home"):
            page.locator(f'.line-toggle[data-line-id="nba:{end}"]').check()
        plays = {p["market"]: p for p in saved(page, "nba")}
        game = next(g for g in DIGEST_DATA["schedule"] if g["game_id"] == "900")
        self.assertEqual((plays["spread"]["description"], plays["spread"]["line"], plays["spread"]["odds"]), (f"{game['away']} +3.5", 3.5, -105))
        self.assertEqual((plays["total"]["description"], plays["total"]["team"], plays["total"]["odds"]), ("Over 220.5", None, -110))
        self.assertEqual((plays["moneyline"]["description"], plays["moneyline"]["odds"]), (f"{game['home']} ML", -160))
        page.close()
        page = self.nba_page("nba/matchup-keys.html")
        page.evaluate("() => selectGame('900')")
        page.wait_for_selector(".mk-top .line-toggle")
        self.assertEqual(sorted(page.evaluate("() => [...document.querySelectorAll('.mk-top .line-toggle:checked')].map((b) => b.dataset.lineId)")),
                         ["nba:moneyline:900:home", "nba:spread:900:away", "nba:total:900:over"])
        page.close()

    def test_a_started_nba_game_keeps_saved_boxes_only(self):
        page = self.nba_page("nba/dunk-digest.html")
        page.wait_for_selector("#dd-body .dd-game")
        page.locator('.line-toggle[data-line-id="nba:spread:900:away"]').check()
        # the page was open when the game tipped: the click does nothing
        page.evaluate("""() => { const b = document.querySelector('.line-toggle[data-line-id="nba:total:900:over"]'); b.dataset.start = Date.now() - 1000; b.click(); }""")
        self.assertEqual([p["id"] for p in saved(page, "nba")], ["nba:spread:900:away"])
        page.close()
        page = self.nba_page("nba/dunk-digest.html", lines_locked=True)
        page.wait_for_selector("#dd-body .dd-game")
        self.assertEqual(page.evaluate("() => [...document.querySelectorAll('.line-toggle')].map((b) => [b.dataset.lineId, b.checked, b.disabled])"),
                         [["nba:spread:900:away", True, True]])
        page.close()

    def test_nhl_line_saves_with_the_puck_line_named(self):
        page = SITE.open("nhl/index.html")
        page.wait_for_selector("#lines-content")
        html = page.evaluate("""(lines) => { const g = { ...DATA.schedule.find((x) => x.status !== 'final'), ...lines, lines_locked: false };
            renderLines(g); return g; }""", {**LINES, "total_line": 6.5, "away_team_spread": 1.5, "home_team_spread": -1.5})
        self.assertEqual(page.locator("#lines-content .line-toggle").count(), 6)
        page.locator(f'.line-toggle[data-line-id="nhl:spread:{html["game_id"]}:home"]').check()
        play, = saved(page, "nhl")
        self.assertEqual((play["category"], play["description"], play["odds"]), ("Puck Line", f"{html['home']} -1.5", -115))
        page.close()

    def test_no_price_no_box(self):
        page = SITE.open("nhl/index.html")
        self.assertEqual(page.evaluate("() => linePlayBox('nhl', { ...DATA.schedule.find((x) => x.status !== 'final'), lines_locked: false }, 'spread', 'home', -1.5, null)"), "")
        page.close()

    def grade(self, sport, plays):
        page = SITE.open("my-plays.html")
        page.evaluate("([k, p]) => localStorage.setItem(k, JSON.stringify(p))", [STORES[sport], plays])
        page.reload()
        load = {"nba": "loadNbaPlays", "nhl": "loadNhlPlays"}[sport]
        page.wait_for_function(f"() => {load}().some((p) => p.result)")
        return page, page.evaluate(f"() => Object.fromEntries({load}().map((p) => [p.id, p.result || null]))")

    @staticmethod
    def play(sport, market, gid, side, line, matchup, **more):
        team = None if market == "total" else matchup.split(" @ ")[side == "home"]
        return {"id": f"{sport}:{market}:{gid}:{side}", "sport": sport, "market": market, "category": market.title(), "game_id": gid, "matchup": matchup,
                "side": side, "line": line, "team": team, "odds": -110, "description": f"{side} {line}", "date": "2026-10-12", **more}

    def test_nhl_team_bets_grade_on_and_off_the_schedule(self):
        # OTT 4, NJD 1 on 2026-10-12
        def p(*args):
            return self.play("nhl", *args, "OTT @ NJD")
        page, results = self.grade("nhl", [p("moneyline", "2026020088", "away", None), p("spread", "2026020088", "home", 1.5), p("spread", "2026020088", "away", -1.5),
                                           p("total", "2026020088", "over", 5), p("total", "2026020088", "under", 5.5)])
        self.assertEqual(list(results.values()), ["win", "loss", "win", "push", "win"])
        self.assertEqual(page.locator(".mp-table tbody tr", has_text="OTT @ NJD over 5").locator("img").count(), 2)  # a total: both logos
        page.evaluate("async () => { nhlFiles.NJD = await getJson('nhl/players/NJD.json'); }")
        self.assertEqual(page.evaluate("() => nhlFinal({ matchup: 'OTT @ NJD', date: '2026-10-12' }, undefined)"), [4, 1])
        self.assertIsNone(page.evaluate("() => nhlFinal({ matchup: 'OTT @ NJD', date: '2026-12-25' }, undefined)"))
        page.close()

    def test_nba_team_bets_grade_from_schedule_recent_games_and_record(self):
        SITE.nba = {"season": 2027, "schedule": [{"game_id": "1", "status": "final", "away_score": 100, "home_score": 104}, {"game_id": "2", "status": "scheduled"}],
                    "recent_games": {"BBB": [{"game_id": "3", "pf": 90, "pa": 99}]}, "predictions": {"record": {"4": {"result": [120, 110]}}}}

        def p(*args):
            return self.play("nba", *args, "AAA @ BBB")
        page, results = self.grade("nba", [p("spread", "1", "away", 4), p("spread", "1", "home", -3.5), p("total", "1", "over", 204.5), p("moneyline", "2", "home", None),
                                           p("moneyline", "3", "away", None), p("spread", "4", "home", 9.5), p("total", "5", "over", 200.5)])
        self.assertEqual(results, {"nba:spread:1:away": "push", "nba:spread:1:home": "win", "nba:total:1:over": "loss", "nba:moneyline:2:home": None,
                                   "nba:moneyline:3:away": "win", "nba:spread:4:home": "loss", "nba:total:5:over": None})
        page.close()

    def test_wheel_keeps_a_puck_line_whole(self):
        page = SITE.open("my-plays.html")
        self.assertFalse(page.evaluate("() => wheelIsPlayerName({ team: 'NJD', category: 'Puck Line', market: 'spread' })"))
        page.close()


if __name__ == "__main__":
    unittest.main()
