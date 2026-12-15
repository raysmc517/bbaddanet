"""MLB Pipeline 유망주 랭킹의 주차별 스냅샷과 유망주 페이지용 데이터.

data/milb/pipeline/latest.json   가장 최근에 받아온 랭킹 (매일 확인, 바뀌었을 때만 저장)
data/milb/pipeline/checked.json  마지막으로 랭킹을 확인한 날짜
data/milb/pipeline/history.json  주차별 순위 기록 (순위 변동 계산용)
data/milb/prospects.json         유망주 페이지가 읽는 파일 (랭킹 + 올 시즌 성적, 매일 갱신)
"""

import json
import sys
from datetime import date

from collectors import pipeline, statsapi

# 유망주 목록에 함께 보여줄 올 시즌 성적 항목
BATTING_KEYS = ["level", "team", "G", "PA", "AVG", "OBP", "SLG", "OPS", "HR", "SB", "BBp", "Kp", "wRCp"]
PITCHING_KEYS = ["level", "team", "G", "GS", "outs", "ERA", "FIP", "WHIP", "Kp", "BBp", "ERAm"]


def current_week():
    year, week, _ = date.today().isocalendar()
    return f"{year}-W{week:02d}"


def _read(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def _collect(season):
    """랭킹을 받아와 소속 구단을 약칭으로 정리한다."""
    data = pipeline.collect()
    directory = statsapi.fetch_team_directory(1, season)
    abbr_by_name = {team["name"]: team["abbr"] for team in directory}
    abbr_by_id = {team["id"]: team["abbr"] for team in directory}

    org_of = {}  # 선수 ID → 구단 약칭 (팀별 목록 기준)
    for team in data["teams"]:
        if team["name"] not in abbr_by_name:
            raise RuntimeError(f"구단 이름을 찾지 못함: {team['name']}")
        team["abbr"] = abbr_by_name[team["name"]]
        for player in team["players"]:
            player["org"] = team["abbr"]
            player.pop("orgId", None)
            org_of[player["id"]] = team["abbr"]
    for player in data["top100"]:
        player["org"] = org_of.get(player["id"]) or abbr_by_id.get(player.pop("orgId", None), "")
        player.pop("orgId", None)
    data["teams"].sort(key=lambda team: team["abbr"])
    return data


def refresh(folder, write_json, season, force=False):
    """랭킹을 하루 한 번 확인한다. (latest, history, 성공 여부)를 돌려준다.

    2026-12-15 사용자 결정: 주 1회 대신 매일 순위 변동만 확인한다.
    - 같은 날(UTC)에 이미 확인했으면 다시 받지 않는다(하루 두 번 예약 중 두 번째는 건너뜀). checked.json에 확인일을 둔다.
    - 같은 주에 받은 랭킹과 내용이 같으면 파일을 바꾸지 않는다. 바뀌었으면 이번 주 스냅샷을 새 랭킹으로 바꾼다.
    - 새 주의 첫 확인은 내용이 같아도 그 주 스냅샷을 남긴다. 그래서 순위 변동(▲▼)은 계속 '지난주 대비'다.
    """
    latest_path = folder / "latest.json"
    history_path = folder / "history.json"
    checked_path = folder / "checked.json"
    latest = _read(latest_path, None)
    history = _read(history_path, [])
    week = current_week()
    today = date.today().isoformat()
    ok = True

    if _read(checked_path, {}).get("date") == today and latest and not force:
        print(f"  오늘({today}) 랭킹을 이미 확인해 다시 받지 않음")
    else:
        try:
            ranking = _collect(season)
            same = latest and latest["week"] == week and {k: latest.get(k) for k in ranking} == ranking
            if same:
                print(f"  {today} 확인: 이번 주({week}) 랭킹과 같아 그대로 둠")
            else:
                latest = {"week": week, "date": today, **ranking}
                write_json(latest_path, latest)
                count = sum(len(team["players"]) for team in latest["teams"])
                print(f"  {week} 랭킹 저장({today}): Top 100 {len(latest['top100'])}명, 팀별 {count}명")
            write_json(checked_path, {"date": today})
        except Exception as error:  # 실패하면 지난 랭킹을 그대로 쓰고, 확인일도 바꾸지 않아 다음 예약에서 다시 받는다
            ok = False
            print(f"  [실패] Pipeline 랭킹: {error}", file=sys.stderr)

    if latest:
        snapshot = {
            "week": latest["week"],
            "date": latest["date"],
            "top100": {str(p["id"]): p["rank"] for p in latest["top100"]},
            "org": {str(p["id"]): [team["abbr"], p["rank"]] for team in latest["teams"] for p in team["players"]},
        }
        history = [item for item in history if item["week"] != snapshot["week"]] + [snapshot]
        history.sort(key=lambda item: item["week"])
        write_json(history_path, history)
    return latest, history, ok


def index(latest, history):
    """선수 ID → 유망주 정보 (선수 페이지용)."""
    if not latest:
        return {}
    info = {}
    for team in latest["teams"]:
        for player in team["players"]:
            info[player["id"]] = {
                "top100": None, "org": team["abbr"], "orgRank": player["rank"],
                "eta": player["eta"], "pos": player["pos"], "level": player["level"], "club": player["club"],
            }
    for player in latest["top100"]:
        entry = info.setdefault(
            player["id"],
            {"org": player["org"], "orgRank": None, "eta": player["eta"], "pos": player["pos"],
             "level": player["level"], "club": player["club"]},
        )
        entry["top100"] = player["rank"]
    for player_id, entry in info.items():
        key = str(player_id)
        entry["history"] = [
            {"week": item["week"], "top100": item["top100"].get(key), "orgRank": (item["org"].get(key) or [None, None])[1]}
            for item in history
            if key in item["top100"] or key in item["org"]
        ]
    return info


def is_pitcher(position):
    return "HP" in position or position in ("P", "SP", "RP")


def _season_line(career, position, season):
    """올 시즌 가장 많이 뛴 레벨의 성적 한 줄. 지원 레벨의 기록이 없으면 None."""
    order = ["pitching", "batting"] if is_pitcher(position) else ["batting", "pitching"]
    for group in order:
        rows = [row for row in career.get(group, []) if row["season"] == season]
        if rows:
            amount = "outs" if group == "pitching" else "PA"
            best = max(rows, key=lambda row: row[amount])
            keys = PITCHING_KEYS if group == "pitching" else BATTING_KEYS
            return {"group": group, **{key: best.get(key) for key in keys}}
    return None


def checked_date(folder):
    """마지막으로 랭킹을 확인한 날짜. 기록이 없으면 None."""
    return _read(folder / "checked.json", {}).get("date")


def build_page(latest, history, careers, season, checked=None):
    """유망주 페이지가 읽을 데이터. checked: 마지막 확인일(랭킹이 안 바뀌어도 매일 바뀐다)."""
    previous = history[-2] if len(history) >= 2 else None

    def rows(players, previous_rank):
        result = []
        for player in players:
            row = dict(player)
            if previous:
                row["prev"] = previous_rank(player)  # 지난주 순위, 없으면 None(신규)
            row["stat"] = _season_line(careers.get(player["id"], {}), player["pos"], season)
            result.append(row)
        return result

    def previous_org_rank(abbr):
        def lookup(player):
            entry = previous["org"].get(str(player["id"]))
            return entry[1] if entry and entry[0] == abbr else None
        return lookup

    return {
        "week": latest["week"],
        "date": latest["date"],
        "checked": checked or latest["date"],
        "season": season,
        "previousWeek": previous["week"] if previous else None,
        "top100": rows(latest["top100"], lambda player: previous["top100"].get(str(player["id"]))),
        "teams": [
            {"abbr": team["abbr"], "name": team["name"], "players": rows(team["players"], previous_org_rank(team["abbr"]))}
            for team in latest["teams"]
        ],
    }
