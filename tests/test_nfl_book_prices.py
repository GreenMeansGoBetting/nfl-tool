"""NFL prices from SmartStake (every US book) after SGO was removed
(2026-10-23, the owner: SmartStake "will always reign supreme").

Anytime TD: nfl_lines.book_td_odds + merge_td_odds. The schedule's
spread / total / moneyline: apply_book_schedule_lines. The bug behind it:
Jaleel McLaughlin showed +154 (an SGO "fair value" stand-in) on the TD
Summary while FanDuel had +600."""
import unittest

import helpers  # noqa: F401  first: puts nfl_tool/ on the import path

import nfl_lines

ROSTER = {"Jaleel McLaughlin": {"DEN"}, "Bo Nix": {"DEN"}, "Trey McBride": {"ARI"}}
POS = {"Jaleel McLaughlin": "RB", "Bo Nix": "QB", "Trey McBride": "TE"}


def td(name, *quotes):
    return {"name": name, "q": [[book, side, 0.5, odds, ""] for book, side, odds in quotes]}


BOOKS = {"DEN_ARI": {"kickoff": "2026-10-25T20:05:00Z", "props": {}, "lines": {}, "td": {
    "jaleelmclaughlin": td("Jaleel McLaughlin", ("fanduel", "o", 600), ("draftkings", "o", 450), ("draftkings", "u", -800), ("offshorebook", "o", 900)),
    "bonix": td("Bo Nix", ("fanduel", "o", 320)),
    "treymcbride": td("Trey McBride", ("betmgm", "o", 120), ("betmgm", "u", -150)),
    "nobody": td("Practice Squad Guy", ("fanduel", "o", 2500)),
}}}


class BookTdOdds(unittest.TestCase):
    def setUp(self):
        self.rows = nfl_lines.book_td_odds(BOOKS, ROSTER, POS, unavailable=set())
        self.by = {r["name"]: r for rows in self.rows.values() for r in rows}

    def test_best_us_book_price(self):
        mcl = self.by["Jaleel McLaughlin"]
        self.assertEqual((mcl["best_odds"], mcl["best_book"]), (600, "FanDuel"))  # not the offshore +900
        self.assertEqual(mcl["position"], "RB")

    def test_each_player_on_his_roster_team(self):
        self.assertEqual({r["name"] for r in self.rows["DEN"]}, {"Jaleel McLaughlin", "Bo Nix"})
        self.assertEqual([r["name"] for r in self.rows["ARI"]], ["Trey McBride"])
        self.assertNotIn("Practice Squad Guy", self.by)  # on neither roster

    def test_fanduel_price_kept(self):
        # The $100 CONTEST prices every pick at FanDuel's number (contest.js).
        self.assertEqual(self.by["Jaleel McLaughlin"]["fd"], 600)
        self.assertEqual(self.by["Bo Nix"]["fd"], 320)
        self.assertIsNone(self.by["Trey McBride"]["fd"])  # BetMGM only

    def test_no_vig_chance(self):
        # Two-sided DraftKings: +450 / -800 -> 0.1818 / (0.1818 + 0.8889).
        self.assertAlmostEqual(self.by["Jaleel McLaughlin"]["implied_prob"], 0.17, places=2)
        # One-sided: the Yes chance x 0.9.
        self.assertAlmostEqual(self.by["Bo Nix"]["implied_prob"], round(100 / 420 * 0.9, 3))

    def test_ruled_out_players_left_off(self):
        rows = nfl_lines.book_td_odds(BOOKS, ROSTER, POS, unavailable={"Bo Nix"})
        self.assertEqual([r["name"] for r in rows["DEN"]], ["Jaleel McLaughlin"])


    def test_player_on_both_teams_goes_to_his_current_one(self):
        # Joe Milton III, PHI @ DAL 2026-11-25: DAL practice squad Weeks 1-5,
        # PHI from Week 6. Matching both sides dropped him while every book
        # priced him (+300 BetMGM).
        import pandas as pd
        import nfl_sources
        rosters = pd.DataFrame([
            {"week": 7, "team": "PHI", "full_name": "Joe Milton III"},
            {"week": 1, "team": "DAL", "full_name": "Joe Milton III"},
            {"week": 5, "team": "DAL", "full_name": "Joe Milton III"},
            {"week": 6, "team": "PHI", "full_name": "Joe Milton III"},
        ])
        roster = nfl_sources.build_roster_team_lookup(rosters)
        self.assertEqual(roster["Joe Milton III"], ["DAL", "PHI"])
        books = {"PHI_DAL": {"td": {"joemilton": td("Joe Milton III", ("betmgm", "o", 300), ("fanduel", "o", 290))}}}
        rows = nfl_lines.book_td_odds(books, roster, {"Joe Milton III": "QB"}, set())
        self.assertEqual(list(rows), ["PHI"])
        self.assertEqual((rows["PHI"][0]["best_odds"], rows["PHI"][0]["best_book"]), (300, "BetMGM"))

    def test_exchange_only_player_left_off(self):
        # Jaydon Blue, DAL @ PHI 2026-10-26: Novig +100 and a ProphetX Yes at
        # -286, no sportsbook -- the one-sided rule made him a 67% favorite.
        books = {"DEN_ARI": {"td": {"x": td("Jaleel McLaughlin", ("novig", "o", 100), ("prophetx", "o", -286))}}}
        self.assertEqual(nfl_lines.book_td_odds(books, ROSTER, POS, set()), {})


