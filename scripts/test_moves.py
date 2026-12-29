"""리그 이동 소식 검증: python -m unittest discover -s scripts -p test_moves.py"""

import unittest

import moves

TRADE = "St. Louis Cardinals traded RHP A to Milwaukee Brewers for OF B."


def move(kind, player_id, name, other=None, date="2026-08-03", desc=TRADE):
    row = {"date": date, "type": kind, "id": player_id, "name": name, "desc": desc, "page": 1}
    if other:
        row["team"] = {"id": other, "name": "Other"}
    return row


class AssembleTest(unittest.TestCase):
    def test_trade_from_both_clubs_becomes_one_event_with_directions(self):
        events = moves.assemble([
            (158, [move("trade_in", 1, "A", 138), move("trade_out", 2, "B", 138)]),
            (138, [move("trade_out", 1, "A", 158), move("trade_in", 2, "B", 158)]),
        ])
        self.assertEqual(len(events), 1)
        event = events[0]
        self.assertEqual((event["type"], event["teams"]), ("trade", [138, 158]))
        directions = {p["name"]: (p["from"], p["to"]) for p in event["players"]}
        self.assertEqual(directions, {"A": (138, 158), "B": (158, 138)})
        self.assertIn("desc", event)

    def test_claim_deduplicated_and_operational_moves_skipped(self):
        events = moves.assemble([
            (134, [move("claim_in", 5, "C", 158, desc="x"), move("up", 6, "D"), move("il_on", 7, "E")]),
            (158, [move("claim_out", 5, "C", 134, desc="y")]),
        ])
        self.assertEqual(len(events), 1)
        self.assertEqual((events[0]["type"], events[0]["players"][0]["from"], events[0]["players"][0]["to"]), ("claim", 158, 134))
        self.assertNotIn("desc", events[0])  # 트레이드 외에는 원문을 빼 파일을 줄인다

    def test_offseason_moves_go_to_the_next_year_only_from_the_latest_season(self):
        latest = moves.SEASONS[0]
        events = [{"date": f"{latest + 1}-01-05"}, {"date": f"{latest}-12-30"}]
        split = moves.by_year({"season": latest, "updated": "x", "events": events})
        self.assertEqual({year: len(item["events"]) for year, item in split.items()}, {latest: 1, latest + 1: 1})
        self.assertEqual((split[latest + 1]["season"], split[latest + 1]["updated"]), (latest + 1, "x"))
        # 새해 이동이 없으면 새해 파일을 만들지 않는다
        self.assertEqual(list(moves.by_year({"season": latest, "events": events[1:]})), [latest])
        # 지난 시즌 선수단 파일로는 다음 해 파일을 덮어쓰지 않는다
        old = moves.by_year({"season": latest - 1, "events": [{"date": f"{latest}-01-05"}, {"date": f"{latest - 1}-05-01"}]})
        self.assertEqual({year: len(item["events"]) for year, item in old.items()}, {latest - 1: 1})

    def test_newest_first(self):
        events = moves.assemble([(1, [move("sign", 1, "A", date="2026-01-01"), move("release", 2, "B", date="2026-05-01")])])
        self.assertEqual([e["date"] for e in events], ["2026-05-01", "2026-01-01"])
        self.assertEqual(events[1]["players"][0]["to"], 1)
        self.assertEqual(events[0]["players"][0]["from"], 1)


def trade_event(desc, players):
    return {"date": "2026-08-03", "type": "trade", "desc": desc, "teams": [138, 158], "players": players}


class TradeDetailsTest(unittest.TestCase):
    def test_swap_lists_opposite_players_only(self):
        a = {"id": 1, "name": "A", "page": 1, "from": 138, "to": 158}
        b = {"id": 2, "name": "B", "page": 1, "from": 158, "to": 138}
        mate = {"id": 3, "name": "C", "page": 0, "from": 138, "to": 158}  # A와 같은 방향으로 간 동료는 상대가 아니다
        event = trade_event("St. Louis Cardinals traded RHP A and C to Milwaukee Brewers for OF B.", [a, b, mate])
        self.assertEqual(moves.trade_details(event, a), {"with": [[2, "B", 1]]})
        self.assertEqual(moves.trade_details(event, b), {"with": [[1, "A", 1], [3, "C", 0]]})

    def test_cash_only_trade(self):
        x = {"id": 1, "name": "Armando Zerpa", "page": 1, "from": 139, "to": 119}
        event = trade_event("Tampa Bay Rays traded LHP Armando Zerpa to Los Angeles Dodgers for cash.", [x])
        self.assertEqual(moves.trade_details(event, x), {"pay": ["cash"]})

    def test_cash_goes_to_the_side_receiving_it(self):
        # 보스턴이 Betts와 현금을 보내고 Verdugo를 받았다: Verdugo 쪽 맞은편에만 현금이 있다
        betts = {"id": 1, "name": "Mookie Betts", "page": 1, "from": 111, "to": 119}
        verdugo = {"id": 2, "name": "Alex Verdugo", "page": 1, "from": 119, "to": 111}
        event = trade_event("Boston Red Sox traded RF Mookie Betts and cash to Los Angeles Dodgers for LF Alex Verdugo.", [betts, verdugo])
        self.assertEqual(moves.trade_details(event, betts), {"with": [[2, "Alex Verdugo", 1]]})
        self.assertEqual(moves.trade_details(event, verdugo), {"with": [[1, "Mookie Betts", 1]], "pay": ["cash"]})

    def test_named_later_and_bonus_pool(self):
        x = {"id": 1, "name": "Michael Knorr", "page": 1, "from": 117, "to": 114}
        event = trade_event("Houston Astros traded RHP Michael Knorr to Cleveland Guardians for a player to be named later "
                            "and International Bonus Pool Money.", [x])
        self.assertEqual(moves.trade_details(event, x), {"pay": ["ptbnl", "intl"]})

    def test_one_sided_record_has_no_details(self):
        x = {"id": 1, "name": "Adriano Marrero", "page": 1, "from": 146, "to": 119}
        event = trade_event("Miami Marlins traded RHP Adriano Marrero to Los Angeles Dodgers.", [x])
        self.assertEqual(moves.trade_details(event, x), {})


class ArrivalsTest(unittest.TestCase):
    def test_latest_arrival_kept_and_departures_ignored(self):
        older = [{"date": "2025-07-30", "type": "trade", "players": [{"id": 1, "from": 10, "to": 20}]}]
        newer = [
            {"date": "2026-01-10", "type": "sign", "players": [{"id": 1, "from": None, "to": 30}]},
            {"date": "2026-02-01", "type": "release", "players": [{"id": 1, "from": 30, "to": None}]},
            {"date": "2026-03-01", "type": "trade", "players": [{"id": 2, "from": 30, "to": None}]},
        ]
        result = moves.latest_arrivals([newer, older])
        self.assertEqual(result, {"1": ["2026-01-10", "sign", 30, None]})


if __name__ == "__main__":
    unittest.main()
