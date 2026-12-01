"""The NHL anytime-goal model (nfl_tool/nhl/goals_model.py) and the Goals
page's half of the build (build_nhl.py), on the saved game and hand-made ones.

What is pinned: the shots the expected-goals table reads (no empty nets or
own-goalie-pulled shots, every goal kept); the plain-Python logistic fit
(the answer doesn't depend on where it starts, closer shots score more); the
off wing; power-play seconds from the league's report; a projection is his
usual times each piece and the chance is 1 - e^-mean; THIS SEASON ONLY; the
Zone Match tag (heavy area AND a top-10 defense for shots allowed there,
never in the number); how a price is filed (and a player moved down a line
set apart); the board (the Shots page's games and lock, the first price seen
carried, real goals on a finished game) and the record (written once, buckets,
closing line value, said vs scored)."""
import inspect
import json
import math
import tempfile
import unittest
from collections import Counter
from datetime import datetime
from pathlib import Path

import helpers  # first: puts nfl_tool/nhl on the import path

import goals_page
import nhl_games
import nhl_stats
import shots_page
import goals_model
import shots_model

BENSON = "8484145"  # Zach Benson, BUF forward, in the saved game (FLA @ BUF)


def shot(shooter, team, area="slot", dist=20.0, goal=False, y=5.0, pp=False, goalie="99"):
    return {"shooter": shooter, "team": team, "goalie": goalie, "area": area, "y": y, "dist": dist, "angle": 10.0,
            "type": "wrist", "rebound": False, "rush": False, "pp": pp, "sh": False, "goal": goal}


def line(team, pos="C", toi=1080, g=0, sog=2, pp_toi=60):
    return {"team": team, "pos": pos, "toi": toi, "g": g, "sog": sog, "att": sog + 1, "unb": sog, "pp_unb": 0, "areas": {"slot": [sog, sog, g]}, "pp_toi": pp_toi}


def game(date, home, away, skaters, shots, game_id=1):
    teams = {home: Counter(), away: Counter()}
    for ln in skaters.values():
        teams[ln["team"]].update(sog=ln["sog"], att=ln["att"], unb_pp=0)
    return {"id": game_id, "date": date, "home": home, "away": away, "teams": {t: dict(c) for t, c in teams.items()},
            "skaters": skaters, "goalies": {}, "shots": shots}


class TheShots(unittest.TestCase):
    """nhl_games.game_shots on the saved game (FLA 3 @ BUF 5)."""

    @classmethod
    def setUpClass(cls):
        cls.raw = helpers.nhl_game()
        cls.game = nhl_games.reduce_game(cls.raw)

    def test_every_unblocked_shot_on_a_goalie(self):
        shots = self.game["shots"]
        self.assertEqual(Counter(s["team"] for s in shots), Counter(FLA=44, BUF=42))
        # Every goal is in (none went into an empty net).
        self.assertEqual(sum(s["goal"] for s in shots), 8)
        # Florida's two shots with its own goalie pulled are left out (the rink areas keep them).
        self.assertEqual(sum(self.game["teams"]["FLA"][f"a_{a}"] for a in nhl_games.AREAS if f"a_{a}" in self.game["teams"]["FLA"]), 46)
        self.assertEqual({s["area"] for s in shots} <= set(goals_model.AREAS), True)
        self.assertEqual(sum(s["rebound"] for s in shots), 10)
        self.assertEqual(sum(s["pp"] for s in shots), 22)

    def test_a_shot_reads_where_and_how(self):
        first = [s for s in self.game["shots"] if s["shooter"] == BENSON][0]
        self.assertEqual((first["area"], first["dist"], first["angle"], first["type"], first["rebound"]), ("low_slot", 9.0, 0.0, "snap", True))

    def test_power_play_seconds_from_the_leagues_report(self):
        self.assertIsNone(self.game["skaters"][BENSON]["pp_toi"])  # a game without the report
        with_report = nhl_games.reduce_game({**self.raw, "pp_toi": {BENSON: 95}})
        self.assertEqual(with_report["skaters"][BENSON]["pp_toi"], 95)
        self.assertEqual(next(v["pp_toi"] for k, v in with_report["skaters"].items() if k != BENSON), 0)


