"""SmartStake book odds (nfl_tool/smartstake.py): how the API's quotes become
data.json `book_odds`.

What is pinned: only US books are kept; one player is one row however each
book spells him (grouped by the API's player_id, the site's spelling wins);
Anytime TD keeps only the 0.5 line; spread / moneyline sides are away / home;
a started game keeps the previous build's pregame copy or shows nothing (odds
lock at kickoff); and no key or a failed fetch never breaks the build.
"""
import io
import sys
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "nfl_tool"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "nfl_tool" / "nba"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "nfl_tool" / "nhl"))
import smartstake  # noqa: E402
import nfl_odds  # noqa: E402
import nba_odds  # noqa: E402

GAME = {"event_id": "evt_1", "away": "Cincinnati Bengals", "home": "pittsburgh steelers", "starts_at": "2026-10-18T17:00:00Z"}


def quote(book, market, side, line, odds, participant=None, player_id=None, **extra):
    return {**GAME, "book": book, "market_key": market, "side": side, "line": line, "odds": odds,
            "participant": participant, "player_id": player_id, "bet_url": f"https://{book}.test/x",
            "alternate": False, "live": False, **extra}


class BookOdds(unittest.TestCase):
    def test_one_player_across_spellings_and_us_books_only(self):
        quotes = [
            quote("fanduel", "football_player_receptions", "over", 6.5, 105, "CHASE, JA'MARR", 7),
            quote("draftkings", "football_player_receptions", "over", 6.5, -110, "Ja'Marr Chase", 7),
            quote("pinnacle", "football_player_receptions", "under", 6.5, -108, "JA'MARR CHASE", 7),
        ]
        quotes = [q for q in quotes if q["book"] in smartstake.US_BOOKS] + [quote("bet99", "football_player_receptions", "over", 6.5, 120, "Ja'Marr Chase", 7)]
        games = nfl_odds.build_nfl_book_odds([q for q in quotes if q["book"] in smartstake.US_BOOKS], ["Ja'Marr Chase"])
        row = games["CIN_PIT"]["props"]["receiving_receptions"]["jamarrchase"]
        self.assertEqual(row["name"], "Ja'Marr Chase")
        self.assertEqual(sorted(q[0] for q in row["q"]), ["draftkings", "fanduel", "pinnacle"])
        self.assertIn(["fanduel", "o", 6.5, 105, "https://fanduel.test/x"], row["q"])
        self.assertNotIn("bet99", smartstake.US_BOOKS)

    def test_anytime_td_is_the_half_point_line_only(self):
        games = nfl_odds.build_nfl_book_odds([
            quote("fanduel", "football_player_touchdowns", "over", 0.5, 150, "Chase Brown", 9),
            quote("fanduel", "football_player_touchdowns", "over", 1.5, 900, "Chase Brown", 9),
        ])
        self.assertEqual(games["CIN_PIT"]["td"]["chasebrown"]["q"], [["fanduel", "o", 0.5, 150, "https://fanduel.test/x"]])

    def test_anytime_td_asks_for_alternate_quotes(self):
        # 2026-11-21: FanDuel's anytime TD (Yes only) comes back flagged alternate; the main-line
        # call dropped it, leaving four books and no FanDuel price for the $100 CONTEST.
        calls = []

        def fetch(key, league, markets, max_pages=30, alternate=False):
            calls.append((tuple(markets), alternate))
            if markets == [nfl_odds.NFL_TD_MARKET]:
                return [quote("fanduel", nfl_odds.NFL_TD_MARKET, "yes", 0.5, 165, "Chase Brown", 9, alternate=True),
                        quote("fanduel", nfl_odds.NFL_TD_MARKET, "no", 0.5, -230, "Chase Brown", 9, alternate=True),
                        quote("draftkings", nfl_odds.NFL_TD_MARKET, "over", 1.5, 1100, "Chase Brown", 9, alternate=True),
                        quote("pinnacle", nfl_odds.NFL_TD_MARKET, "over", 0.5, 150, "Chase Brown", 9)]
            return [quote("betmgm", "football_moneyline", "awayteam", None, 140)]

        original = smartstake.fetch_quotes
        smartstake.fetch_quotes = fetch
        try:
            odds, debug = nfl_odds.fetch_nfl_book_odds("key", ["Chase Brown"], None, "2026-10-18T00:00:00Z")
        finally:
            smartstake.fetch_quotes = original
        self.assertIn(((nfl_odds.NFL_TD_MARKET,), True), calls)
        self.assertTrue(all(nfl_odds.NFL_TD_MARKET not in m for m, alt in calls if not alt))
        td = odds["CIN_PIT"]["td"]["chasebrown"]["q"]
        self.assertIn(["fanduel", "o", 0.5, 165, "https://fanduel.test/x"], td)  # Yes kept as the Over
        self.assertEqual(sorted(q[0] for q in td), ["fanduel", "pinnacle"])  # No and 2+ TDs left out
        self.assertEqual(debug["td_books"], ["draftkings", "fanduel", "pinnacle"])
        self.assertEqual(odds["CIN_PIT"]["lines"]["ml"][0][0], "betmgm")

    def test_a_failed_td_call_keeps_every_other_price(self):
        def fetch(key, league, markets, max_pages=30, alternate=False):
            if alternate:
                raise OSError("td down")
            return [quote("betmgm", "football_moneyline", "awayteam", None, 140)]

        original = smartstake.fetch_quotes
        smartstake.fetch_quotes = fetch
        try:
            odds, debug = nfl_odds.fetch_nfl_book_odds("key", [], None, "2026-10-18T00:00:00Z")
        finally:
            smartstake.fetch_quotes = original
        self.assertEqual(odds["CIN_PIT"]["lines"]["ml"][0][0], "betmgm")
        self.assertIn("td down", debug["td_error"])

    def test_first_td_is_its_own_call_and_a_failure_costs_only_first_td(self):
        # 2026-11-24: the $100 CONTEST's First TD picks at FanDuel's price.
        calls = []

        def fetch(key, league, markets, max_pages=30, alternate=False):
            calls.append((tuple(markets), alternate))
            if markets == [nfl_odds.NFL_FIRST_TD_MARKET]:
                return [quote("fanduel", nfl_odds.NFL_FIRST_TD_MARKET, "yes", None, 750, "Chase Brown", 9, alternate=True),
                        quote("stake", nfl_odds.NFL_FIRST_TD_MARKET, "no", None, -2000, "Chase Brown", 9)]
            if markets == [nfl_odds.NFL_TD_MARKET]:
                return [quote("fanduel", nfl_odds.NFL_TD_MARKET, "yes", 0.5, 165, "Chase Brown", 9, alternate=True)]
            return []

        original = smartstake.fetch_quotes
        smartstake.fetch_quotes = fetch
        try:
            odds, debug = nfl_odds.fetch_nfl_book_odds("key", ["Chase Brown"], None, "2026-10-18T00:00:00Z")
        finally:
            smartstake.fetch_quotes = original
        self.assertIn(((nfl_odds.NFL_FIRST_TD_MARKET,), True), calls)
        self.assertEqual(odds["CIN_PIT"]["props"]["first_td"]["chasebrown"]["q"], [["fanduel", "o", None, 750, "https://fanduel.test/x"]])  # No left out
        self.assertEqual(debug["first_td_books"], ["fanduel", "stake"])

        def first_down(key, league, markets, max_pages=30, alternate=False):
            if markets == [nfl_odds.NFL_FIRST_TD_MARKET]:
                raise OSError("first td down")
            return fetch(key, league, markets, max_pages, alternate)

        smartstake.fetch_quotes = first_down
        try:
            odds, debug = nfl_odds.fetch_nfl_book_odds("key", ["Chase Brown"], None, "2026-10-18T00:00:00Z")
        finally:
            smartstake.fetch_quotes = original
        self.assertIn("first td down", debug["first_td_error"])
        self.assertEqual(odds["CIN_PIT"]["td"]["chasebrown"]["q"][0][3], 165)  # the anytime TD still came in

    def test_game_lines_use_away_and_home(self):
        games = nfl_odds.build_nfl_book_odds([
            quote("betmgm", "football_moneyline", "awayteam", None, 140),
            quote("betmgm", "football_points_handicap", "hometeam", -3.5, -105),
            quote("betmgm", "football_points", "under", 44.5, -110),
        ])
        lines = games["CIN_PIT"]["lines"]
        self.assertEqual(lines["ml"][0][:4], ["betmgm", "away", None, 140])
        self.assertEqual(lines["spread"][0][:4], ["betmgm", "home", -3.5, -105])
        self.assertEqual(lines["total"][0][:4], ["betmgm", "u", 44.5, -110])

    def test_started_game_keeps_its_pregame_copy_or_nothing(self):
        before = {"CIN_PIT": {"kickoff": "2026-10-18T17:00:00Z", "props": {"x": 1}, "td": {}, "lines": {}}}
        fresh = {"CIN_PIT": {"kickoff": "2026-10-18T17:00:00Z", "props": {"x": 2}, "td": {}, "lines": {}},
                 "BUF_MIA": {"kickoff": "2026-10-18T20:00:00Z", "props": {}, "td": {}, "lines": {}}}
        after_kickoff = "2026-10-18T18:00:00Z"
        locked = smartstake.lock_started(fresh, before, after_kickoff)
        self.assertEqual(locked["CIN_PIT"]["props"], {"x": 1})
        self.assertIn("BUF_MIA", locked)
        self.assertNotIn("CIN_PIT", smartstake.lock_started(fresh, None, after_kickoff))

    def test_no_key_or_failure_never_breaks_the_build(self):
        odds, debug = nfl_odds.fetch_nfl_book_odds(None, [], None, "2026-10-18T00:00:00Z")
        self.assertEqual(odds, {})
        self.assertIn("skipped", debug)
        original = smartstake.fetch_quotes
        smartstake.fetch_quotes = lambda *a, **k: (_ for _ in ()).throw(OSError("boom"))
        try:
            odds, debug = nfl_odds.fetch_nfl_book_odds("key", [], None, "2026-10-18T00:00:00Z")
        finally:
            smartstake.fetch_quotes = original
        self.assertEqual(odds, {})
        self.assertIn("boom", debug["error"])

    def test_a_pasted_line_break_is_stripped_and_the_key_never_reaches_an_error(self):
        # 2026-11-10: the new key was saved with a line break after it; the
        # header was refused and the error, holding the whole key, went into
        # the public version.json (nba.book_odds).
        key = "abc-123-secret"
        sent = []

        class Resp:
            headers = {}

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return b'{"data": []}'

        def fake_ok(req, timeout=None):
            sent.append(req.get_header("Authorization"))
            return Resp()

        def fake_refused(req, timeout=None):
            raise ValueError(f"Invalid header value {req.get_header('Authorization').encode()!r}")

        original = smartstake.urllib.request.urlopen
        try:
            smartstake.urllib.request.urlopen = fake_ok
            smartstake._get(key + "\n", "/v1/markets", {"league": "nba"})
            self.assertEqual(sent, [f"Bearer {key}"])
            smartstake.urllib.request.urlopen = fake_refused
            odds, debug = nfl_odds.fetch_nfl_book_odds(key, [], None, "2026-10-18T00:00:00Z")
        finally:
            smartstake.urllib.request.urlopen = original
        self.assertEqual(odds, {})
        self.assertNotIn(key, debug["error"])
        self.assertIn("key hidden", debug["error"])

    def test_a_failed_fetch_keeps_the_live_prices(self):
        # 2026-12-03: the NHL's failed fetch emptied every unstarted game's book prices (the NBA's rule, 2026-11-06, now everywhere)
        import nhl_odds
        before = {"A_B": {"kickoff": "2026-12-04T00:00:00Z", "props": {"x": 1}, "td": {}, "lines": {}}, "OLD": {"kickoff": "2026-11-01T00:00:00Z"}}
        with mock.patch.object(smartstake, "fetch_quotes", side_effect=OSError("boom")), mock.patch.object(smartstake, "fetch_markets", return_value=[]):
            for odds, debug in (nfl_odds.fetch_nfl_book_odds("key", [], before, "2026-12-03T12:00:00Z", keep={"A_B"}),
                                nhl_odds.fetch_nhl_book_odds("key", None, None, before, "2026-12-03T12:00:00Z", keep={"A_B"})):
                self.assertEqual(odds, {"A_B": before["A_B"]})
                self.assertIn("boom", debug["error"])


