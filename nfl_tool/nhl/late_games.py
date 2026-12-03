"""Finished games the site missed grading, graded from its last copy.

A normal build grades the games on its schedule, which starts yesterday. On
2026-12-02 every NHL build failed for a day (the NHL's season list was down),
and the first one after it started at 12-02: all nine 12-01 games were never
graded, though the live site still held everything locked before their puck
drops. This reads those games back out of the last copy and sends them
through the same board and record code as any other night. Only rows locked
before puck drop are used, never new ones; a saved game is never changed.
"""
import json
import sys
from pathlib import Path

from goalie_pages import crease_board, record_crease_days, record_saves_games, saves_board, saves_model_for
from goals_page import goals_board, goals_hand, goals_model_for, record_goal_games
from nhl_prices import LIVE_DATA_URL, fetch_previous
from points_page import points_board, record_point_games
from promo_pages import icebreaker_board, record_icebreaker_days
from shots_page import record_finished_games, shots_board

FILES = ("data", "shots", "goals", "points", "crease", "saves", "icebreaker")

# One day restored from an older published copy of the site (Cloudflare keeps them all): the live
# copy had already moved on. Only read while that day isn't in the Shots record.
OLD_COPIES = {"2026-12-01": "https://2214b720.gmg-nfl.pages.dev"}


def missed_games(old_schedule: list, games: list, records: list, only_date: str | None = None) -> list:
    """The last copy's games that have finished since and are no longer on
    the schedule (so the build won't grade them), with the lines it locked."""
    now_on = {g["game_id"] for g in games}
    finished = {str(r["id"]) for r in records}
    return [{**g, "status": "final"} for g in old_schedule or []
            if g["game_id"] in finished and g["game_id"] not in now_on and only_date in (None, g["date"])]


def grade_missed(old: dict, games: list, stats: dict, shots_model, dirs: dict, now_utc, only_date: str | None = None) -> int:
    """Adds them to every NHL record. old = {file name: its last copy};
    dirs = {record: folder}. Returns how many games were missed."""
    late = missed_games((old.get("data") or {}).get("schedule"), games, stats["records"], only_date)
    if not late:
        return 0
    records = stats["records"]
    odds = (old["data"].get("player_odds")) or {}
    crease = lambda: crease_board(saves_model_for(records), late, None, None, {}, records, old.get("crease"), now_utc)  # noqa: E731
    goals_model = lambda: goals_model_for(records, shots_model, goals_hand(stats["skaters"]))  # noqa: E731
    for name, grade in {
        "shots": lambda: record_finished_games(dirs["shots"], shots_board(shots_model, late, {}, {}, records, old.get("shots"), now_utc), odds, late),
        "goals": lambda: record_goal_games(dirs["goals"], goals_board(goals_model(), late, {}, {}, records, old.get("goals"), now_utc, None, None, {}, odds), late),
        "points": lambda: record_point_games(dirs["points"], points_board(None, late, {}, {}, records, old.get("points"), now_utc, None, None, {}, odds), late),
        "crease": lambda: record_crease_days(dirs["crease"], crease()),
        "saves": lambda: record_saves_games(dirs["saves"], saves_board(crease(), old.get("saves"), records), late),
        "icebreaker": lambda: record_icebreaker_days(dirs["icebreaker"], icebreaker_board({}, late, records, {}, {}, old.get("icebreaker"), now_utc)),
    }.items():
        try:
            added = grade()
            if added:
                print(f"NOTE: {name} record: {added} missed {'day' if name in ('crease', 'icebreaker') else 'game'}(s) graded from the last copy.", file=sys.stderr)
        except Exception as e:  # one record's trouble never costs another's, or the build
            print(f"WARNING: the missed games couldn't be added to the {name} record ({e}).", file=sys.stderr)
    return len(late)


def has_day(folder: Path, date: str) -> bool:
    path = folder / f"{date[:7]}.json"
    return path.exists() and any(g["date"] == date for g in json.loads(path.read_text(encoding="utf-8"))["games"].values())


def grade_old_copies(stats: dict, shots_model, dirs: dict, now_utc) -> None:
    """The days in OLD_COPIES that aren't on the Shots record yet."""
    root = LIVE_DATA_URL.rsplit("/nhl/", 1)[0]
    for date, copy in OLD_COPIES.items():
        try:
            if not has_day(dirs["shots"], date):
                old = {name: fetch_previous(f"{LIVE_DATA_URL.rsplit('/', 1)[0]}/{name}.json".replace(root, copy)) for name in FILES}
                grade_missed(old, [], stats, shots_model, dirs, now_utc, only_date=date)
        except Exception as e:
            print(f"WARNING: {date} couldn't be restored ({e}).", file=sys.stderr)