class ExpectedGoals(unittest.TestCase):
    def shots(self):
        # Close shots score 3 in 10, far ones 1 in 20.
        out = []
        for n in range(400):
            close = n % 2 == 0
            out.append(shot("1", "BUF", "low_slot" if close else "point", 8.0 if close else 55.0, goal=(n % 20 < 6) if close else (n % 40 == 1)))
        return out

    def test_closer_shots_are_worth_more_and_the_fit_is_honest(self):
        shots = self.shots()
        w = goals_model.fit_xg(shots, False)
        close = goals_model.xg_of(shots[0], w, False)
        far = goals_model.xg_of(shots[1], w, False)
        self.assertGreater(close, far)
        # A logistic fit's chances add up to the goals (the ridge leaves the constant alone).
        self.assertAlmostEqual(sum(goals_model.xg_of(s, w, False) for s in shots), sum(s["goal"] for s in shots), delta=0.05)

    def test_where_the_fit_starts_does_not_change_the_answer(self):
        shots = self.shots()
        cold = goals_model.fit_xg(shots, True)
        warm = goals_model.fit_xg(shots, True, start=[v + 0.3 for v in cold])
        self.assertEqual(len(cold), 18)
        for a, b in zip(cold, warm):
            self.assertAlmostEqual(a, b, places=6)

    def test_the_off_wing(self):
        hand = {"R": "R", "L": "L"}
        self.assertTrue(goals_model.off_wing(shot("R", "BUF", "left", y=12), hand))     # right shot, left side
        self.assertTrue(goals_model.off_wing(shot("L", "BUF", "right", y=-12), hand))   # left shot, right side
        self.assertFalse(goals_model.off_wing(shot("R", "BUF", "right", y=-12), hand))
        self.assertFalse(goals_model.off_wing(shot("R", "BUF", "point", y=12), hand))   # not from the point
        self.assertFalse(goals_model.off_wing(shot("?", "BUF", "left", y=12), hand))    # handedness unknown


class Projection(unittest.TestCase):
    """Six hand-made games: BUF's shooter "1" lives in the low slot; FLA gives up a lot from there."""

    @classmethod
    def setUpClass(cls):
        cls.records = []
        for n in range(6):
            skaters = {"1": line("BUF", g=1 if n % 3 == 0 else 0), "2": line("BUF", "D", toi=1300, pp_toi=0), "3": line("FLA"), "4": line("TBL"), "5": line("NYR")}
            shots = [shot("1", "BUF", "low_slot", 9.0, goal=n % 3 == 0) for _ in range(5)] + [shot("2", "BUF", "point", 55.0) for _ in range(3)]
            shots += [shot("3", "FLA", "point", 55.0) for _ in range(6)]
            # FLA's opponents get low-slot looks; TBL / NYR play a quiet game of point shots.
            shots += [shot("4", "TBL", "point", 55.0) for _ in range(4)] + [shot("5", "NYR", "slot", 25.0) for _ in range(2)]
            skaters_bf = {k: v for k, v in skaters.items() if v["team"] in ("BUF", "FLA")}
            skaters_tn = {k: v for k, v in skaters.items() if v["team"] in ("TBL", "NYR")}
            cls.records.append(game(f"2026-10-0{n + 1}", "FLA", "BUF", skaters_bf, [s for s in shots if s["team"] in ("BUF", "FLA")], 10 + n))
            cls.records.append(game(f"2026-10-0{n + 1}", "TBL", "NYR", skaters_tn, [s for s in shots if s["team"] in ("TBL", "NYR")], 20 + n))
        cls.shots = shots_page.shots_model_for(cls.records)
        cls.model = goals_page.goals_model_for(cls.records, cls.shots, {})

    def test_a_projection_is_his_usual_times_each_piece(self):
        p = self.model.project("1", "FLA", False)
        mean = p["base"] * math.exp(goals_model.WEIGHTS["scale"])
        for value in p["lift"].values():
            mean *= value
        self.assertAlmostEqual(p["mean"], mean, places=9)
        self.assertAlmostEqual(p["chance"], 1 - math.exp(-p["mean"]), places=9)
        self.assertEqual(set(p["lift"]), set(goals_model.WEIGHTS) - {"scale"})

    def test_a_net_front_shooter_out_projects_a_point_shooter(self):
        self.assertGreater(self.model.project("1", "FLA", False)["mean"], self.model.project("2", "FLA", False)["mean"])

    def test_the_low_slot_trim_points_down_for_a_net_front_shooter(self):
        self.assertLess(self.model.project("1", "FLA", False)["lift"]["low"], 1.0)

    def test_the_zone_match_tag(self):
        # BUF's defense allows only point shots: 4th of 4 teams is "top 10" here, but no weakness.
        self.assertIsNone(self.model.zone_match("1", "BUF"))
        # FLA allows BUF's 5 low-slot shots a game, the most in this little league.
        tag = self.model.zone_match("1", "FLA")
        self.assertEqual((tag["area"], tag["opp_rank"]), ("low_slot", 1))
        self.assertGreaterEqual(tag["share"], goals_model.ZONE["heavy"] * tag["lg_share"])
        # The tag is never in the number: the projection has no zone piece.
        self.assertNotIn("zone", goals_model.WEIGHTS)

    def test_too_few_shots_for_a_tag(self):
        model = goals_page.goals_model_for(self.records[:4], shots_page.shots_model_for(self.records[:4]), {})  # 2 games: 10 low-slot shots
        self.assertIsNone(model.zone_match("1", "FLA"))

    def test_the_site_never_gives_the_model_last_season(self):
        self.assertEqual(list(inspect.signature(goals_page.goals_model_for).parameters), ["records", "shots", "hand"])
        self.assertNotIn("prior", inspect.signature(goals_model.GoalsModel).parameters)