class RefusedCursor(unittest.TestCase):
    """2026-12-03: after a board entry with no id SmartStake's page cursor was "2026-12-04T01:00:00.000Z|", which
    it then refused (400): every NBA and NHL game past it lost its prices. The rest are asked for by event id."""

    def run_fetch(self, refuse_first=False):
        at = lambda hours: (datetime.now(timezone.utc) + timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")  # noqa: E731
        events = [{"id": f"evt_{n}", "starts_at": at(n + 1), "live": False} for n in range(8)]
        events += [{"id": "", "starts_at": at(5)}, {"id": "evt_far", "starts_at": at(24 * 30)},
                   {"id": "evt_begun", "starts_at": at(-1)}, {"id": "evt_live", "starts_at": at(1), "live": True}]
        asked = []

        def get(key, path, params):
            asked.append((path, params))
            if path == "/v1/events":
                return {"data": events}
            if path == "/v1/books":
                return {"data": [{"id": b} for b in smartstake.US_BOOKS if b != "circa"] + [{"id": "bodog"}]}
            if "event_id" in params:
                return {"data": [{"event_id": e, "book": b} for e in params["event_id"].split(",") for b in params["book"].split(",")]}
            if params["cursor"] == "bad|" or refuse_first:
                raise urllib.error.HTTPError("u", 400, "Bad Request", {}, None)
            return {"data": [{"event_id": "evt_0", "book": "fanduel"}], "event_ids": ["evt_0"], "next_cursor": "bad|"}

        with mock.patch.object(smartstake, "_get", get), mock.patch.object(smartstake.time, "sleep"), mock.patch("sys.stderr"):
            return smartstake.fetch_quotes("k", "nba", ["points"]), asked

    def test_the_games_past_it_are_asked_for_by_id(self):
        quotes, asked = self.run_fetch()
        self.assertEqual({q["event_id"] for q in quotes}, {f"evt_{n}" for n in range(8)})  # no blank, far, begun or live game
        self.assertEqual(len([q for q in quotes if q["event_id"] == "evt_0"]), 1)  # the page's own game isn't asked for twice
        self.assertEqual({q["book"] for q in quotes if q["event_id"] == "evt_7"}, set(smartstake.US_BOOKS) - {"circa"})
        for _, p in asked:
            if "event_id" in p:  # SmartStake's limits: 5 events, 5 books a request
                self.assertLessEqual(max(len(p["event_id"].split(",")), len(p["book"].split(","))), 5)
                self.assertEqual((p["market"], p["alternate"], p["live"], p["state"]), ("points", "false", "false", "NJ"))

    def test_a_400_on_the_first_page_is_still_an_error(self):
        with self.assertRaises(urllib.error.HTTPError):
            self.run_fetch(refuse_first=True)

    def test_smartstakes_own_words_are_in_the_error(self):
        def refused(req, timeout=None):
            raise urllib.error.HTTPError("u", 400, "Bad Request", {}, io.BytesIO(b'{"error":"cursor is not one this API returned"}'))
        with mock.patch.object(smartstake.urllib.request, "urlopen", refused), self.assertRaises(urllib.error.HTTPError) as got:
            smartstake._get("k", "/v1/odds", {})
        self.assertIn("cursor is not one this API returned", str(got.exception))


if __name__ == "__main__":
    unittest.main()


class FirstBasket(unittest.TestCase):
    """NBA First Basket (the owner, 2026-10-21: SmartStake added the first points market)."""

    def test_the_first_points_scorer_market_is_found_not_quarters_teams_or_field_goals(self):
        listed = [{"key": "basketball_first_points_scorer", "name": "1st Points Scorer"},
                  {"key": "basketball_first_team_to_score", "name": "First Team to Score"},
                  {"key": "basketball_first_field_goal", "name": "First Field Goal Scorer"},
                  {"key": "basketball_1q_first_basket", "name": "1st Quarter First Basket"},
                  {"key": "basketball_player_points", "name": "Player Points"}]
        self.assertEqual(nba_odds.first_basket_market_keys(listed), ["basketball_first_points_scorer"])
        self.assertEqual(nba_odds.first_basket_market_keys([]), [])

    def test_yes_prices_are_kept_by_player(self):
        game = {"event_id": "evt_9", "away": "Milwaukee Bucks", "home": "Washington Wizards", "starts_at": "2026-10-21T23:00:00Z"}
        q = lambda book, side, odds: {**game, "book": book, "market_key": "basketball_first_points_scorer", "side": side, "line": None,
                                       "odds": odds, "participant": "Myles Turner", "player_id": 5, "bet_url": "", "alternate": False, "live": False}
        teams = {"milwaukee bucks": "MIL", "washington wizards": "WSH"}
        found = smartstake.build_book_odds([q("draftkings", "yes", 900), q("fanduel", "yes", 1000), q("fanduel", "no", -2000)], teams,
                                           prop_markets={"basketball_first_points_scorer": "first_basket"}, td_market=None, line_markets={},
                                           player_key=lambda name, away, home: "3032976", yes_markets={"basketball_first_points_scorer"})
        row = found["MIL_WSH"]["props"]["first_basket"]["3032976"]
        self.assertEqual(sorted((x[0], x[1], x[3]) for x in row["q"]), [("draftkings", "o", 900), ("fanduel", "o", 1000)])

    def test_double_and_triple_double_keep_yes_and_no(self):
        # the owner, 2026-11-20: double / triple doubles on the NBA player card. Yes = "o", No = "u".
        listed = [{"key": "basketball_player_double_double_yes_no", "name": "Player Double Double"},
                  {"key": "basketball_player_triple_double_yes_no", "name": "Player Triple Double"},
                  {"key": "basketball_1q_player_double_double", "name": "1st Quarter Player Double Double"},
                  {"key": "basketball_player_points", "name": "Player Points"}]
        self.assertEqual(nba_odds.yes_no_market_keys(listed), {"basketball_player_double_double_yes_no": "double_double",
                                                                 "basketball_player_triple_double_yes_no": "triple_double"})
        self.assertEqual(nba_odds.yes_no_market_keys([]), nba_odds.NBA_YES_NO_GUESS)
        game = {"event_id": "evt_9", "away": "Milwaukee Bucks", "home": "Washington Wizards", "starts_at": "2026-10-21T23:00:00Z"}
        q = lambda book, side, odds: {**game, "book": book, "market_key": "basketball_player_double_double_yes_no", "side": side, "line": None,
                                       "odds": odds, "participant": "Myles Turner", "player_id": 5, "bet_url": "", "alternate": False, "live": False}
        found = smartstake.build_book_odds([q("draftkings", "yes", 150), q("draftkings", "no", -190), q("fanduel", "yes", 165)],
                                           {"milwaukee bucks": "MIL", "washington wizards": "WSH"},
                                           prop_markets={"basketball_player_double_double_yes_no": "double_double"}, td_market=None, line_markets={},
                                           player_key=lambda name, away, home: "3032976",
                                           yes_no_markets={"basketball_player_double_double_yes_no"})
        row = found["MIL_WSH"]["props"]["double_double"]["3032976"]
        self.assertEqual(sorted((x[0], x[1], x[3]) for x in row["q"]), [("draftkings", "o", 150), ("draftkings", "u", -190), ("fanduel", "o", 165)])

    def test_the_sportsbooks_alternate_quotes_are_asked_for_and_kept(self):
        # The probe (2026-10-21): DraftKings, FanDuel and most books send 1st Points
        # Scorer as alternate quotes; asking for main lines only left just the exchanges.
        asked = []
        page = {"data": [
            {"book": "draftkings", "alternate": True, "live": False, "side": "yes"},
            {"book": "novig", "alternate": False, "live": False, "side": "yes"},
            {"book": "bet99", "alternate": True, "live": False, "side": "yes"},  # not a US book
        ]}
        old = smartstake._get
        smartstake._get = lambda key, path, params: asked.append(params) or page
        try:
            got = smartstake.fetch_quotes("k", "nba", ["basketball_first_points_scorer"], alternate=True)
            self.assertEqual([q["book"] for q in got], ["draftkings", "novig"])
            self.assertIsNone(asked[-1]["alternate"])  # not "false": the alternate quotes come back
            main = smartstake.fetch_quotes("k", "nba", ["basketball_player_points"])
            self.assertEqual([q["book"] for q in main], ["novig"])  # every other market: main lines only
            self.assertEqual(asked[-1]["alternate"], "false")
        finally:
            smartstake._get = old

