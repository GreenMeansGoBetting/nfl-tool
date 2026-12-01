"""Game-time weather for the NFL game buttons (a member, 2026-11-29: "Weather for game time listed
with each game on its button across top of screen, maybe with option to click on it and get more in
depth weather with wind and rain and temps").

The National Weather Service's free hourly forecast (api.weather.gov: no key, US only, about 6.5 days
ahead) at each home stadium, for the hours from kickoff to three hours after. Fixed domes and
retractable roofs get no forecast (the weather doesn't reach the field, or the roof closes for it):
their buttons say Dome / Roof. A game more than the forecast's reach away, or abroad (the stadium
isn't in STADIUMS), gets nothing. A forecast, never "confirmed": it changes every build.

data.json `weather`: {game_id: {"kind": "dome" | "roof"}} or {game_id: {"kind": "open", "stadium",
"temp" (kickoff, F), "wind" (most in the window, mph), "pop" (highest rain / snow chance, %), "sky"
(kickoff's short forecast), "hours": [{"time": "13:00" ET, "temp", "wind", "dir", "pop", "sky"}],
"at": when fetched (UTC)}}. A failed fetch leaves that game out; the build carries on.
"""
import json
import re
import urllib.request
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo

    EASTERN = ZoneInfo("America/New_York")
except Exception:  # no time zone data: Eastern standard time (the season's second half)
    EASTERN = timezone(timedelta(hours=-5))

NWS = "https://api.weather.gov"
# A plain client name (no contact details: CLAUDE.md, privacy); the Weather Service asks for one.
HEADERS = {"User-Agent": "gmg-sports-weather/1.0", "Accept": "application/geo+json"}
WINDOW_HOURS = 4  # kickoff's hour and the three after it
REACH_DAYS = 7

# nflverse stadium_id -> (lat, lon, kind). kind: "open" (the weather plays), "dome" (fixed roof or
# SoFi's canopy), "roof" (retractable: closed for bad weather).
STADIUMS = {
    "ATL97": (33.7554, -84.4008, "roof"),
    "BAL00": (39.2780, -76.6227, "open"),
    "BOS00": (42.0909, -71.2643, "open"),
    "BUF00": (42.7738, -78.7870, "open"),
    "CAR00": (35.2258, -80.8528, "open"),
    "CHI98": (41.8623, -87.6167, "open"),
    "CIN00": (39.0955, -84.5161, "open"),
    "CLE00": (41.5061, -81.6995, "open"),
    "DAL00": (32.7473, -97.0945, "roof"),
    "DEN00": (39.7439, -105.0201, "open"),
    "DET00": (42.3400, -83.0456, "dome"),
    "GNB00": (44.5013, -88.0622, "open"),
    "HOU00": (29.6847, -95.4107, "roof"),
    "IND00": (39.7601, -86.1639, "roof"),
    "JAX00": (30.3239, -81.6373, "open"),
    "KAN00": (39.0489, -94.4839, "open"),
    "LAX01": (33.9535, -118.3392, "dome"),
    "MIA00": (25.9580, -80.2389, "open"),
    "MIN01": (44.9737, -93.2577, "dome"),
    "NAS00": (36.1665, -86.7713, "open"),
    "NOR00": (29.9511, -90.0812, "dome"),
    "NYC01": (40.8128, -74.0742, "open"),
    "PHI00": (39.9008, -75.1675, "open"),
    "PHO00": (33.5276, -112.2626, "roof"),
    "PIT00": (40.4468, -80.0158, "open"),
    "SEA00": (47.5952, -122.3316, "open"),
    "SFO01": (37.4030, -121.9700, "open"),
    "TAM00": (27.9759, -82.5033, "open"),
    "VEG00": (36.0909, -115.1833, "dome"),
    "WAS00": (38.9076, -76.8645, "open"),
}


def _get(url, timeout=20):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=timeout) as r:
        return json.load(r)