class Prices(unittest.TestCase):
    """Since 2026-12-01 (the owner: Goals' units were "disastrous", most plays long
    shots) a price is judged against Novig's fair chance moved halfway to the
    model's, at 2 / 3 / 6 points, and nothing past +700 is a play."""

    def test_the_edge_starts_from_novigs_fair_chance(self):
        # +300 needs 25%. The model's 35% against Novig's 25% is 30%: a 5-point edge, not 10.
        play = goals_page.goals_play(0.35, 300, None, 0.25)
        self.assertAlmostEqual(play["chance"], 0.30)
        self.assertAlmostEqual(play["edge"], 0.05)
        self.assertEqual((play["model"], play["mkt"], play["size"]), (0.35, 0.25, "strong"))
        self.assertEqual(goals_page.goals_play(0.30, 300, None, 0.25)["size"], "lean")    # 27.5%: edge 2.5
        self.assertEqual(goals_page.goals_play(0.27, 300, None, 0.25)["size"], "none")    # 26%: edge 1
        self.assertEqual(goals_page.goals_play(0.40, 300, None, 0.25)["size"], "check")   # 32.5%: edge 7.5
        self.assertIsNone(goals_page.goals_play(0.3, None, None, 0.25))

    def test_no_market_chance_no_play(self):
        """The model alone is what lost: without Novig's fair chance there is no edge."""
        play = goals_page.goals_play(0.40, 300)
        self.assertEqual((play["edge"], play["size"], play["chance"]), (None, "none", None))

    def test_nothing_past_700_is_a_play(self):
        long = goals_page.goals_play(0.25, 800, None, 0.12)   # +800 needs 11.1%: mix 18.5%, edge 7.4
        self.assertEqual((long["size"], long["long"]), ("none", True))
        self.assertGreater(long["edge"], 0.06, "the edge is still sent for the page")
        self.assertEqual(goals_page.goals_play(0.25, 700, None, 0.13)["size"], "check")  # +700 itself still counts

    def test_a_player_moved_down_a_line_is_set_apart(self):
        self.assertEqual(goals_page.goals_play(0.35, 300, "down", 0.25)["size"], "check")
        self.assertEqual(goals_page.goals_play(0.35, 300, "up", 0.25)["size"], "strong")
        self.assertEqual(goals_page.goals_play(0.2, 300, "down", 0.25)["size"], "none")

    def test_days_before_the_change_keep_the_old_rule(self):
        # The old rule: model alone, 3 / 6 / 12, no cap.
        old = lambda chance, odds, move=None: goals_page.goals_record_play("2026-11-30", chance, odds, move)
        self.assertEqual(old(0.27, 300)["size"], "none")
        self.assertEqual(old(0.29, 300)["size"], "lean")
        self.assertEqual(old(0.32, 300)["size"], "strong")
        self.assertEqual(old(0.40, 300)["size"], "check")
        self.assertAlmostEqual(old(0.32, 300)["edge"], 0.07)
        self.assertEqual(old(0.32, 300, "down")["size"], "check")
        self.assertEqual(old(0.20, 900)["size"], "strong", "no cap before the change")
        self.assertEqual(goals_page.goals_record_play(goals_page.GOALS_RULE_FROM, 0.28, 300, None, 0.25)["size"], "none")  # old rule: lean (3 points); mix: 1.5