class MergeWithNovig(unittest.TestCase):
    NOVIG = {"DEN": [{"name": "Bo Nix", "position": "QB", "best_odds": 300, "best_book": "Novig", "implied_prob": 0.22},
                     {"name": "Jaydon Blue", "position": "RB", "best_odds": 100, "best_book": "Novig", "implied_prob": 0.334}],
             "KC": [{"name": "Travis Kelce", "position": "TE", "best_odds": 150, "best_book": "Novig", "implied_prob": 0.38}]}

    def test_smartstake_list_leads(self):
        merged = nfl_lines.merge_td_odds(nfl_lines.book_td_odds(BOOKS, ROSTER, POS, set()), self.NOVIG)
        by = {r["name"]: r for rows in merged.values() for r in rows}
        self.assertEqual((by["Bo Nix"]["best_odds"], by["Bo Nix"]["best_book"]), (320, "FanDuel"))
        self.assertAlmostEqual(by["Bo Nix"]["implied_prob"], round(100 / 420 * 0.9, 3))  # the books' chance, not Novig's
        self.assertNotIn("Jaydon Blue", by)  # Novig alone, on a team SmartStake prices
        self.assertEqual([r["name"] for r in merged["DEN"]], ["Bo Nix", "Jaleel McLaughlin"])  # most likely first

    def test_novig_only_where_smartstake_has_nothing(self):
        merged = nfl_lines.merge_td_odds({}, self.NOVIG)
        self.assertEqual([r["name"] for r in merged["KC"]], ["Travis Kelce"])
        self.assertEqual(len(merged["DEN"]), 2)


class PlayerLines(unittest.TestCase):
    """2026-12-31: player lines and First TDs came from Novig alone, which had
    no prices overnight, so the site said "No lines posted yet" while every
    book priced them."""
    def lines(self, *quotes, name="Trey McBride", stat="receiving_yards"):
        books = {"DEN_ARI": {"props": {stat: {"x": {"name": name, "q": [[b, s, ln, o, ""] for b, s, ln, o in quotes]}}}}}
        return nfl_lines.book_prop_lines(books, ROSTER, POS)

    def test_the_line_most_sportsbooks_post_at_a_real_books_pair(self):
        rows = self.lines(("fanduel", "o", 60.5, -110), ("fanduel", "u", 60.5, -110), ("draftkings", "o", 60.5, -120), ("draftkings", "u", 60.5, 100),
                          ("betmgm", "o", 60.5, -115), ("betmgm", "u", 60.5, -105), ("caesars", "o", 58.5, -130), ("caesars", "u", 58.5, 105),
                          ("underdog_dfs", "o", 58.5, -120), ("novig", "o", 58.5, -120), ("kalshi", "o", 58.5, -120))
        self.assertEqual(rows["receiving_yards"]["ARI"], [{"name": "Trey McBride", "position": "TE", "line": 60.5,
                         "over_odds": -115, "under_odds": -105, "source": "books", "thin": False}])

    def test_one_sided_thin_and_exchange_only(self):
        row = self.lines(("fanduel", "o", 60.5, -110), ("betmgm", "o", 60.5, 100))["receiving_yards"]["ARI"][0]
        self.assertEqual((row["over_odds"], row["under_odds"], row["thin"]), (100, None, True))
        self.assertEqual(self.lines(("novig", "o", 60.5, -110), ("underdog_dfs", "u", 60.5, -110)), {})
        self.assertEqual(self.lines(("fanduel", "o", 0.5, 900), stat="first_td"), {})  # not an over/under

    def test_smartstake_leads_and_novig_fills_only_what_it_lacks(self):
        old, new, kick = {"name": "N", "line": 40.5}, {"name": "S", "line": 60.5}, {"name": "K", "line": 7.5}
        merged = nfl_lines.merge_prop_lines({"receiving_yards": {"ARI": [new]}}, {"receiving_yards": {"ARI": [old], "DEN": []}, "kicking_points": {"ARI": [kick]}})
        self.assertEqual(merged, {"receiving_yards": {"ARI": [new], "DEN": []}, "kicking_points": {"ARI": [kick]}})

    def test_first_td(self):
        def yes(name, *q):
            return {"name": name, "q": [[b, "o", None, o, ""] for b, o in q]}
        books = {"DEN_ARI": {"props": {"first_td": {"a": yes("Trey McBride", ("fanduel", 100), ("betmgm", 150)), "b": yes("Jaleel McLaughlin", ("fanduel", 100)),
                 "c": yes("Bo Nix", ("fanduel", 300)), "d": yes("Practice Squad Guy", ("novig", 900))}}}}
        rows = nfl_lines.book_first_td_odds(books, ROSTER, POS, {"Bo Nix"})
        self.assertEqual([r["name"] for r in rows["DEN"]], ["Jaleel McLaughlin"])  # Nix is out
        top = rows["ARI"][0]
        self.assertEqual((top["best_odds"], top["best_book"]), (150, "BetMGM"))
        self.assertAlmostEqual(top["implied_prob"], 0.4, places=3)  # 0.5 / (0.5 + 0.5 + 0.25)


