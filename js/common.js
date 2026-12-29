// 빠따넷 공통 코드: 표시 형식, 열 정의, 데이터 불러오기
// 리더보드와 선수 페이지가 함께 쓴다.

window.BB = (function () {
  "use strict";

  // ---------- 표시 형식 ----------
  const fmt = {
    int: (v) => String(v),
    rate: (v) => v.toFixed(3).replace(/^(-?)0\./, "$1."), // .300
    dec2: (v) => v.toFixed(2),
    pct: (v) => (v * 100).toFixed(1) + "%",
    ip: (outs) => Math.floor(outs / 3) + "." + (outs % 3),
    dec1: (v) => v.toFixed(1),
  };

  // ---------- 열 정의 ----------
  // asc: true면 낮을수록 좋은 지표 (처음 눌렀을 때 오름차순)
  const col = (key, label, desc, format, asc) => ({ key, label, desc, format: format || fmt.int, asc: !!asc });

  const C = {
    G: col("G", "G", "경기"),
    PA: col("PA", "PA", "타석"),
    AB: col("AB", "AB", "타수"),
    R: col("R", "R", "득점"),
    H: col("H", "H", "안타"),
    D2: col("2B", "2B", "2루타"),
    D3: col("3B", "3B", "3루타"),
    HR: col("HR", "HR", "홈런"),
    RBI: col("RBI", "RBI", "타점"),
    SB: col("SB", "SB", "도루"),
    CS: col("CS", "CS", "도루 실패"),
    BB: col("BB", "BB", "볼넷"),
    SO: col("SO", "SO", "삼진"),
    AVG: col("AVG", "AVG", "타율", fmt.rate),
    OBP: col("OBP", "OBP", "출루율", fmt.rate),
    SLG: col("SLG", "SLG", "장타율", fmt.rate),
    OPS: col("OPS", "OPS", "출루율 + 장타율", fmt.rate),
    ISO: col("ISO", "ISO", "순수 장타력 (장타율 - 타율)", fmt.rate),
    BABIP: col("BABIP", "BABIP", "인플레이 타구 타율", fmt.rate),
    BBp: col("BBp", "BB%", "타석당 볼넷 비율", fmt.pct),
    Kp: col("Kp", "K%", "타석당 삼진 비율", fmt.pct, true),
    wOBA: col("wOBA", "wOBA", "가중 출루율: 출루 사건마다 득점 가치만큼 가중치를 준 출루율", fmt.rate),
    wRCp: col("wRCp", "wRC+", "조정 득점 창출력: 리그 평균이 100, 구장 보정 포함"),
    sWAR: col("sWAR", "간이WAR", "간이 WAR: 자체 계산, 수비 기여 제외", fmt.dec1),
    WAR: col("WAR", "WAR", "MLB 공식 WAR (수비 포함)", fmt.dec1),
    // 투수
    GS: col("GS", "GS", "선발 등판"),
    W: col("W", "W", "승"),
    L: col("L", "L", "패"),
    SV: col("SV", "SV", "세이브"),
    HLD: col("HLD", "HLD", "홀드"),
    IP: col("outs", "IP", "투구 이닝", fmt.ip),
    pH: col("H", "H", "피안타", fmt.int, true),
    pR: col("R", "R", "실점", fmt.int, true),
    ER: col("ER", "ER", "자책점", fmt.int, true),
    pHR: col("HR", "HR", "피홈런", fmt.int, true),
    pBB: col("BB", "BB", "볼넷 허용", fmt.int, true),
    pSO: col("SO", "SO", "탈삼진"),
    ERA: col("ERA", "ERA", "평균자책점", fmt.dec2, true),
    WHIP: col("WHIP", "WHIP", "이닝당 출루 허용", fmt.dec2, true),
    K9: col("K9", "K/9", "9이닝당 탈삼진", fmt.dec2),
    BB9: col("BB9", "BB/9", "9이닝당 볼넷", fmt.dec2, true),
    HR9: col("HR9", "HR/9", "9이닝당 피홈런", fmt.dec2, true),
    pKp: col("Kp", "K%", "상대 타자당 탈삼진 비율", fmt.pct),
    pBBp: col("BBp", "BB%", "상대 타자당 볼넷 비율", fmt.pct, true),
    KBBp: col("KBBp", "K-BB%", "탈삼진 비율 - 볼넷 비율", fmt.pct),
    pBABIP: col("BABIP", "BABIP", "인플레이 타구 피안타율", fmt.rate, true),
    FIP: col("FIP", "FIP", "수비 무관 평균자책점: 홈런, 볼넷, 삼진만으로 계산", fmt.dec2, true),
    ERAm: col("ERAm", "ERA-", "조정 평균자책점: 리그 평균이 100, 낮을수록 좋음, 구장 보정 포함", fmt.int, true),
    FIPm: col("FIPm", "FIP-", "조정 FIP: 리그 평균이 100, 낮을수록 좋음, 구장 보정 포함", fmt.int, true),
    LOBp: col("LOBp", "LOB%", "잔루 처리율: 내보낸 주자를 득점시키지 않은 비율", fmt.pct),
  };

  // 열 키 → 용어 설명 페이지(glossary.html)의 항목 id. 타자·투수가 같은 키를 쓰면 같은 항목으로 간다
  const TERMS = {
    PA: "pa-ab", AB: "pa-ab", AVG: "avg", OBP: "obp", SLG: "slg", OPS: "ops", ISO: "iso", BABIP: "babip",
    BBp: "bb-k", Kp: "bb-k", wOBA: "woba", wRCp: "wrc-plus", sWAR: "swar", WAR: "war-official",
    outs: "innings", ERA: "era", WHIP: "whip", K9: "per9", BB9: "per9", HR9: "per9", KBBp: "k-bb",
    FIP: "fip", ERAm: "era-minus", FIPm: "era-minus", LOBp: "lob", HLD: "hld",
    // 순위표·구단 연도별 성적의 열
    GB: "games-back", wcGB: "games-back", magic: "magic-number", xW: "pythagorean", luck: "pythagorean",
  };
  // 용어 설명이 있는 열이면 제목을 용어 페이지 링크로 만든다. 누르면 정렬되는 표에서는 제목 대신 표 아래 안내에 쓴다
  const termLink = (key, label) =>
    TERMS[key] ? '<a class="term-link" href="glossary.html#' + TERMS[key] + '">' + escapeHtml(label) + "</a>" : escapeHtml(label);
  // 정렬되는 표 아래에 두는 "용어 설명: …" 안내. 같은 항목으로 가는 열은 함께 적는다
  function termLegend(columns) {
    const groups = new Map();
    columns.forEach((c) => {
      const term = TERMS[c.key];
      if (!term) return;
      if (!groups.has(term)) groups.set(term, { key: c.key, labels: [] });
      if (!groups.get(term).labels.includes(c.label)) groups.get(term).labels.push(c.label);
    });
    return groups.size ? "용어 설명: " + [...groups.values()].map((g) => termLink(g.key, g.labels.join("·"))).join(", ") : "";
  }

  const COLUMNS = {
    batting: {
      basic: [C.G, C.PA, C.AB, C.R, C.H, C.D2, C.D3, C.HR, C.RBI, C.SB, C.CS, C.BB, C.SO, C.AVG, C.OBP, C.SLG, C.OPS],
      saber: [C.PA, C.AVG, C.OBP, C.SLG, C.OPS, C.ISO, C.BABIP, C.BBp, C.Kp, C.wOBA, C.wRCp, C.sWAR, C.WAR],
    },
    pitching: {
      basic: [C.G, C.GS, C.W, C.L, C.SV, C.HLD, C.IP, C.pH, C.pR, C.ER, C.pHR, C.pBB, C.pSO, C.ERA, C.WHIP],
      saber: [C.IP, C.ERA, C.FIP, C.ERAm, C.FIPm, C.WHIP, C.K9, C.BB9, C.HR9, C.pKp, C.pBBp, C.KBBp, C.pBABIP, C.LOBp, C.sWAR, C.WAR],
    },
  };

  const isStarter = (p) => p.G > 0 && p.GS * 2 >= p.G;

  const escapeHtml = (text) =>
    String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  // 외부 데이터(위키백과·RSS·계약 출처 등)의 주소를 링크에 넣기 전에 http(s) 주소인지 확인한다.
  // javascript: 같은 주소는 "#"으로 바꾼다. 반환값은 이미 HTML 이스케이프돼 있어 href="..."에 그대로 넣는다.
  const safeHref = (url) => {
    try {
      const parsed = new URL(String(url));
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? escapeHtml(parsed.href) : "#";
    } catch (error) {
      return "#";
    }
  };

  // ---------- MLB 구단 로고 ----------
  // 파일을 저장하지 않고 MLB 공식 이미지 주소로만 건다(2026-11-17 사용자 결정). 다크 모드는 어두운 배경용 로고.
  // 이름 바로 옆에 두므로 대체 텍스트는 비워 이름을 두 번 읽지 않게 한다. 못 받으면 아래 error 처리로 숨긴다.
  const LOGO_BASE = "https://www.mlbstatic.com/team-logos/";
  const teamLogo = (id, size) => {
    const px = size || 20;
    return '<picture class="mlb-logo"><source media="(prefers-color-scheme: dark)" srcset="' + LOGO_BASE + "team-cap-on-dark/" + encodeURIComponent(id) + '.svg">' +
      '<img src="' + LOGO_BASE + encodeURIComponent(id) + '.svg" alt="" width="' + px + '" height="' + px + '" loading="lazy"></picture>';
  };
  if (document.addEventListener) {
    document.addEventListener("error", (event) => {
      const img = event.target;
      if (img && img.tagName === "IMG" && img.closest && img.closest(".mlb-logo")) img.closest(".mlb-logo").style.visibility = "hidden";
    }, true);
  }

  // ---------- 트레이드 대가 (scripts/moves.py의 CONSIDERATIONS와 같게 유지) ----------
  // 원문(영문) "A traded X to B for Y."에서 선수가 아닌 대가를 찾는다. 금액·실제 지명 선수는 만들지 않는다.
  const TRADE_PAY = [
    ["cash", "현금", /\bcash\b/i],
    ["ptbnl", "추후 지명 선수", /to be named later/i],
    ["future", "추후 조건", /future considerations/i],
    ["intl", "국제 보너스 풀", /international (bonus|signing|slot)|bonus pool/i],
    ["draft", "드래프트 지명권", /draft pick|competitive balance|round pick/i],
  ];
  const tradePay = {
    label: (key) => (TRADE_PAY.find((item) => item[0] === key) || [key, key])[1],
    // 이 선수의 맞은편(받은 쪽) 문장에서 찾은 대가 키 목록. 이름을 못 찾으면 빈 목록
    of: (desc, name) => {
      const parts = String(desc || "").split(/\sfor\s/);
      if (parts.length < 2 || !name) return [];
      const left = parts[0], right = parts.slice(1).join(" for ");
      const text = left.includes(name) ? right : right.includes(name) ? left : "";
      return TRADE_PAY.filter((item) => text && item[2].test(text)).map((item) => item[0]);
    },
  };

  const cache = new Map();
  async function loadJson(url, options) {
    if (!cache.has(url)) {
      const res = await fetch(url, options);
      if (!res.ok) throw new Error(url + " (" + res.status + ")");
      cache.set(url, await res.json());
    }
    return cache.get(url);
  }

  // 값이 없으면 "-"로 표시
  const cell = (column, row) => {
    const value = row[column.key];
    return value === null || value === undefined ? "-" : column.format(value);
  };

  // 데이터에 값이 하나도 없는 열은 뺀다 (예: 공식 WAR은 MLB에만 있다)
  const visibleColumns = (columns, rows) =>
    columns.filter((column) => rows.some((row) => row[column.key] !== null && row[column.key] !== undefined));

  // ---------- 표 정렬 머리글 (2026-12-15) ----------
  // 정렬할 수 있는 열 제목은 버튼으로 만들어 Tab·Enter·Space로도 정렬할 수 있게 한다. 클릭은 바깥 th로 올라가 각 페이지가 처리한다.
  const sortLabel = (label, mark) =>
    '<button type="button" class="sort-button">' + escapeHtml(label) + '<span aria-hidden="true">' + (mark || "") + "</span></button>";
  // 정렬하면 표를 새로 그려 초점과 가로 스크롤 위치가 사라진다. 다시 그린 뒤 같은 순서의 버튼·표로 되돌린다.
  function keepSortFocus(root, event, render) {
    const buttons = () => Array.from(root.querySelectorAll(".sort-button"));
    const index = buttons().indexOf(event.target.closest("th").querySelector(".sort-button"));
    const scroller = event.target.closest(".table-scroll");
    const left = scroller ? scroller.scrollLeft : 0;
    render();
    const button = buttons()[index];
    if (!button) return;
    const next = button.closest(".table-scroll");
    if (next) next.scrollLeft = left;
    button.focus({ preventScroll: true });
  }

  // 원본 포지션 X는 '알 수 없음'이라 값이 없는 것으로 보여준다
  const posText = (pos) => (pos === "TWP" ? "투타겸업" : pos && pos !== "X" ? pos : "-");
  // 선수 페이지처럼 자리가 넉넉한 곳에서 쓰는 한국어 포지션 이름. 모르는 약자는 그대로 둔다
  const POSITIONS = { P: "투수", C: "포수", "1B": "1루수", "2B": "2루수", "3B": "3루수", SS: "유격수", LF: "좌익수", CF: "중견수", RF: "우익수",
    IF: "내야수", OF: "외야수", DH: "지명타자", TWP: "투타겸업", PH: "대타", PR: "대주자", UT: "유틸리티" };
  const posName = (pos) => POSITIONS[pos] || (pos && pos !== "X" ? pos : "");
  // 지구 우승 시즌. 지구 1위는 반드시 포스트시즌에 나가므로 진출 기록이 있는 해만 센다.
  // 그래서 파업으로 끝난 1994년과 진행 중인 시즌은 빠진다. 전·후반기로 나눈 1981년은 전체 승률 1위 기준이다.
  const divisionTitles = (rows) => rows.filter((row) => row.rankType === "div" && row.rank === 1 && row.post);

  // 'AL East' → 'AL 동부', 'INT West' → 'INT 서부'. 방향이 아니면 그대로
  const DIRECTIONS = { East: "동부", West: "서부", Central: "중부", North: "북부", South: "남부", Northeast: "북동부", Southwest: "남서부" };
  const divisionLabel = (short) => String(short || "").split(" ").map((word) => DIRECTIONS[word] || word).join(" ");

  // ---------- 구단·구장 표시 ----------
  const has = (v) => v !== null && v !== undefined && v !== "";
  const TURF = { Grass: "천연잔디", "Artificial Turf": "인조잔디" };
  const ROOF = { Open: "개방형", Retractable: "개폐식", Dome: "돔" };
  const venue = {
    turf: (v) => (has(v) ? TURF[v] || v : "-"),
    roof: (v) => (has(v) ? ROOF[v] || v : "-"),
    capacity: (v) => (has(v) ? v.toLocaleString("ko-KR") + "명" : "-"),
    meters: (feet) => Math.round(feet * 0.3048),
    place: (v) => [v.city, v.state, v.country && v.country !== "USA" ? v.country : ""].filter(has).join(", ") || "-",
    pf: (v) => (has(v) ? v.toFixed(3) : "-"),
  };

  // ---------- 명예의 전당 선출 방식 (data/hof_votes.json, scripts/hof_votes.py) ----------
  // 원본(위키백과 회원 목록)의 방식 표기: BBWAA(기자단) 또는 위원회 약칭. 위원회는 이름을 풀어 쓴다.
  const HOF_COMMITTEE = {
    VC: "베테랑 위원회", NLC: "니그로리그 위원회", SCNL: "니그로리그 특별위원회",
    EE: "Expansion Era 위원회", TG: "Today's Game 위원회", MB: "Modern Baseball 위원회",
    GD: "Golden Days 위원회", EB: "Early Baseball 위원회", CLB: "Classic Baseball 위원회",
    COB: "Contemporary Baseball 위원회", PI: "Pre-Integration 위원회", GE: "Golden Era 위원회",
  };
  const ordinal = (n) => n + "번째";
  const hof = {
    isWriters: (vote) => vote && vote.method === "BBWAA",
    // "기자단 투표" 또는 "위원회 선출 (Classic Baseball 위원회)"
    method: (vote) => {
      if (!vote) return "";
      if (vote.method === "BBWAA") return "기자단 투표";
      const code = (vote.method.match(/\(([A-Z]+)\)/) || [])[1] || vote.method.split(" ")[0];
      return "위원회 선출" + (HOF_COMMITTEE[code] ? " (" + HOF_COMMITTEE[code] + ")" : "");
    },
    pct: (vote) => (vote && Number.isFinite(vote.pct) ? (Number.isInteger(vote.pct) ? vote.pct : vote.pct.toFixed(2)) + "%" : ""),
    ballot: (vote) => (vote && vote.ballot ? (vote.ballot === 1 ? "첫 투표" : ordinal(vote.ballot) + " 투표") : ""),
  };

  // ---------- 1~3위 상징 (순위표·대문 개인 순위, 2026-11-25 사용자 요구) ----------
  // 1위 홈플레이트, 2위 베이스, 3위 야구공. 메달 색을 쓰지 않고 모양으로 구분한다
  const RANK_SHAPES = {
    1: { name: "홈플레이트", shape: '<polygon class="plate" points="3,3 21,3 21,13.5 12,21.5 3,13.5"/>', num: "plate-num", y: 11 },
    2: { name: "베이스", shape: '<polygon class="base" points="12,1.8 22.2,12 12,22.2 1.8,12"/>', num: "base-num", y: 12 },
    3: { name: "야구공", shape: '<circle class="ball" cx="12" cy="12" r="10"/><path class="seam" d="M5 5.2 Q8.2 12 5 18.8"/><path class="seam" d="M19 5.2 Q15.8 12 19 18.8"/>', num: "ball-num", y: 12 },
  };
  function rankMark(rank, label) {
    const mark = RANK_SHAPES[rank];
    if (!mark) return String(rank);
    return '<svg class="rank-mark" viewBox="0 0 24 24" role="img" aria-label="' + (label === false ? mark.name : rank + "위") + '">' +
      (label === false ? "" : "<title>" + rank + "위</title>") + mark.shape +
      '<text class="' + mark.num + '" x="12" y="' + mark.y + '" text-anchor="middle" dominant-baseline="central">' + rank + "</text></svg>";
  }

  // ---------- 좁은 화면 메뉴 (2026-11-25 UI/UX 점검) ----------
  // 메뉴가 10개라 휴대폰에서는 절반이 가려진다. '메뉴' 버튼을 머리글에 넣고, 누르면 모든 메뉴를 격자로 펼친다.
  // 넓은 화면에서는 버튼을 숨기고 기존 가로 메뉴를 그대로 쓴다(css/style.css).
  (function setupNavMenu() {
    const nav = document.querySelector(".site-header .header-nav");
    if (!nav) return;
    nav.id = nav.id || "siteNav";
    const current = nav.querySelector('[aria-current="page"]');
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nav-toggle";
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", nav.id);
    button.innerHTML = '<span class="nav-toggle-icon" aria-hidden="true"></span>메뉴' +
      (current ? '<span class="nav-toggle-current">· ' + escapeHtml(current.textContent.trim()) + "</span>" : "");
    nav.before(button);
    const close = () => { button.setAttribute("aria-expanded", "false"); nav.classList.remove("open"); };
    button.addEventListener("click", () => {
      const open = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(open));
      nav.classList.toggle("open", open);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && nav.classList.contains("open")) { close(); button.focus(); }
    });
  })();

  // ---------- 머리글 빠른 선수 검색 (2026-12-15 2차 화면 개선) ----------
  // 어느 페이지에서든 선수 이름으로 바로 검색 페이지로 간다. 넓은 화면에서만 보이고(css), 좁은 화면은 메뉴의 '전체 선수 검색'을 쓴다.
  // 검색 페이지에는 큰 검색창이 있어 넣지 않는다.
  (function setupHeaderSearch() {
    const row = document.querySelector(".site-header .header-row");
    if (!row || /search\.html$/.test(location.pathname)) return;
    const form = document.createElement("form");
    form.className = "header-search";
    form.action = "search.html";
    form.setAttribute("role", "search");
    form.innerHTML = '<label class="visually-hidden" for="headerQuery">선수 검색 (영문 이름)</label>' +
      '<input id="headerQuery" name="q" type="search" placeholder="선수 검색 (영문)" autocomplete="off">';
    row.appendChild(form);
    const link = row.querySelector('.header-nav a[href="search.html"]');
    if (link) link.classList.add("nav-search-link");
  })();

  // ---------- 현재 위치 표시 (구단 > 다저스 > 선수단) ----------
  // items: [[이름, 주소 또는 null]]. 마지막 항목은 현재 페이지라 링크 없이 둔다.
  function breadcrumb(items) {
    const nav = document.getElementById("breadcrumb");
    if (!nav) return;
    nav.innerHTML = items.map(([label, href], i) => (href && i < items.length - 1
      ? '<a href="' + escapeHtml(href) + '">' + escapeHtml(label) + "</a>"
      : '<span aria-current="page">' + escapeHtml(label) + "</span>")).join('<span class="breadcrumb-sep" aria-hidden="true">›</span>');
    nav.hidden = false;
  }

  // ---------- 금지약물 징계 표시 (data/ped.json, scripts/ped.py, 2026-11-18 사용자 요구) ----------
  // MLB·마이너리그 공식 징계를 받은 선수의 이름 뒤에 *를 붙인다. 징계 없이 이름만 거론된 선수는 넣지 않는다.
  // 페이지마다 표를 그리는 방식이 달라, 선수 페이지 링크(player.html?id=)가 화면에 생기면 찾아서 붙인다.
  const PED_TITLE = "금지약물 징계 기록 (MLB·마이너리그 공식 징계)";
  const pedData = loadJson("data/ped.json").catch(() => ({ players: {} }));
  const pedMark = () => '<sup class="ped-mark" title="' + PED_TITLE + '">*</sup>';
  // 마우스를 올려야 보이는 title은 휴대폰에서 볼 수 없으므로, *가 하나라도 붙으면 본문 끝에 뜻을 적는다.
  function addPedLegend() {
    const main = document.querySelector("main");
    if (!main || main.querySelector(".ped-legend")) return;
    main.insertAdjacentHTML("beforeend",
      '<p class="ped-legend muted">이름 뒤 <span class="ped-mark">*</span> 표시는 MLB·마이너리그 공식 금지약물 징계 기록이 있는 선수입니다. ' +
      '징계 내용은 선수 페이지에 있습니다.</p>');
  }
  function markPedLinks(players, root) {
    let marked = false;
    root.querySelectorAll('a[href^="player.html?id="]:not([data-ped])').forEach((link) => {
      link.dataset.ped = "";
      const id = new URLSearchParams(link.getAttribute("href").split("?")[1]).get("id");
      if (players[id]) {
        link.insertAdjacentHTML("beforeend", pedMark());
        marked = true;
      }
    });
    if (marked) addPedLegend();
  }
  pedData.then((data) => {
    const players = data.players || {};
    markPedLinks(players, document);
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; markPedLinks(players, document); });
    }).observe(document.body, { childList: true, subtree: true });
  });

  return { fmt, COLUMNS, isStarter, escapeHtml, safeHref, teamLogo, tradePay, breadcrumb, loadJson, cell, visibleColumns, venue, has, hof, pedData, pedMark, PED_TITLE, rankMark, RANK_SHAPES, TERMS, sortLabel, keepSortFocus, posText, posName, termLink, termLegend, divisionTitles, divisionLabel };
})();