class Board(unittest.TestCase):
    """goals_page.goals_board with the saved game as the season so far."""

    NOW = datetime(2026, 10, 13, 14, 0)

    @classmethod
    def setUpClass(cls):
        cls.record = nhl_games.reduce_game(helpers.nhl_game())
        cls.shots = shots_page.shots_model_for([cls.record])
        cls.model = goals_page.goals_model_for([cls.record], cls.shots, {})
        cls.skaters = nhl_stats.compute_skaters([cls.record], {})
        cls.lineups = nhl_stats.lineup(cls.skaters, Counter(BUF=1, FLA=1))
        cls.goalies = {}
        for g in nhl_stats.compute_goalies([cls.record]).values():
            cls.goalies.setdefault(g["team"], []).append(g)

    def schedule(self, **changes):
        return [{"game_id": "77", "date": "2026-10-13", "start_utc": "2026-10-13T23:00Z", "away": "BUF", "home": "FLA", "status": "scheduled", "away_rest": 2, "home_rest": 2, **changes}]

    def board(self, games=None, records=(), previous=None, now=None, odds=None):
        odds = {"77": {BENSON: {"goal": {"odds": 400, "no_odds": -600, "thin": False, "chance": 0.15}}}} if odds is None else odds
        return goals_page.goals_board(self.model, games or self.schedule(), self.lineups, {}, list(records), previous, now or self.NOW, None, self.skaters, self.goalies, odds)

    def test_every_skater_priced_or_not(self):
        entry = self.board()["77"]
        rows = entry["players"]
        self.assertEqual(Counter(r["team"] for r in rows), Counter(BUF=18, FLA=18))
        self.assertEqual([r["model"] for r in rows], sorted((r["model"] for r in rows), reverse=True))
        benson = next(r for r in rows if r["id"] == BENSON)
        self.assertEqual((benson["odds"], benson["first_odds"], benson["games"], benson["goals"], benson["shots"]), (400, 400, 1, 0, 3))
        self.assertAlmostEqual(benson["edge"], benson["chance"] - 0.2, delta=0.0011)
        # The price is judged against Novig's fair 15% moved halfway to the model's.
        self.assertEqual(benson["mkt"], 0.15)
        self.assertAlmostEqual(benson["chance"], (benson["model"] + 0.15) / 2, delta=0.0011)
        self.assertTrue(all(r["chance"] == r["model"] and r["mkt"] is None for r in rows if r["id"] != BENSON), "unpriced: the model's own")
        self.assertAlmostEqual(benson["fair"], shots_model.fair_american(benson["chance"]), delta=3)  # the row's chance is rounded
        unpriced = [r for r in rows if r["id"] != BENSON]
        self.assertTrue(all(r["odds"] is None and r["edge"] is None and r["fair"] for r in unpriced))
        # The other team's goalie: its only starter so far.
        self.assertEqual(benson["goalie"], next(str(g["id"]) for g in self.goalies["FLA"] if g["starts"]))
        json.dumps(entry)

    def test_the_first_price_seen_is_kept(self):
        before = self.board()
        later = self.board(previous={"games": before}, odds={"77": {BENSON: {"goal": {"odds": 330}}}})
        benson = next(r for r in later["77"]["players"] if r["id"] == BENSON)
        self.assertEqual((benson["odds"], benson["first_odds"]), (330, 400))

    def test_the_record_keeps_the_parts_behind_a_priced_players_number(self):
        """A finished game: the priced player's row ends with GOALS_FACTORS, an unpriced one's with None."""
        final = {**self.record, "id": 77}
        entry = self.board(self.schedule(status="final", away_rest=1), records=[final], previous={"games": self.board(self.schedule(away_rest=1))})["77"]
        with tempfile.TemporaryDirectory() as folder:
            goals_page.record_goal_games(Path(folder), {"77": entry}, self.schedule())
            saved = json.loads((Path(folder) / "2026-10.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["factors"], list(goals_page.GOALS_FACTORS))
        plays = {p[0]: p for p in saved["games"]["77"]["plays"]}
        row = next(r for r in entry["players"] if r["id"] == BENSON)
        f = dict(zip(goals_page.GOALS_FACTORS, plays[BENSON][-3]))  # [-2] = Novig's prices (nv), [-1] = Novig's fair chance (mkt)
        self.assertEqual((f["pos"], f["games"], f["goals"], f["home"], f["rest"], f["opp_rest"], f["zone"]), (row["pos"], 1, 0, 0, 1, 2, None))
        self.assertEqual(f["vs_avg"], round(row["mean"] - 0, 3))  # no goals in his one game
        self.assertEqual({k: f[f"l_{k}"] for k in row["lift"]}, row["lift"])
        self.assertEqual({a: f[f"s_{a}"] for a in row["shares"]}, row["shares"])
        self.assertTrue(all(p[-3] is None for pid, p in plays.items() if pid != BENSON))
        self.assertEqual((plays[BENSON][3], plays[BENSON][-1]), (row["model"], 0.15), "the record keeps the model's chance and Novig's")
        # The record still reads it the same way.
        self.assertEqual(len(plays[BENSON]), len(goals_page.GOALS_RECORD_COLS))

    def test_a_game_that_has_started_keeps_the_last_builds_numbers(self):
        kept = json.loads(json.dumps(self.board()))
        kept["77"]["players"][0]["chance"] = 0.99
        after = self.board(previous={"games": kept}, now=datetime(2026, 10, 13, 23, 30))
        self.assertTrue(after["77"]["locked"])
        self.assertEqual(after["77"]["players"][0]["chance"], 0.99)
        self.assertEqual(self.board(now=datetime(2026, 10, 13, 23, 30)), {})

    def test_a_finished_game_gets_each_players_real_goals(self):
        final = {**self.record, "id": 77}
        entry = self.board(self.schedule(status="final"), records=[final], previous={"games": self.board()})["77"]
        actual = {r["id"]: r["actual"] for r in entry["players"]}
        self.assertEqual(sum(actual.values()), 8)
        self.assertEqual(actual[BENSON], 0)


class Record(unittest.TestCase):
    def entry(self, rows):
        return {"77": {"locked": True, "final": True, "players": rows}}

    DATE = "2026-12-02"  # after GOALS_RULE_FROM: the market-anchored rule

    def row(self, pid, chance, odds, first, actual, zone=None, thin=False, move=None, mkt=None):
        # On the board `chance` is the mix and `model` the model's; the record keeps the model's and `mkt`.
        return {"id": pid, "name": f"P{pid}", "team": "BUF", "chance": chance, "model": chance, "mkt": mkt, "mean": -math.log(1 - chance), "odds": odds,
                "first_odds": first, "nv": {"yes": odds, "no": None}, "first_nv": {"yes": first, "no": None}, "thin": thin, "zone": {"area": zone} if zone else None, "actual": actual, "move": move}

    def games(self, date=None):
        return [{"game_id": "77", "date": date or self.DATE, "away": "BUF", "home": "FLA", "total_line": 6.5, "away_ml_implied_prob": 0.45, "home_ml_implied_prob": 0.55}]

    def test_a_finished_game_is_written_once_with_everyone_who_played(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            rows = [self.row("1", 0.3, 300, 350, 1), self.row("2", 0.1, None, None, 0), {**self.row("3", 0.2, 400, 400, None)}]
            self.assertEqual(goals_page.record_goal_games(folder, self.entry(rows), self.games()), 1)
            self.assertEqual(goals_page.record_goal_games(folder, self.entry([self.row("1", 0.9, 300, 300, 0)]), self.games()), 0)
            saved = json.loads((folder / "2026-12.json").read_text(encoding="utf-8"))
            game = saved["games"]["77"]
            self.assertEqual(saved["cols"], list(goals_page.GOALS_RECORD_COLS))
            self.assertEqual([p[0] for p in game["plays"]], ["1", "2"])  # the scratch is left out, the unpriced player kept
            self.assertEqual(game["market"], {"total_line": 6.5, "away_ml_implied_prob": 0.45, "home_ml_implied_prob": 0.55})

    def test_the_record(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            rows = [
                self.row("1", 0.34, 300, 350, 1, zone="low_slot", mkt=0.26),  # mix 30%: strong, won +3, price shortened 350 -> 300
                self.row("2", 0.30, 300, 250, 0, mkt=0.25),                   # mix 27.5%: lean, lost, price drifted 250 -> 300
                self.row("3", 0.20, 300, 300, 0, mkt=0.25),                   # no edge
                self.row("4", 0.40, 300, 300, 1, mkt=0.30),                   # mix 35%: check
                self.row("5", 0.10, None, None, 1, zone="slot"),              # no price: graded for honesty and the tag only
                self.row("6", 0.20, 900, 900, 0, mkt=0.12),                   # +900: past +700, never a play
            ]
            goals_page.record_goal_games(folder, self.entry(rows), self.games())
            r = goals_page.goals_record_summary(folder)
            self.assertEqual((r["games"], r["players"]), (1, 6))
            self.assertEqual(r["strong"], {"wins": 1, "losses": 0, "units": 3.0})
            self.assertEqual(r["lean"], {"wins": 0, "losses": 1, "units": -1.0})
            self.assertEqual((r["none"]["losses"], r["check"]["wins"]), (2, 1))
            self.assertEqual(r["old"]["wins"] + r["old"]["losses"], 0)
            self.assertEqual(r["zone"], {"wins": 1, "losses": 0, "units": 3.0})
            self.assertEqual((r["zone_all"]["players"], r["zone_all"]["scored"]), (2, 2))
            # Closing line value on the called plays: +3.8 points (350 -> 300) and -3.6 (250 -> 300).
            self.assertEqual((r["clv"]["plays"], r["clv"]["shortened"], r["clv"]["drifted"]), (2, 1, 1))
            self.assertAlmostEqual(r["clv"]["points"], ((0.25 - 100 / 450) + (0.25 - 100 / 350)) / 2, places=4)
            self.assertEqual(sum(b["players"] for b in r["honest"]), 6)
            self.assertEqual([p["id"] for p in r["plays"]], ["4", "1", "2"])
            self.assertAlmostEqual(r["plays"][1]["chance"], 0.30, msg="the play's chance is the mix")
            # Best Plays' filterable record: every called play (check included), [date, edge, won, units].
            self.assertEqual([row[:4] for row in r["ledger"]], [[self.DATE, p["edge"], int(p["won"]), p["units"]] for p in r["plays"]])
            # The fifth column: the YTD tracker's split tags (bucket, Zone Match, thin).
            self.assertEqual([row[4][0] for row in r["ledger"]], [p["size"] for p in r["plays"]])
            self.assertEqual(r["days"], [{"date": self.DATE, "wins": 1, "losses": 1, "units": 2.0}])

    def test_the_old_rules_days_stay_out_of_the_fresh_record(self):
        """Days before GOALS_RULE_FROM are graded the old way and kept apart (`old`),
        never in the buckets, days, ledger or plays (the owner, 2026-12-01: a fresh start)."""
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            rows = [self.row("1", 0.32, 300, 300, 1), self.row("2", 0.29, 300, 300, 0), self.row("3", 0.20, 300, 300, 1)]
            goals_page.record_goal_games(folder, self.entry(rows), self.games("2026-11-30"))
            r = goals_page.goals_record_summary(folder)
        self.assertEqual({k: r["old"][k] for k in ("wins", "losses", "units", "since", "through")},
                         {"wins": 1, "losses": 1, "units": 2.0, "since": "2026-11-30", "through": "2026-11-30"})
        self.assertEqual((r["strong"]["wins"], r["lean"]["losses"], r["days"], r["ledger"], r["plays"]), (0, 0, [], [], []))
        self.assertEqual(r["rule_from"], goals_page.GOALS_RULE_FROM)
        self.assertEqual(sum(b["players"] for b in r["honest"]), 3, "the model's own honesty reads every day")

    def test_rows_saved_before_the_factors_still_read(self):
        old = ["1", "P1", "BUF", 0.32, 0.386, 300, 350, False, "low_slot", 1, None]  # 11 columns, no factors
        new = ["2", *old[1:], [None] * len(goals_page.GOALS_FACTORS)]  # 12, with them
        with tempfile.TemporaryDirectory() as folder:
            game = {"date": "2026-10-13", "away": "BUF", "home": "FLA", "plays": [old, new]}
            (Path(folder) / "2026-10.json").write_text(json.dumps({"games": {"77": game}}))
            r = goals_page.goals_record_summary(Path(folder))
        self.assertEqual({k: r["old"][k] for k in ("wins", "losses", "units")}, {"wins": 2, "losses": 0, "units": 6.0})


if __name__ == "__main__":
    unittest.main()
