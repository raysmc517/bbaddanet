"""MLB 시즌 평균과 상황별 성적. python scripts/player_context.py [--from 1876 --to 2026] [--averages-only]

평균은 구단 누적 기록의 합으로 계산하며 구장·리그 보정 지표가 아니다.
완료 시즌 평균은 캐시를 쓰고 현재 시즌만 다시 받는다. 상황별 성적은 지정 시즌마다 갱신한다.
실패·빈 응답·잘린 응답은 해당 시즌 기존 파일을 유지한다.
"""
import argparse
import json
import sys
from datetime import date, datetime, timezone

from careers import DATA, write
from collectors import statsapi

SITUATIONS = {"risp": "득점권", "r0": "주자 없음", "r1": "1루", "vr": "우투수/우타자 상대", "vl": "좌투수/좌타자 상대", "h": "홈", "a": "원정"}
# 평시(nr) = 주자 없음 + 1루 주자만. 득점권과 합쳐 모든 주자 상황을 겹침 없이 나눈다.
NON_RISP = ("r0", "r1")
KEYS = ("plateAppearances", "atBats", "hits", "homeRuns", "rbi", "baseOnBalls", "strikeOuts", "avg", "obp", "slg", "ops", "battersFaced", "inningsPitched", "era", "whip")
SUM_KEYS = ("plateAppearances", "atBats", "hits", "homeRuns", "rbi", "baseOnBalls", "strikeOuts", "battersFaced",
            "hitByPitch", "sacFlies", "totalBases", "earnedRuns")


def number(value):
    try:
        return float(value)
    except (ValueError, TypeError):
        return None


def outs(value):
    if value is None:
        return None
    whole, _, fraction = str(value).partition(".")
    if not whole.isdigit() or fraction not in ("", "0", "1", "2"):
        raise ValueError(f"이닝 형식 오류: {value}")
    return int(whole) * 3 + int(fraction or 0)


def rates(rows, group):
    def total(key):
        values = [number(row.get(key)) for row in rows]
        return sum(values) if values and all(v is not None for v in values) else None

    def ratio(a, b, scale=1):
        return round(a / b * scale, 5) if a is not None and b else None

    if group == "hitting":
        ab, hits, bb, hbp, sf = [total(k) for k in ("atBats", "hits", "baseOnBalls", "hitByPitch", "sacFlies")]
        obp = ratio(hits + bb + hbp, ab + bb + hbp + sf) if all(v is not None for v in (ab, hits, bb, hbp, sf)) else None
        slg = ratio(total("totalBases"), ab)
        return {"AVG": ratio(hits, ab), "OBP": obp, "SLG": slg,
                "OPS": round(obp + slg, 5) if obp is not None and slg is not None else None,
                "BBp": ratio(bb, total("plateAppearances")), "Kp": ratio(total("strikeOuts"), total("plateAppearances")),
                "ISO": round(slg - hits / ab, 5) if slg is not None and ab else None}
    innings = [outs(row.get("inningsPitched")) for row in rows]
    out_count = sum(innings) if innings and all(v is not None for v in innings) else None
    hits, bb = total("hits"), total("baseOnBalls")
    return {"ERA": ratio(total("earnedRuns"), out_count, 27),
            "WHIP": ratio(hits + bb, out_count, 3) if hits is not None and bb is not None else None,
            "Kp": ratio(total("strikeOuts"), total("battersFaced")), "BBp": ratio(bb, total("battersFaced"))}


