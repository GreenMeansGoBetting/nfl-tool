"""Game-time weather on the NFL game buttons (nfl_weather.py + common.js matchupWeather / openWeather).

A member, 2026-11-29: "Weather for game time listed with each game on its button across top of screen,
maybe with option to click on it and get more in depth weather with wind and rain and temps".
Pinned: the National Weather Service's hours from kickoff through three after; wind ranges read as
their top; domes and retractable roofs get a Dome / Roof tag and no forecast; games abroad, finished,
or past the forecast's reach get nothing; a failed fetch leaves that game out (the build carries on).
On the page: the tag sits on the game's button, colored by its worst number; clicking it opens the
hours and does NOT pick the game."""
import unittest
from datetime import datetime, timezone

import helpers  # noqa: F401  first: puts nfl_tool/ on the import path

import nfl_weather
from site_browser import SiteBrowser

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc)


def period(start, temp, wind, pop, sky="Cloudy", d="NW"):
    return {"startTime": start, "temperature": temp, "windSpeed": wind, "windDirection": d,
            "probabilityOfPrecipitation": {"value": pop}, "shortForecast": sky}


# Green Bay's hours (Central time, as the Weather Service gives them): kickoff 8:20 PM ET = 7 PM CT.
GB_HOURS = [period(f"2026-12-06T{h:02d}:00:00-06:00", 30 - h % 5, f"{h - 8} to {h - 4} mph", h * 3) for h in range(17, 24)]


def fake_get(calls):
    def get(url):
        calls.append(url)
        if "/points/" in url:
            return {"properties": {"forecastHourly": "https://api.weather.gov/gridpoints/GRB/1,1/forecast/hourly"}}
        return {"properties": {"periods": GB_HOURS}}
    return get


def game(gid, date, time, status="scheduled"):
    return {"game_id": gid, "date": date, "time": time, "status": status, "away": "BUF", "home": "GB"}


class Forecast(unittest.TestCase):
    def test_wind_ranges_read_as_their_top(self):
        self.assertEqual(nfl_weather._mph("10 to 15 mph"), 15)
        self.assertEqual(nfl_weather._mph("6 mph"), 6)
        self.assertIsNone(nfl_weather._mph(""))

    def test_the_window_is_kickoff_and_the_three_hours_after_in_eastern_time(self):
        kick = nfl_weather.kickoff_eastern(game("g", "2026-12-06", "20:20"))
        hours = nfl_weather.game_window(GB_HOURS, kick)
        self.assertEqual([h["time"] for h in hours], ["20:00", "21:00", "22:00", "23:00"])
        self.assertEqual(hours[0], {"time": "20:00", "temp": 26, "wind": 15, "dir": "NW", "pop": 57, "sky": "Cloudy"})

    def test_open_air_dome_roof_abroad_final_and_too_far(self):
        calls = []
        schedule = [
            game("open", "2026-12-06", "20:20"), game("open2", "2026-12-06", "20:20"),
            game("dome", "2026-12-06", "13:00"), game("roof", "2026-12-06", "13:00"),
            game("abroad", "2026-12-06", "09:30"), game("done", "2026-12-01", "13:00", "final"),
            game("far", "2026-12-20", "13:00"),
        ]
        stadiums = {"open": ("GNB00", "Lambeau Field"), "open2": ("GNB00", "Lambeau Field"), "dome": ("DET00", "Ford Field"),
                    "roof": ("DAL00", "AT&T Stadium"), "abroad": ("LON00", "Wembley"), "done": ("GNB00", "Lambeau Field"),
                    "far": ("GNB00", "Lambeau Field")}
        out = nfl_weather.compute_weather(schedule, stadiums, now=NOW, get=fake_get(calls))
        self.assertEqual(sorted(out), ["dome", "open", "open2", "roof"])
        self.assertEqual(out["dome"], {"kind": "dome", "stadium": "Ford Field"})
        self.assertEqual(out["roof"]["kind"], "roof")
        w = out["open"]
        # kickoff's temp and sky; the most wind and the highest rain / snow chance in the window
        self.assertEqual((w["kind"], w["temp"], w["wind"], w["pop"], w["at"]), ("open", 26, 18, 66, "2026-12-03T12:00Z"))
        self.assertEqual(len(w["hours"]), 4)
        self.assertEqual(len(calls), 2)  # one stadium, fetched once for both its games

    def test_a_failed_fetch_leaves_the_game_out(self):
        def broken(url):
            raise OSError("down")
        out = nfl_weather.compute_weather([game("open", "2026-12-06", "20:20")], {"open": ("GNB00", "Lambeau Field")}, now=NOW, get=broken)
        self.assertEqual(out, {})

    def test_every_home_stadium_has_a_place(self):
        # the 30 home stadiums nflverse names this season (two teams share MetLife and SoFi)
        self.assertEqual(len(nfl_weather.STADIUMS), 30)
        self.assertTrue(all(k in ("open", "dome", "roof") for _, _, k in nfl_weather.STADIUMS.values()))


