"""과거 시즌(1876~2023) MLB 선수의 세이버 지표: python scripts/past_saber.py [--from 1876] [--to 2023] [--refresh] [--cached] [--check 1930]

최근 시즌(build.py)과 같은 공식(sabermetrics/calc.py)을 그 시즌의 리그 상수·파크팩터로 계산한다. 최근 시즌 상수를 대신 쓰지 않는다.
- 리그 상수: 커리어 캐시(data/careers)의 MLB 팀별 행을 시즌·리그로 합쳐 구한다 (외부 요청 없음).
  AL·NL은 최근 시즌처럼 함께, 그 밖의 메이저리그(아메리칸 어소시에이션, 페더럴리그, 니그로리그 등)는 리그마다 따로 구한다.
- 파크팩터: 그 시즌과 앞뒤 한 시즌의 일정(같은 구장만 합침). 원본에 일정이 없는 옛 시즌은 구장 보정 없이 계산한다.
- WAR: MLB 공식 제공 값. 간이 WAR는 시즌별 수비 위치가 없어 계산하지 않는다.
- wRC+의 리그 평균에서 투수의 타석은 뺀다(공식 값과 같은 방식).
- 원본에 없는 고의4구·희생플라이·사구는 계산에서만 0으로 본다. 표의 해당 칸은 미제공 그대로다.

파일
- data/saber_sources/{시즌}.json: 수집 캐시(팀별 리그, 구장별 득점 합계, 공식 WAR). 브라우저가 읽지 않는다. 시즌당 요청 4회.
- data/saber/{선수 ID 끝 두 자리}.json: 화면용. 선수 페이지가 하나만 읽는다.
  {선수 ID: {"b": {"1930": [wOBA, wRC+, WAR]}, "p": {"1930": [FIP, ERA-, FIP-, LOB%, WAR]}}}
  한 시즌 여러 팀이면 "1930-147"(팀 ID) 행이 더 있고 WAR 자리는 비운다. "1930"은 팀별 값을 타석·아웃으로 가중한 값이다.
- data/saber/constants.json: 시즌·리그 묶음별 상수.
한 시즌이라도 수집에 실패하면 화면용 파일을 바꾸지 않는다. 받은 시즌은 캐시에 남아 다시 실행하면 이어서 받는다.
"""

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from build import SEASONS
from careers import write
from collectors import statsapi
from sabermetrics import calc, parkfactors

DATA = Path(__file__).resolve().parent.parent / "data"
SOURCES = DATA / "saber_sources"
OUTPUT = DATA / "saber"
FIRST_SEASON = 1876
LAST_SEASON = min(SEASONS) - 1
MAJOR = {"American League", "National League"}
BAT_KEYS = calc.BAT_KEYS + ["G"]
PIT_KEYS = calc.PIT_KEYS + ["G", "GS"]


# ---------- 수집 ----------
def official(group, season):
    """MLB 공식 세이버 지표. 선수 ID → 원본 값."""
    return statsapi.fetch_official_saber(group, 1, season)


def fetch_source(season):
    data = statsapi._get("/teams", {"sportId": 1, "season": season, "fields": "teams,id,league,name"})
    leagues = {str(team["id"]): (team.get("league") or {}).get("name", "") for team in data.get("teams", [])}
    if not leagues:
        raise ValueError(f"{season} 구단 목록이 비어 있음")
    war = {}
    for key, group in (("b", "hitting"), ("p", "pitching")):
        rows = official(group, season)
        if not rows:
            raise ValueError(f"{season} 공식 {group} WAR 응답이 비어 있음")
        war[key] = {str(pid): round(stat["war"], 1) for pid, stat in sorted(rows.items()) if stat.get("war") is not None}
    tally = parkfactors._tally(statsapi.fetch_games(1, season))
    return {"season": season, "leagues": leagues, "park": {str(team): info for team, info in tally.items()}, "war": war}


def collect(seasons, refresh=False):
    failed = []
    for season in seasons:
        path = SOURCES / f"{season}.json"
        if path.exists() and not refresh:
            continue
        try:
            write(path, fetch_source(season))
            print(f"{season} 수집", flush=True)
        except Exception as error:
            failed.append(season)
            print(f"[실패] {season} 과거 세이버 원본: {error}", file=sys.stderr, flush=True)
    return failed


