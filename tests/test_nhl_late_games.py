"""Finished games an outage kept off the NHL records (nfl_tool/nhl/late_games.py).

2026-12-02 every NHL build failed for a day and the nine 12-01 games were never graded: the first build
after it starts its schedule at 12-02. Pinned: a game that dropped off the schedule is graded from the last
copy exactly as it would have been on the night, once, and a day can be restored from an older copy."""
import json
import tempfile
import unittest
from collections import Counter
from datetime import datetime
from pathlib import Path
from unittest import mock

import helpers  # first: puts nfl_tool/nhl on the import path

import goalie_pages
import goals_page
import late_games
import nhl_games
import nhl_stats
import points_page
import promo_pages
import shots_page

NAMES = ("shots", "goals", "points", "crease", "saves", "icebreaker")


class LateGames(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rec = cls.record = nhl_games.reduce_game(helpers.nhl_game())
        gid, date = str(rec["id"]), rec["date"]
        cls.date, cls.now = date, datetime(2027, 4, 1)
        before = datetime.strptime(date, "%Y-%m-%d").replace(hour=14)
        skaters = nhl_stats.compute_skaters([rec], {})
        goalies = {}
        for g in nhl_stats.compute_goalies([rec]).values():
            goalies.setdefault(g["team"], []).append(g)
        cls.stats = {"records": [rec], "skaters": skaters}
        lineups = nhl_stats.lineup(skaters, Counter({rec["home"]: 1, rec["away"]: 1}))
        game = {"game_id": gid, "date": date, "time": "19:00", "start_utc": f"{date}T23:00Z", "away": rec["away"], "home": rec["home"], "status": "scheduled",
                "away_rest": 2, "home_rest": 2, "total_line": 6.5}
        odds = {gid: {pid: {"sog": {"line": 1.5, "over": 110, "under": -130}, "points": {"line": 0.5, "over": 120, "under": -150, "chance": 0.45},
                            "goal": {"odds": 300, "no_odds": -400, "chance": 0.22}} for pid in skaters}}
        cls.model = shots_page.shots_model_for([rec])
        gmodel = goals_page.goals_model_for([rec], cls.model, goals_page.goals_hand(skaters))
        saves_lines = {gid: {g["team"]: [{"id": g["id"], "name": g["name"], "line": 24.5, "over": -110, "under": -110, "chance": 0.5, "thin": False, "alts": []}] for rows in goalies.values() for g in rows[:1]}}
        goals = goals_page.goals_board(gmodel, [game], lineups, {}, [], None, before, None, skaters, goalies, odds)
        # One game is too little for the points model to project anyone: hand-made rows.
        first = {"line": 0.5, "over": 110, "under": -140}
        points = {gid: {"locked": False, "players": [
            {"id": r["id"], "name": r["name"], "team": r["team"], "pos": r["pos"], "line": 0.5, "over": 120, "under": -150, "mean": 0.6, "chance": 0.45,
             "chance_over": 0.45, "avg": 0.5, "first": first, "nv": first, "first_nv": first} for r in goals[gid]["players"]]}}
        crease = goalie_pages.crease_board(goalie_pages.saves_model_for([rec]), [game], None, saves_lines, goalies, [], None, before)
        cls.old = json.loads(json.dumps({  # the last copy before the outage, as the site serves it
            "data": {"schedule": [game], "player_odds": odds},
            "shots": {"games": shots_page.shots_board(cls.model, [game], lineups, {}, [], None, before, player_odds=odds)},
            "goals": {"games": goals}, "points": {"games": points}, "crease": {"days": crease},
            "saves": {"games": goalie_pages.saves_board(crease, None, [])},
            "icebreaker": {"days": promo_pages.icebreaker_board(goals, [game], [], odds, {}, None, before)},
        }))

    def grade(self, tmp, games=(), **kw):
        dirs = {n: Path(tmp) / n for n in NAMES}
        with mock.patch("sys.stderr"):
            return dirs, late_games.grade_missed(self.old, list(games), self.stats, self.model, dirs, self.now, **kw)

    @staticmethod
    def files(dirs):
        return {n: {p.name: p.read_text(encoding="utf-8") for p in d.glob("*.json")} for n, d in dirs.items()}

    def test_every_record_gets_the_game_and_only_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            dirs, missed = self.grade(tmp)
            self.assertEqual(missed, 1)
            first = self.files(dirs)
            for name in NAMES:
                self.assertEqual(list(first[name]), [f"{self.date[:7]}.json"], name)
            self.grade(tmp)
            self.assertEqual(self.files(dirs), first)

    def test_it_is_graded_as_it_would_have_been_on_the_night(self):
        late = [{**self.old["data"]["schedule"][0], "status": "final"}]
        recs, odds = [self.record], self.old["data"]["player_odds"]
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as night:
            got = self.files(self.grade(tmp)[0])
            dirs = {n: Path(night) / n for n in NAMES}
            shots_page.record_finished_games(dirs["shots"], shots_page.shots_board(self.model, late, {}, {}, recs, self.old["shots"], self.now), odds, late)
            crease = goalie_pages.crease_file(2027, "", recs, late, None, None, {}, self.old["crease"], self.now, dirs["crease"])
            goalie_pages.saves_file(2027, "", crease, recs, late, self.old["saves"], dirs["saves"])
            goals_page.goals_file(2027, "", recs, self.model, late, {}, {}, self.old["goals"], self.now, None, self.stats["skaters"], {}, odds, dirs["goals"])
            points_page.record_point_games(dirs["points"], points_page.points_board(None, late, {}, {}, recs, self.old["points"], self.now, None, None, {}, odds), late)
            promo_pages.icebreaker_file(2027, "", recs, {}, late, {}, {}, self.old["icebreaker"], self.now, dirs["icebreaker"])
            want = self.files(dirs)
            for name in NAMES:
                self.assertEqual(got[name], want[name], name)

    def test_a_game_still_on_the_schedule_or_not_final_is_left_to_the_pages(self):
        schedule = self.old["data"]["schedule"]
        self.assertEqual(late_games.missed_games(schedule, schedule, [self.record]), [])
        self.assertEqual(late_games.missed_games(schedule, [], []), [])
        self.assertEqual(late_games.missed_games(schedule, [], [self.record], only_date="2020-01-01"), [])
        self.assertEqual(late_games.missed_games(None, [], [self.record]), [])

    def test_a_day_is_restored_from_an_older_copy_and_then_never_read_again(self):
        asked = []

        def fetch(url):
            asked.append(url)
            return self.old[url.rsplit("/", 1)[1][:-5]]
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(late_games, "fetch_previous", fetch), \
                mock.patch.object(late_games, "OLD_COPIES", {self.date: "https://old.test"}), mock.patch("sys.stderr"):
            dirs = {n: Path(tmp) / n for n in NAMES}
            late_games.grade_old_copies(self.stats, self.model, dirs, self.now)
            self.assertEqual(sorted(asked), sorted(f"https://old.test/nhl/{n}.json" for n in late_games.FILES))
            self.assertTrue(late_games.has_day(dirs["shots"], self.date))
            late_games.grade_old_copies(self.stats, self.model, dirs, self.now)
            self.assertEqual(len(asked), len(late_games.FILES))

    def test_one_broken_file_costs_only_its_own_record(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(late_games, "goals_board", side_effect=KeyError("x")):
            got = self.files(self.grade(tmp)[0])
        self.assertEqual([n for n in NAMES if not got[n]], ["goals"])


if __name__ == "__main__":
    unittest.main()
