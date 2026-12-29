"""과거 시즌 세이버 지표 검증: python -m unittest discover -s scripts -p test_past_saber.py"""

import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import past_saber as saber


def bat(season=1930, team=147, **changes):
    return {"level": "MLB", "season": season, "teamId": team, "G": 100, "PA": 440, "AB": 400, "H": 120, "2B": 20, "3B": 5, "HR": 10,
            "BB": 40, "IBB": None, "HBP": 0, "SF": None, "SB": 5, "CS": None, "R": 60, **changes}


def pit(season=1930, team=147, **changes):
    return {"level": "MLB", "season": season, "teamId": team, "G": 30, "GS": 30, "outs": 600, "H": 200, "R": 100, "ER": 80, "HR": 10,
            "BB": 60, "HBP": None, "SO": 90, **changes}


def rows(group, *items):
    return [{**row, "id": str(index)} for index, item in enumerate(items) for row in saber.stint_rows({group: [item]}, group)]


class PastSaberTest(unittest.TestCase):
    def test_only_past_mlb_rows_and_missing_values_become_zero_for_calculation(self):
        source = bat()
        found = saber.stint_rows({"batting": [source, bat(level="AAA"), bat(season=saber.LAST_SEASON + 1)]}, "batting")
        self.assertEqual(len(found), 1)
        self.assertEqual((found[0]["SF"], found[0]["team"]), (0, "147"))
        self.assertIsNone(source["SF"])

    def test_leagues_outside_al_nl_have_their_own_constants_and_unknown_is_skipped(self):
        batting = rows("batting", bat(team=1), bat(team=2, H=60), bat(team=3))
        pitching = rows("pitching", pit(team=1), pit(team=2, R=300, ER=280), pit(team=3))
        constants = saber.calculate(batting, pitching, {"1": "American League", "2": "Negro National League (I)"}, {})
        self.assertEqual(set(constants), {"AL·NL", "Negro National League (I)"})
        self.assertEqual([row.get("wRCp") for row in batting], [100, 100, None])  # 리그에 혼자면 리그 평균과 같다
        self.assertNotIn("FIP", pitching[2])

    def test_pitchers_batting_does_not_lower_the_league_average(self):
        batting = rows("batting", bat(), bat(G=30, PA=100, AB=100, H=10, HR=0, BB=0, **{"2B": 0, "3B": 0}))
        pitching = [{**row, "id": "1"} for row in rows("pitching", pit())]
        saber.calculate(batting, pitching, {"147": "American League"}, {})
        self.assertEqual([row["pitcher"] for row in batting], [False, True])
        self.assertEqual(batting[0]["wRCp"], 100)

    def test_park_factor_uses_only_adjacent_seasons(self):
        def tally(home):
            return {"park": {"1": {"venue": 9, "home": [500, home], "road": [500, 5000]}, "2": {"venue": 8, "home": [500, 5000], "road": [500, 5000]}}}
        sources = {1930: tally(6000), 1931: {"park": {}}, 1940: tally(9000)}
        self.assertGreater(saber.park_factors(1930, sources)["1"], 1.0)
        self.assertEqual(saber.park_factors(1950, sources), {})
        self.assertEqual(saber.park_factors(1876, {}), {})

    def test_multi_team_season_has_weighted_total_and_team_rows(self):
        items = [{"season": 1930, "team": "1", "AB": 300, "BB": 0, "IBB": 0, "SF": 0, "HBP": 0, "PA": 300, "wOBA": .4, "wRCp": 150},
                 {"season": 1930, "team": "2", "AB": 100, "BB": 0, "IBB": 0, "SF": 0, "HBP": 0, "PA": 100, "wOBA": .2, "wRCp": 50}]
        self.assertEqual(saber.season_entry(items, "batting", 3.1),
                         {"1930": [.35, 125, 3.1], "1930-1": [.4, 150, None], "1930-2": [.2, 50, None]})
        # 타석이 없는 행은 0이 아니라 빈 값이고, 모두 비면 넣지 않는다
        self.assertEqual(saber.season_entry([{**items[0], "AB": 0, "PA": 0, "wOBA": None, "wRCp": None}], "batting", None), {})

    def test_collection_failure_keeps_published_files(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(saber, "SOURCES", Path(folder) / "s"), \
             mock.patch.object(saber, "OUTPUT", Path(folder) / "o"), mock.patch.object(saber, "fetch_source", side_effect=ValueError("빈 응답")), \
             contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(saber.main(["--from", "2023"]), 1)
            self.assertEqual(saber.main(["--cached"]), 1)
            self.assertFalse((Path(folder) / "o").exists())


if __name__ == "__main__":
    unittest.main()
