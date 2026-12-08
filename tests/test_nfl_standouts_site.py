"""NFL Slate Standouts (site/nfl-standouts.html + nfl-standouts.js), in a real browser on the saved sample.

Pinned (members, 2026-11-29: "Slate standouts like NBA but for the NFL"; the owner's OK 2026-12-08):
every mismatch of a week in one place, by category, Standouts (toward more) beside Tough Spots (less).
A team row reads BOTH sides through common.js matchupCall (the offense's number and the defense's
allowed number for the same thing); a player row is players at his position against this defense over
their own averages (each game measured against his other games), from weeks before this one only; only
the starting QB, never a player ruled Out, never off fewer than 3 of his own games; Sort By Game draws
one card per game."""
import unittest

from helpers import site_data  # noqa: F401  (first: puts tools/ on the import path)

from site_browser import SiteBrowser

SITE = PAGE = None


def setUpModule():
    global SITE, PAGE
    SITE = SiteBrowser()
    try:
        PAGE = SITE.open("nfl-standouts.html")
        PAGE.evaluate("() => localStorage.removeItem('nfl-tool.nss-bygame.v1')")
        PAGE.reload()
        PAGE.wait_for_selector("#nss-wrap:not([hidden])", timeout=20000)
        # the sample's week with the most player rows (early weeks have none: too few games against each defense)
        PAGE.evaluate("""() => {
            const weeks = [...new Set(DATA.schedule.map((g) => g.week))];
            let best = weeks[0], most = -1;
            weeks.forEach((w) => { const n = ssBuild(w).rows.filter((r) => r.kind === 'player').length; if (n > most) { most = n; best = w; } });
            scheduleWeek = best; ssView.cat = 'all'; ssView.byGame = false; ssRender();
        }""")
    except Exception:
        SITE.close()
        raise


def tearDownModule():
    if SITE:
        SITE.close()


def reset():
    PAGE.evaluate("() => { ssView.cat = 'all'; ssView.byGame = false; ssView.open = ''; ssRender(); }")


class Reads(unittest.TestCase):
    def test_there_are_rows_and_no_script_errors(self):
        n = PAGE.evaluate("() => ssLast.rows.length")
        self.assertGreater(n, 0)
        self.assertEqual(SITE.errors, [])

    def test_every_team_row_reads_both_sides(self):
        """The offense's number AND the defense's allowed number, through matchupCall, agree with the row."""
        bad = PAGE.evaluate("""() => ssLast.rows.filter((r) => r.kind === 'team').filter((r) => {
            const call = matchupCall(r.o.z, r.d.z, SS_TEAM_Z, SS_TEAM_CONTRA);
            return !call.dir || (call.dir > 0) !== (r.side === 'more') || !r.offKey || !r.defKey;
        }).map((r) => `${r.team} ${r.label}`)""")
        self.assertEqual(bad, [])

    def test_ranks_read_from_each_side(self):
        """The producer's 1st = the most of it; the side giving it up 1st = the fewest (the red end gives up the most)."""
        got = PAGE.evaluate("""() => {
            const vals = ssValues('pass_yards_allowed_per_g', scheduleWeek);
            const teams = Object.keys(vals).filter((t) => vals[t] !== null).sort((a, b) => vals[a] - vals[b]);
            return { fewest: ssStand(vals, teams[0], false).rank, most: ssStand(vals, teams[teams.length - 1], true).rank };
        }""")
        self.assertEqual(got, {"fewest": 1, "most": 1})

    def test_player_rows_use_only_earlier_weeks_and_real_samples(self):
        got = PAGE.evaluate("""() => {
            const stick = ssStick(scheduleWeek);
            const rows = ssLast.rows.filter((r) => r.kind === 'player');
            return {
                n: rows.length,
                later: Object.values(stick).flatMap((bs) => Object.values(bs).flatMap((c) => c.rows)).filter((x) => x.week >= scheduleWeek).length,
                thin: rows.filter((r) => r.c.n < SS_MIN_N[r.s.key]).length,
                weak: rows.filter((r) => r.side === 'more' ? (r.c.avg < r.s.gap || r.c.hit < SS_HIT_HI) : (r.c.avg > -r.s.gap || r.c.hit > SS_HIT_LO)).length,
                short: rows.filter((r) => (DATA.player_game_logs[r.team][r.name] || []).filter((g) => g.week < scheduleWeek).length < SS_MIN_GAMES).length,
            };
        }""")
        self.assertGreater(got["n"], 0)
        self.assertEqual([got["later"], got["thin"], got["weak"], got["short"]], [0, 0, 0, 0])

    def test_only_the_starting_qb(self):
        bad = PAGE.evaluate("""() => ssLast.rows.filter((r) => r.kind === 'player' && r.pos === 'QB')
            .filter((r) => normName(currentStarterQb(r.team, scheduleWeek) || r.name) !== normName(r.name)).map((r) => r.name)""")
        self.assertEqual(bad, [])

    def test_a_player_ruled_out_is_left_off(self):
        got = PAGE.evaluate("""() => {
            const top = ssLast.rows.find((r) => r.kind === 'player');
            const keep = DATA.roster_out;
            DATA.roster_out = { ...(keep || {}), [top.team]: [...((keep || {})[top.team] || []), { name: top.name, status: 'RES' }] };
            rosterOut.cache = null;
            try { return { name: top.name, after: ssBuild(scheduleWeek).rows.filter((r) => r.kind === 'player').map((r) => r.name) }; }
            finally { DATA.roster_out = keep; rosterOut.cache = null; }
        }""")
        self.assertNotIn(got["name"], got["after"])


class Page(unittest.TestCase):
    def tearDown(self):
        reset()

    def test_the_tally_matches_the_lists(self):
        reset()
        got = PAGE.evaluate("""() => ({
            up: +document.querySelector('.nss-up').textContent.match(/\\d+/)[0],
            down: +document.querySelector('.nss-down').textContent.match(/\\d+/)[0],
            more: ssLast.shown.filter((r) => r.side === 'more').length,
            less: ssLast.shown.filter((r) => r.side === 'less').length,
        })""")
        self.assertEqual((got["up"], got["down"]), (got["more"], got["less"]))

    def test_a_category_shows_only_its_rows(self):
        reset()
        PAGE.click('#nss-bar [data-cat="passing"]')
        cats = PAGE.evaluate("() => [...new Set(ssLast.shown.map((r) => r.cat))]")
        self.assertIn(cats, ([], ["passing"]))

    def test_sort_by_game_draws_a_card_per_game(self):
        reset()
        PAGE.click("#nss-bar [data-bygame]")
        got = PAGE.evaluate("() => [document.querySelectorAll('.nss-gcard').length, ssLast.games.length]")
        self.assertEqual(got[0], got[1])


if __name__ == "__main__":
    unittest.main()