class FirstTdOnBookList(unittest.TestCase):
    def test_only_players_smartstake_lists(self):
        book = {"PHI": [{"name": "Saquon Barkley"}, {"name": "Marquise Brown"}, {"name": "A.J. Brown Jr."}],
                "DAL": [{"name": "CeeDee Lamb"}]}
        first = {"PHI": [{"name": "Saquon Barkley", "best_odds": 500}, {"name": "E.J. Jenkins", "best_odds": 900},
                         {"name": "Hollywood Brown", "best_odds": 2000}],
                 "DAL": [{"name": "CeeDee Lamb", "best_odds": 600}, {"name": "Jaydon Blue", "best_odds": 900}],
                 "KC": [{"name": "Travis Kelce", "best_odds": 700}]}
        out = nfl_lines.first_td_on_book_list(first, book)
        self.assertEqual([r["name"] for r in out["PHI"]], ["Saquon Barkley"])  # two Browns: no guessing
        self.assertEqual([r["name"] for r in out["DAL"]], ["CeeDee Lamb"])
        self.assertEqual(out["KC"], first["KC"])  # no SmartStake list: Novig as is

    def test_same_last_name_takes_the_book_spelling(self):
        out = nfl_lines.first_td_on_book_list({"PHI": [{"name": "Hollywood Brown", "best_odds": 2000}]},
                                                {"PHI": [{"name": "Marquise Brown"}, {"name": "Kenneth Walker III"}]})
        self.assertEqual(out["PHI"], [{"name": "Marquise Brown", "best_odds": 2000}])


class OddsUnavailable(unittest.TestCase):
    def test_only_the_latest_report_counts(self):
        import pandas as pd
        inj = pd.DataFrame([
            {"team": "PHI", "week": 5, "full_name": "Saquon Barkley", "report_status": "Out"},
            {"team": "PHI", "week": 6, "full_name": "Saquon Barkley", "report_status": "Out"},
            {"team": "PHI", "week": 7, "full_name": "Saquon Barkley", "report_status": "Questionable"},
            {"team": "PHI", "week": 7, "full_name": "DeVonta Smith", "report_status": "Out"},
            {"team": "DAL", "week": 6, "full_name": "CeeDee Lamb", "report_status": "Doubtful"},  # DAL hasn't filed Week 7
            {"team": "PHI", "week": 8, "full_name": "A.J. Brown", "report_status": "Out"},  # next week's
        ])
        out = nfl_lines.odds_unavailable_names(inj, 7, {"PHI": [{"name": "E.J. Jenkins", "status": "released"}]})
        self.assertEqual(out, {"DeVonta Smith", "CeeDee Lamb", "E.J. Jenkins"})


class ScheduleLines(unittest.TestCase):
    def game(self):
        return {"away": "DEN", "home": "ARI", "spread_line": 1.0, "away_team_spread": 1.0, "home_team_spread": -1.0,
                "total_line": 44.0, "away_moneyline": 100, "home_moneyline": -120}

    def test_consensus_line_at_its_best_price(self):
        lines = {"spread": [["fanduel", "away", 2.5, -110, ""], ["draftkings", "away", 2.5, -105, ""], ["betmgm", "away", 3.0, -125, ""],
                            ["fanduel", "home", -2.5, -110, ""], ["draftkings", "home", -2.5, -115, ""], ["betmgm", "home", -3.0, 105, ""]],
                 "total": [["fanduel", "o", 45.5, -110, ""], ["draftkings", "o", 45.5, -108, ""], ["fanduel", "u", 45.5, -110, ""], ["draftkings", "u", 45.5, -112, ""]],
                 "ml": [["fanduel", "away", 120, ""], ["draftkings", "away", 125, ""], ["fanduel", "home", -140, ""], ["draftkings", "home", -145, ""]]}
        lines["ml"] = [[b, s, None, o, u] for b, s, o, u in lines["ml"]]
        g = self.game()
        nfl_lines.apply_book_schedule_lines([g], {"DEN_ARI": {"lines": lines}})
        self.assertEqual((g["spread_line"], g["away_team_spread"], g["home_team_spread"]), (2.5, 2.5, -2.5))
        self.assertEqual((g["away_spread_odds"], g["home_spread_odds"]), (-105, -110))
        self.assertEqual((g["total_line"], g["over_odds"], g["under_odds"]), (45.5, -108, -110))
        self.assertEqual((g["away_moneyline"], g["home_moneyline"]), (125, -140))
        self.assertAlmostEqual(g["away_ml_implied_prob"] + g["home_ml_implied_prob"], 1.0, places=2)

    def test_no_book_lines_keeps_the_schedule_line(self):
        g = self.game()
        nfl_lines.apply_book_schedule_lines([g], {})
        self.assertEqual(g, self.game())


if __name__ == "__main__":
    unittest.main()