# ---------- 계산 ----------
def stint_rows(career, group):
    """커리어 캐시 → MLB 팀별 행 (계산용으로 빈 값은 0). 순수 함수."""
    keys = BAT_KEYS if group == "batting" else PIT_KEYS
    return [
        {"season": row["season"], "team": str(row["teamId"]), "nt": 1, "pos": "", **{key: row.get(key) or 0 for key in keys}}
        for row in career.get(group, [])
        if row.get("level") == "MLB" and row.get("teamId") and FIRST_SEASON <= row["season"] <= LAST_SEASON
    ]


def mark_pitchers(batting, pitching):
    """그 시즌 등판이 타격 출장의 절반 이상인 선수의 타격 행에 표시한다. 공식 wRC+처럼 리그 평균에서 투수의 타격을 빼기 위해서다."""
    games = {}
    for index, rows in enumerate((batting, pitching)):
        for row in rows:
            games.setdefault(row["id"], [0, 0])[index] += row["G"]
    for row in batting:
        at_bat, mound = games[row["id"]]
        row["pitcher"] = mound > 0 and mound * 2 >= at_bat


def calculate(batting, pitching, leagues, park):
    """한 시즌의 모든 행에 지표를 채운다. {리그 묶음: 상수}를 돌려준다. 순수 함수(행은 바꾼다).

    구단의 리그를 모르는 행은 리그 기준을 정할 수 없어 계산하지 않는다.
    """
    mark_pitchers(batting, pitching)
    groups = {}
    for index, rows in enumerate((batting, pitching)):
        for row in rows:
            row["lg"] = leagues.get(row["team"], "")
            if row["lg"]:
                key = "AL·NL" if row["lg"] in MAJOR else row["lg"]
                groups.setdefault(key, ([], []))[index].append(row)
    constants = {}
    for key, (bat, pit) in groups.items():
        if not sum(row["outs"] for row in pit) or not sum(row["AB"] for row in bat):
            continue
        result = calc.apply(bat, pit, park)
        result.pop("parkFactors")
        constants[key] = result
    return constants


def _weighted(rows, key, weight):
    pairs = [(row.get(key), weight(row)) for row in rows]
    total = sum(w for value, w in pairs if value is not None)
    return sum(value * w for value, w in pairs if value is not None) / total if total else None


def _round(value, digits):
    return None if value is None else round(value, digits) if digits else round(value)


def season_entry(rows, group, war):
    """한 선수의 한 시즌 행들 → {"1930": [...], "1930-147": [...]}. 순수 함수."""
    if group == "batting":
        def values(items):
            chances = lambda r: r["AB"] + r["BB"] - r["IBB"] + r["SF"] + r["HBP"]
            return [_round(_weighted(items, "wOBA", chances), 3), _round(_weighted(items, "wRCp", lambda r: r["PA"]), 0)]
    else:
        def values(items):
            outs = lambda r: r["outs"]
            total = {key: sum(r[key] for r in items) for key in ("H", "BB", "HBP", "R", "HR")}
            runners = total["H"] + total["BB"] + total["HBP"]
            base = runners - 1.4 * total["HR"]
            known = any(r.get("FIP") is not None for r in items)
            return [_round(_weighted(items, "FIP", outs), 2), _round(_weighted(items, "ERAm", outs), 0),
                    _round(_weighted(items, "FIPm", outs), 0),
                    round((runners - total["R"]) / base, 4) if known and base > 0 else None]
    season = str(rows[0]["season"])
    entry = {season: values(rows) + [war]}
    if len(rows) > 1:
        entry.update({f"{season}-{row['team']}": values([row]) + [None] for row in rows})
    return {key: value for key, value in entry.items() if any(item is not None for item in value)}


def load_stints(folder=None):
    """커리어 캐시 전체 → {시즌: {"batting": [행], "pitching": [행]}}. 행에 선수 ID(id)를 붙인다."""
    def read(path):
        career = json.loads(path.read_text(encoding="utf-8"))
        return path.stem, {group: stint_rows(career, group) for group in ("batting", "pitching")}
    seasons = {}
    with ThreadPoolExecutor(16) as pool:
        for pid, groups in pool.map(read, sorted((folder or DATA / "careers").glob("*.json"))):
            for group, rows in groups.items():
                for row in rows:
                    row["id"] = pid
                    seasons.setdefault(row["season"], {"batting": [], "pitching": []})[group].append(row)
    return seasons


def park_factors(season, sources):
    """그 시즌과 앞뒤 한 시즌만 합친 파크팩터 {팀 ID: 값}. 일정이 없으면 빈 표(구장 보정 없음)."""
    tallies = {year: sources[year]["park"] for year in (season - 1, season, season + 1) if sources.get(year, {}).get("park")}
    return parkfactors.from_tallies(tallies).get(season, {})


