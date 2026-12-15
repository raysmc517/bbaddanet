"""build.collect_level의 파크팩터 실패 처리 검증.

python -m unittest discover -s scripts -p test_build.py
"""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build  # noqa: E402

LEAGUE = {"id": "mlb", "name": "MLB"}
LEVEL = {"id": None, "name": "MLB", "sport_id": 1}
TEAMS = {147: "NYY"}


def fake_collect(api_group, sport_id, season, teams):
    if api_group == "hitting":
        return [{"id": 1, "name": "A", "team": "NYY", "PA": 10}]
    return [{"id": 2, "name": "B", "team": "NYY", "outs": 30}]


class ParkFactorFailureTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        patches = [
            mock.patch.object(build, "DATA", Path(self.tmp.name)),
            mock.patch.object(build.statsapi, "fetch_teams", return_value=TEAMS),
            mock.patch.object(build.statsapi, "collect", side_effect=fake_collect),
            mock.patch.object(build.statsapi, "fetch_games", side_effect=TimeoutError("timeout")),
            mock.patch.object(build.calc, "apply", side_effect=self.fake_apply),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        self.used_park = None

    def fake_apply(self, batting, pitching, park):
        self.used_park = park
        return {"parkFactors": dict(park)}

    def constants_path(self):
        return build.stats_path(LEAGUE, LEVEL, "constants", 2026)

    def test_schedule_failure_keeps_saved_park_factors(self):
        path = self.constants_path()
        path.parent.mkdir(parents=True)
        path.write_text(json.dumps({"parkFactors": {"NYY": 1.04}}), encoding="utf-8")

        ok = build.collect_level(LEAGUE, LEVEL, "2026-12-15", seasons=[2026])

        self.assertFalse(ok)  # 직전 파크팩터를 썼으므로 실패로 알린다
        self.assertEqual(self.used_park, {"NYY": 1.04})  # 중립값({})이 아님
        saved = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(saved["parkFactors"], {"NYY": 1.04})

    def test_schedule_failure_without_saved_file_writes_nothing(self):
        ok = build.collect_level(LEAGUE, LEVEL, "2026-12-15", seasons=[2026])

        self.assertFalse(ok)
        self.assertIsNone(self.used_park)
        self.assertFalse(self.constants_path().exists())
        self.assertFalse(build.stats_path(LEAGUE, LEVEL, "batting", 2026).exists())


if __name__ == "__main__":
    unittest.main()