class OnTheButtons(unittest.TestCase):
    def test_the_tag_shows_and_opens_the_hours_without_picking_the_game(self):
        site = SiteBrowser()
        try:
            page = site.open("opening-drives.html")
            page.wait_for_selector(".matchup-card", timeout=20000)
            hours = [{"time": t, "temp": 24, "wind": 21, "dir": "NW", "pop": 70, "sky": "Snow Showers"} for t in ("20:00", "21:00", "22:00", "23:00")]
            info = page.evaluate("""(hours) => {
                const week = DATA.schedule.filter((g) => g.week === scheduleWeek);
                const open = week.find((g) => g.status !== 'final'), done = week.find((g) => g.status === 'final');
                DATA.weather = { [open.game_id]: { kind: 'open', stadium: 'Lambeau Field', temp: 24, wind: 21, pop: 70, sky: 'Snow Showers', hours, at: '2026-12-03T12:00Z' },
                                 [done.game_id]: { kind: 'dome', stadium: 'Ford Field' } };
                const picked = document.querySelector('.matchup-card.selected');
                const pickedId = picked ? picked.dataset.away + picked.dataset.home : null;
                renderMatchupRow(document.getElementById('matchup-row'), scheduleWeek, picked && picked.dataset.away, picked && picked.dataset.home);
                return { open: open.game_id, pickedId };
            }""", hours)
            tag = page.locator(f'.matchup-wx[data-wx="{info["open"]}"]')
            self.assertEqual(tag.inner_text().strip(), "24° \U0001F4A821 ❄70%")  # temp, wind, snow chance
            self.assertIn("background", tag.get_attribute("style"))  # colored on the 8-step scale
            self.assertEqual(page.locator(".matchup-card-final .matchup-wx").count(), 0)  # a final shows its score, no weather
            tag.click()
            page.wait_for_selector("#wx-modal:not([hidden]) .wx-table")
            self.assertEqual(page.locator("#wx-modal .wx-table tbody tr").count(), 4)
            first = page.locator("#wx-modal .wx-table tbody tr").first.inner_text()
            for bit in ("8 PM", "Kickoff", "24°", "21", "NW", "70%", "Snow"):
                self.assertIn(bit, first)
            self.assertIn("National Weather Service forecast", page.inner_text("#wx-modal"))
            # the game picked before is still the one picked
            picked = page.evaluate("() => { const c = document.querySelector('.matchup-card.selected'); return c ? c.dataset.away + c.dataset.home : null; }")
            self.assertEqual(picked, info["pickedId"])
            page.keyboard.press("Escape")
            self.assertTrue(page.locator("#wx-modal").is_hidden())
            self.assertEqual(site.errors, [])
        finally:
            site.close()


if __name__ == "__main__":
    unittest.main()