def _mph(text):
    """'10 mph' or '10 to 15 mph' -> the larger number."""
    nums = [int(n) for n in re.findall(r"\d+", str(text or ""))]
    return max(nums) if nums else None


def kickoff_eastern(game):
    """The game's kickoff as an aware Eastern datetime, or None."""
    try:
        d = datetime.strptime(f"{game['date']} {game.get('time') or '13:00'}", "%Y-%m-%d %H:%M")
    except (KeyError, TypeError, ValueError):
        return None
    return d.replace(tzinfo=EASTERN)


def game_window(periods, kickoff):
    """The forecast's hours from kickoff's hour through WINDOW_HOURS, as the site shows them."""
    start = kickoff.replace(minute=0)
    end = start + timedelta(hours=WINDOW_HOURS)
    hours = []
    for p in periods:
        try:
            t = datetime.fromisoformat(p["startTime"])
        except (KeyError, TypeError, ValueError):
            continue
        if start <= t < end:
            pop = (p.get("probabilityOfPrecipitation") or {}).get("value")
            hours.append({
                "time": t.astimezone(EASTERN).strftime("%H:%M"),
                "temp": p.get("temperature"),
                "wind": _mph(p.get("windSpeed")),
                "dir": p.get("windDirection") or "",
                "pop": int(pop) if pop is not None else 0,
                "sky": p.get("shortForecast") or "",
            })
    return hours


def summarize(hours, stadium):
    """One game's entry from its hours, or None when the forecast doesn't reach kickoff yet."""
    if not hours:
        return None
    winds = [h["wind"] for h in hours if h["wind"] is not None]
    return {
        "kind": "open",
        "stadium": stadium,
        "temp": hours[0]["temp"],
        "wind": max(winds) if winds else None,
        "pop": max(h["pop"] for h in hours),
        "sky": hours[0]["sky"],
        "hours": hours,
    }


def stadium_ids(data_dir, season):
    """game_id -> (stadium_id, stadium name) from the schedule file compute_schedule downloaded."""
    import pandas as pd

    df = pd.read_csv(data_dir / "games.csv", low_memory=False, usecols=["game_id", "season", "stadium_id", "stadium"])
    df = df[df["season"] == season]
    return {r.game_id: (r.stadium_id, r.stadium if isinstance(r.stadium, str) else "") for r in df.itertuples() if isinstance(r.stadium_id, str)}


def compute_weather(schedule, stadiums_by_game, now=None, get=_get):
    """data.json `weather` for every game still to be played within REACH_DAYS. `get` is swapped
    out in tests."""
    now = now or datetime.now(timezone.utc)
    out = {}
    forecasts = {}  # stadium_id -> hourly periods (or None after a failure), one fetch per stadium a run
    for g in schedule:
        if g.get("status") == "final":
            continue
        kick = kickoff_eastern(g)
        if kick is None or kick < now - timedelta(hours=4) or kick > now + timedelta(days=REACH_DAYS):
            continue
        sid, name = stadiums_by_game.get(g["game_id"], (None, ""))
        if sid not in STADIUMS:
            continue  # abroad, or a stadium not in the table: no weather shown
        lat, lon, kind = STADIUMS[sid]
        if kind != "open":
            out[g["game_id"]] = {"kind": kind, "stadium": name}
            continue
        if sid not in forecasts:
            forecasts[sid] = None
            for _ in range(2):  # the Weather Service now and then answers 500: one retry
                try:
                    point = get(f"{NWS}/points/{lat:.4f},{lon:.4f}")
                    forecasts[sid] = get(point["properties"]["forecastHourly"])["properties"]["periods"]
                    break
                except Exception as e:  # noqa: BLE001 -- any failure: no weather for this stadium
                    err = e
            if forecasts[sid] is None:
                print(f"WARNING: weather for {name or sid} failed ({err!r}) -- left off its game.")
        entry = summarize(game_window(forecasts[sid] or [], kick), name)
        if entry:
            entry["at"] = now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
            out[g["game_id"]] = entry
    return out
