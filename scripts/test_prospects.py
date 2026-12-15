"""Pipeline 랭킹 매일 확인 검증: python -m unittest discover -s scripts -p test_prospects.py"""

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import prospects

RANKING = {
    "top100": [{"id": 1, "rank": 1, "org": "NYY"}],
    "teams": [{"abbr": "NYY", "name": "New York Yankees", "players": [{"id": 1, "rank": 1}]}],
}


def write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), encoding="utf-8")


class RefreshTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name)
        self.fetches = 0

    def run_refresh(self, today, week, ranking=RANKING, fail=False, force=False):
        def collect(season):
            self.fetches += 1
            if fail:
                raise TimeoutError("timeout")
            return json.loads(json.dumps(ranking))

        fake_date = mock.Mock()
        fake_date.today.return_value.isoformat.return_value = today
        with mock.patch.object(prospects, "_collect", side_effect=collect), \
                mock.patch.object(prospects, "current_week", return_value=week), \
                mock.patch.object(prospects, "date", fake_date):
            return prospects.refresh(self.folder, write_json, 2026, force=force)

    def latest(self):
        return json.loads((self.folder / "latest.json").read_text(encoding="utf-8"))

    def test_second_run_on_same_day_skips_fetch(self):
        self.run_refresh("2026-12-15", "2026-W51")
        self.run_refresh("2026-12-15", "2026-W51")
        self.assertEqual(self.fetches, 1)

    def test_unchanged_ranking_in_same_week_keeps_saved_date(self):
        self.run_refresh("2026-12-14", "2026-W51")
        self.run_refresh("2026-12-15", "2026-W51")
        self.assertEqual(self.fetches, 2)
        self.assertEqual(self.latest()["date"], "2026-12-14")  # 바뀐 게 없어 저장하지 않음
        self.assertEqual(prospects.checked_date(self.folder), "2026-12-15")

    def test_changed_ranking_replaces_this_week_snapshot(self):
        self.run_refresh("2026-12-14", "2026-W51")
        changed = {**RANKING, "top100": [{"id": 1, "rank": 2, "org": "NYY"}]}
        _, history, ok = self.run_refresh("2026-12-15", "2026-W51", ranking=changed)
        self.assertTrue(ok)
        self.assertEqual(self.latest()["date"], "2026-12-15")
        self.assertEqual([item["week"] for item in history], ["2026-W51"])  # 같은 주는 한 개
        self.assertEqual(history[-1]["top100"], {"1": 2})

    def test_new_week_keeps_weekly_snapshot_even_if_unchanged(self):
        self.run_refresh("2026-12-14", "2026-W51")
        _, history, _ = self.run_refresh("2026-12-21", "2026-W52")
        self.assertEqual([item["week"] for item in history], ["2026-W51", "2026-W52"])  # 변동은 지난주 대비 유지

    def test_failure_keeps_old_ranking_and_retries_next_run(self):
        self.run_refresh("2026-12-14", "2026-W51")
        latest, _, ok = self.run_refresh("2026-12-15", "2026-W51", fail=True)
        self.assertFalse(ok)
        self.assertEqual(latest["date"], "2026-12-14")
        self.assertEqual(prospects.checked_date(self.folder), "2026-12-14")  # 확인일을 바꾸지 않아 다음 예약에서 다시 받는다


if __name__ == "__main__":
    unittest.main()