def build(seasons_rows, sources):
    """{선수 ID: {"b": {...}, "p": {...}}}, {시즌: 상수}"""
    players, constants = {}, {}
    for season in sorted(seasons_rows):
        rows, source = seasons_rows[season], sources[season]
        constants[str(season)] = calculate(rows["batting"], rows["pitching"], source["leagues"], park_factors(season, sources))
        for group, key in (("batting", "b"), ("pitching", "p")):
            mine = {}
            for row in rows[group]:
                mine.setdefault(row["id"], []).append(row)
            for pid, items in mine.items():
                entry = season_entry(items, group, source["war"][key].get(pid))
                if entry:
                    players.setdefault(pid, {}).setdefault(key, {}).update(entry)
    return players, constants


def check(season, players):
    """공식 wRC+·FIP·ERA-·FIP-와의 차이를 출력한다 (합격 판정은 하지 않는다)."""
    plans = (("b", "hitting", [("wRC+", 1, "wRcPlus")], lambda s: s.get("wRc", 0) >= 40),
             ("p", "pitching", [("FIP", 0, "fip"), ("ERA-", 1, "eraMinus"), ("FIP-", 2, "fipMinus")], lambda s: abs(s.get("war", 0)) >= 1))
    for key, group, metrics, enough in plans:
        theirs = {str(pid): stat for pid, stat in official(group, season).items() if enough(stat)}
        for label, index, name in metrics:
            diffs = []
            for pid, stat in theirs.items():
                mine = players.get(pid, {}).get(key, {}).get(str(season))
                if mine and mine[index] is not None and stat.get(name) is not None:
                    diffs.append(mine[index] - stat[name])
            if diffs:
                print(f"{season} {label}: {len(diffs)}명, 평균 오차 {sum(map(abs, diffs)) / len(diffs):.2f}, 치우침 {sum(diffs) / len(diffs):+.2f}, 최대 {max(diffs, key=abs):+.1f}", flush=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from", dest="start", type=int, default=FIRST_SEASON)
    parser.add_argument("--to", dest="end", type=int, default=LAST_SEASON)
    parser.add_argument("--refresh", action="store_true", help="이미 받은 시즌 원본도 다시 받는다")
    parser.add_argument("--cached", action="store_true", help="받아 둔 원본만으로 다시 계산한다 (외부 요청 없음)")
    parser.add_argument("--collect-only", action="store_true", help="원본만 받고 계산하지 않는다")
    parser.add_argument("--check", type=int, action="append", default=[], help="이 시즌을 공식 값과 비교해 출력 (여러 번 가능)")
    args = parser.parse_args(argv)
    if not FIRST_SEASON <= args.start <= args.end <= LAST_SEASON:
        parser.error(f"시즌 범위는 {FIRST_SEASON}~{LAST_SEASON}")
    if not args.cached:
        # 마지막 시즌의 파크팩터에 다음 시즌 일정도 쓴다
        failed = collect(range(args.end + 1, args.start - 1, -1), args.refresh)
        if failed:
            print(f"[실패] 과거 세이버: {len(failed)}개 시즌을 받지 못해 화면용 파일 유지 (다시 실행하면 이어서 받음)", file=sys.stderr)
            return 1
    if args.collect_only:
        return 0
    sources = {int(path.stem): json.loads(path.read_text(encoding="utf-8")) for path in SOURCES.glob("*.json")}
    missing = [season for season in range(FIRST_SEASON, LAST_SEASON + 1) if season not in sources]
    if missing:
        print(f"[실패] 과거 세이버: 원본이 없는 시즌 {missing[:5]} 등 {len(missing)}개 (화면용 파일 유지)", file=sys.stderr)
        return 1
    players, constants = build(load_stints(), sources)
    buckets = {f"{index:02d}": {} for index in range(100)}
    for pid in sorted(players, key=int):
        buckets[pid[-2:].zfill(2)][pid] = players[pid]
    for name, bucket in buckets.items():
        write(OUTPUT / f"{name}.json", bucket)
    write(OUTPUT / "constants.json", constants)
    print(f"과거 세이버 {len(players)}명 저장 ({FIRST_SEASON}~{LAST_SEASON})", flush=True)
    for season in args.check:
        check(season, players)
    return 0


if __name__ == "__main__":
    sys.exit(main())