def average(season):
    data = statsapi._get("/teams/stats", {"stats": "season", "group": "hitting,pitching", "season": season,
                                         "sportIds": 1, "gameType": "R", "limit": 100})
    result = {}
    for group in ("hitting", "pitching"):
        blocks = [b for b in data.get("stats", []) if b.get("group", {}).get("displayName") == group]
        if len(blocks) != 1:
            raise ValueError(f"{group} 평균 응답 없음")
        block = blocks[0]
        rows = block.get("splits", [])
        if not rows or len(rows) != block.get("totalSplits") or (season >= 1998 and len(rows) != 30):
            raise ValueError(f"{group} 구단 합계 누락")
        result[group] = rates([row["stat"] for row in rows], group)
        if result[group].get("AVG" if group == "hitting" else "ERA") is None:
            raise ValueError(f"{group} 평균 계산 불가")
    result["updated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    return result


def rate_text(value, digits=3):
    """API와 같은 표기(.280, 1.000). 분모가 0이면 None."""
    if value is None:
        return None
    text = f"{value:.{digits}f}"
    return text[1:] if digits == 3 and text.startswith("0.") else text


def non_risp(parts, group):
    """주자 없음·1루 기록을 합쳐 평시 기록을 만든다. 출전하지 않은 상황은 0, 항목이 빠지면 None."""
    present = [p for p in parts if p is not None]
    if not present:
        return None

    def total(key):
        values = [p.get(key) for p in present]
        return sum(values) if all(isinstance(v, (int, float)) for v in values) else None

    result = {key: total(key) for key in SUM_KEYS}
    ab, hits, bb, hbp, sf, tb = (result[k] for k in ("atBats", "hits", "baseOnBalls", "hitByPitch", "sacFlies", "totalBases"))
    avg = hits / ab if ab and hits is not None else None
    obp_den = ab + bb + hbp + sf if None not in (ab, bb, hbp, sf) else None
    obp = (hits + bb + hbp) / obp_den if obp_den and hits is not None else None
    slg = tb / ab if ab and tb is not None else None
    result.update(avg=rate_text(avg), obp=rate_text(obp), slg=rate_text(slg),
                  ops=rate_text(obp + slg) if obp is not None and slg is not None else None)
    if group == "pitching":
        innings = [p.get("inningsPitched") for p in present]
        out_count = sum(outs(v) for v in innings) if all(v is not None for v in innings) else None
        if out_count is not None:
            result["inningsPitched"] = f"{out_count // 3}.{out_count % 3}"
            result["whip"] = rate_text((hits + bb) / out_count * 3, 2) if out_count and None not in (hits, bb) else None
            result["era"] = rate_text(result["earnedRuns"] / out_count * 27, 2) if out_count and result["earnedRuns"] is not None else None
    else:
        result.pop("battersFaced", None)
    return {key: value for key, value in result.items() if key in KEYS and value is not None}


def splits(season):
    players = {}
    raw = {}
    for group in ("hitting", "pitching"):
        for code in SITUATIONS:
            data = statsapi._get("/stats", {"stats": "statSplits", "group": group, "season": season,
                                          "sportIds": 1, "gameType": "R", "sitCodes": code, "playerPool": "ALL", "limit": 10000})
            blocks = data.get("stats", [])
            if len(blocks) != 1 or not blocks[0].get("splits"):
                raise ValueError(f"{group}/{code} 상황별 기록 없음")
            block = blocks[0]
            if len(block["splits"]) != block.get("totalSplits"):
                raise ValueError(f"{group}/{code} 상황별 응답 잘림")
            for row in block["splits"]:
                if row.get("split", {}).get("code") != code:
                    raise ValueError("요청과 다른 상황 코드")
                pid = str(row["player"]["id"])
                stat = row["stat"]
                if code in NON_RISP:
                    bucket = raw.setdefault((pid, group), {})
                    if code in bucket:
                        raise ValueError("선수 합계 중복: 팀별 기록과 혼합하지 않음")
                    bucket[code] = stat
                    continue
                target = players.setdefault(pid, {}).setdefault(group, {})
                if code in target:
                    raise ValueError("선수 합계 중복: 팀별 기록과 혼합하지 않음")
                target[code] = {key: stat[key] for key in KEYS if key in stat}
    for (pid, group), bucket in raw.items():
        merged = non_risp([bucket.get(code) for code in NON_RISP], group)
        if merged:
            players.setdefault(pid, {}).setdefault(group, {})["nr"] = merged
    return {"season": season, "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "players": players}


OPENING_GRACE_DAYS = 7  # 개막 직후에는 30개 구단·상황별 표본이 아직 없을 수 있다


def opening_state(today, regular_start):
    """"before"(개막 전), "opening"(개막 직후), "open". 날짜는 YYYY-MM-DD. 개막일을 모르면 "open"으로 본다. 순수 함수."""
    if not regular_start:
        return "open"
    if today < regular_start:
        return "before"
    days = (date.fromisoformat(today) - date.fromisoformat(regular_start)).days
    return "opening" if days < OPENING_GRACE_DAYS else "open"


def main():
    now = datetime.now(timezone.utc).year
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="start", type=int, default=now)
    parser.add_argument("--to", dest="end", type=int, default=now)
    parser.add_argument("--averages-only", action="store_true")
    parser.add_argument("--refresh", action="store_true", help="완료 시즌 평균도 다시 받는다")
    args = parser.parse_args()
    if not 1876 <= args.start <= args.end <= now:
        parser.error("시즌 범위 오류")
    path = DATA / "mlb_averages.json"
    averages = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    failed = 0
    for season in range(args.end, args.start - 1, -1):
        state = "open"
        try:
            # 해가 바뀌고 개막하기 전에는 자료가 없는 것이 정상이다. 실패로 알리지 않는다.
            if season == now:
                state = opening_state(datetime.now(timezone.utc).date().isoformat(), statsapi.fetch_season_dates(season).get("regularStart"))
            if state == "before":
                print(f"{season}: 개막 전이라 건너뜀", flush=True)
                continue
            if str(season) not in averages or season == now or args.refresh:
                averages[str(season)] = average(season)
                write(path, averages)
            if not args.averages_only:
                write(DATA / "situations" / f"{season}.json", splits(season))
            print(f"{season} 저장", flush=True)
        except Exception as error:
            if state == "opening":
                print(f"{season}: 개막 직후라 자료가 아직 모자람: {error}", flush=True)
                continue
            print(f"[실패] {season}: {error} (기존 자료 유지)", file=sys.stderr, flush=True)
            failed = 1
    return failed


if __name__ == "__main__":
    sys.exit(main())
