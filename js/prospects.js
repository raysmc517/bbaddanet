// 빠따넷 유망주 페이지
// data/milb/prospects.json (MLB Pipeline 랭킹 + 올 시즌 성적)을 읽어 표로 그린다.

(function () {
  "use strict";

  const { fmt, escapeHtml, loadJson, sortLabel, keepSortFocus } = window.BB;

  const LEVEL_ORDER = ["MLB", "AAA", "AA", "A+", "A", "ROK"];
  const STAT_LEVELS = ["MLB", "AAA", "AA", "A+", "A", "High-A", "Single-A", "Low-A"]; // 성적을 제공하는 레벨

  const $ = (id) => document.getElementById(id);
  const state = { list: "top100", type: "", pos: "", org: "", level: "", search: "", sortKey: "rank", sortDir: "asc" };
  let data = null;

  // 원본 포지션은 "SS/2B"처럼 여럿일 수 있다. 투타겸업(SS/RHP)은 타자와 투수 양쪽에서 보인다
  const positions = (p) => (p.pos || "").split("/").filter(Boolean);
  const isPitcher = (pos) => ["RHP", "LHP", "P", "SP", "RP"].includes(pos);
  const POSITIONS = [["RHP", "우완 투수"], ["LHP", "좌완 투수"], ["C", "포수"], ["1B", "1루수"], ["2B", "2루수"], ["3B", "3루수"], ["SS", "유격수"],
    ["INF", "내야수 (세부 미정)"], ["OF", "외야수"], ["UTIL", "유틸리티"]];

  // 정렬할 수 있는 열. value가 없는 선수는 방향과 관계없이 맨 아래에 둔다. asc: 처음 누르면 오름차순
  const SORTS = {
    rank: { asc: true, value: (p) => p.rank },
    move: { value: (p) => (known(p.prev) ? p.prev - p.rank : null) },
    name: { asc: true, value: (p) => p.nameKo || p.name },
    org: { asc: true, value: (p) => p.org || null },
    top100: { asc: true, value: (p) => { const rank = top100Ranks().get(p.id); return known(rank) ? rank : null; } },
    age: { asc: true, value: (p) => p.age || null },
    level: { value: (p) => { const index = LEVEL_ORDER.indexOf(p.level); return index < 0 ? null : -index; } },
    eta: { asc: true, value: (p) => p.eta || null },
  };
  const known = (value) => value !== null && value !== undefined;

  function sortPlayers(rows) {
    const { value } = SORTS[state.sortKey];
    const sign = state.sortDir === "asc" ? 1 : -1;
    const keyed = rows.map((p) => ({ p, key: value(p) }));
    keyed.sort((a, b) => {
      if (!known(a.key) || !known(b.key)) return known(a.key) ? -1 : known(b.key) ? 1 : a.p.rank - b.p.rank;
      const diff = typeof a.key === "string" ? a.key.localeCompare(b.key) : a.key - b.key;
      return diff * sign || a.p.rank - b.p.rank;
    });
    return keyed.map((item) => item.p);
  }

  function headCell(key, label, cls, desc) {
    const sorted = state.sortKey === key && !(key === "rank" && state.sortDir === "asc");
    const mark = sorted ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
    return '<th class="sortable' + (cls ? " " + cls : "") + (sorted ? " sorted" : "") + '" data-key="' + key + '"' + (desc ? ' title="' + escapeHtml(desc) + '"' : "") +
      ' aria-sort="' + (sorted ? (state.sortDir === "asc" ? "ascending" : "descending") : "none") + '">' + sortLabel(label, mark) + "</th>";
  }
  const levelLabel = (level) => ({ "A+": "High-A", A: "Single-A", ROK: "Rookie" }[level] || level);
  const levelBadge = (level) =>
    level ? '<span class="level' + (level === "MLB" ? " level-mlb" : "") + '">' + escapeHtml(levelLabel(level)) + "</span>" : "-";

  function weekLabel(week) {
    const parts = week.split("-W");
    return parts[0] + "년 " + Number(parts[1]) + "주차";
  }

  function currentPlayers() {
    if (state.list === "top100") return data.top100;
    const team = data.teams.find((item) => item.abbr === state.list);
    return team ? team.players : [];
  }

  function readUrl() {
    const params = new URLSearchParams(location.search);
    if (params.get("list")) state.list = params.get("list");
    if (["bat", "pit"].includes(params.get("type"))) state.type = params.get("type");
    if (POSITIONS.some(([key]) => key === params.get("pos"))) state.pos = params.get("pos");
    if (params.get("org")) state.org = params.get("org");
    if (Object.hasOwn(SORTS, params.get("sort") || "")) state.sortKey = params.get("sort");
    if (["asc", "desc"].includes(params.get("dir"))) state.sortDir = params.get("dir");
    if (params.get("level")) state.level = params.get("level");
    if (params.get("q")) state.search = params.get("q");
  }

  function writeUrl() {
    const params = new URLSearchParams();
    if (state.list !== "top100") params.set("list", state.list);
    if (state.type) params.set("type", state.type);
    if (state.pos) params.set("pos", state.pos);
    if (state.org) params.set("org", state.org);
    if (state.level) params.set("level", state.level);
    if (state.sortKey !== "rank" || state.sortDir !== "asc") {
      params.set("sort", state.sortKey);
      params.set("dir", state.sortDir);
    }
    if (state.search) params.set("q", state.search);
    const query = params.toString();
    history.replaceState(null, "", query ? "?" + query : location.pathname);
  }

  function renderListSelect() {
    const options = [{ value: "top100", label: "전체 Top 100" }].concat(
      data.teams.map((team) => ({ value: team.abbr, label: team.abbr + " · " + team.name }))
    );
    $("listSelect").innerHTML = options
      .map((option) => '<option value="' + escapeHtml(option.value) + '">' + escapeHtml(option.label) + "</option>")
      .join("");
    if (!options.some((option) => option.value === state.list)) state.list = "top100";
    $("listSelect").value = state.list;
  }

  function renderLevelSelect() {
    const found = new Set(currentPlayers().map((p) => p.level).filter(Boolean));
    const levels = LEVEL_ORDER.filter((level) => found.has(level)).concat([...found].filter((level) => !LEVEL_ORDER.includes(level)).sort());
    $("levelSelect").innerHTML =
      '<option value="">전체</option>' +
      levels.map((level) => '<option value="' + escapeHtml(level) + '">' + escapeHtml(levelLabel(level)) + "</option>").join("");
    if (!levels.includes(state.level)) state.level = "";
    $("levelSelect").value = state.level;
  }

  // 포지션과 구단. 지금 목록에 있는 것만 고를 수 있다. 구단은 전체 Top 100에서만 쓴다(구단 목록은 이미 한 구단이다)
  function renderPosOrgSelect() {
    const players = currentPlayers();
    const found = new Set(players.flatMap(positions));
    const shown = POSITIONS.filter(([key]) => found.has(key));
    if (!shown.some(([key]) => key === state.pos)) state.pos = "";
    $("posSelect").innerHTML = '<option value="">전체</option>' + shown.map(([key, label]) => '<option value="' + key + '">' + label + "</option>").join("");
    $("posSelect").value = state.pos;

    const isTop100 = state.list === "top100";
    const count = {};
    if (isTop100) players.forEach((p) => { if (p.org) count[p.org] = (count[p.org] || 0) + 1; });
    if (!count[state.org]) state.org = "";
    $("orgField").hidden = !isTop100;
    $("orgSelect").innerHTML = '<option value="">전체</option>' + Object.keys(count).sort().map((org) =>
      '<option value="' + escapeHtml(org) + '">' + escapeHtml(org) + " (" + count[org] + ")</option>").join("");
    $("orgSelect").value = state.org;
    // 목록에 없는 열로 정렬하고 있었으면 순위순으로 되돌린다
    if (state.sortKey === (isTop100 ? "top100" : "org") || (state.sortKey === "move" && !data.previousWeek)) {
      state.sortKey = "rank";
      state.sortDir = "asc";
    }
  }

  // 지난주 대비 순위 변동
  function changeCell(player) {
    if (player.prev === null || player.prev === undefined) return '<span class="move move-new">NEW</span>';
    const diff = player.prev - player.rank;
    if (diff > 0) return '<span class="move move-up">▲' + diff + "</span>";
    if (diff < 0) return '<span class="move move-down">▼' + -diff + "</span>";
    return '<span class="move">-</span>';
  }

  function statLine(player) {
    const s = player.stat;
    if (!s) {
      const covered = STAT_LEVELS.includes(player.level);
      return '<span class="muted">' + (covered ? "올 시즌 기록 없음" : "해당 레벨 성적 미제공") + "</span>";
    }
    const parts =
      s.group === "pitching"
        ? [
            fmt.ip(s.outs) + "이닝",
            "ERA " + (s.ERA === null ? "-" : fmt.dec2(s.ERA)),
            "FIP " + (s.FIP === null ? "-" : fmt.dec2(s.FIP)),
            "K% " + (s.Kp === null ? "-" : fmt.pct(s.Kp)),
            "BB% " + (s.BBp === null ? "-" : fmt.pct(s.BBp)),
          ]
        : [
            s.PA + "타석",
            [s.AVG, s.OBP, s.SLG].map((v) => (v === null ? "-" : fmt.rate(v))).join("/"),
            s.HR + "홈런",
            s.SB + "도루",
            "wRC+ " + (s.wRCp === null ? "-" : s.wRCp),
          ];
    return levelBadge(s.level) + ' <span class="stat-line">' + parts.join(" · ") + "</span>";
  }

  function top100Ranks() {
    return new Map(data.top100.map((p) => [p.id, p.rank]));
  }

  function render() {
    const isTop100 = state.list === "top100";
    const hasPrev = !!data.previousWeek;
    const keyword = state.search.trim().toLowerCase();
    const rows = sortPlayers(currentPlayers().filter((p) => {
      if (state.type && !positions(p).some((pos) => (state.type === "pit") === isPitcher(pos))) return false;
      if (state.pos && !positions(p).includes(state.pos)) return false;
      if (state.org && p.org !== state.org) return false;
      if (state.level && p.level !== state.level) return false;
      if (keyword && !(p.nameKo || "").toLowerCase().includes(keyword) && !p.name.toLowerCase().includes(keyword)) return false;
      return true;
    }));

    // 구단 Top 30에서 같은 주 Top 100에 든 선수의 Top 100 순위
    const top100 = isTop100 ? null : top100Ranks();
    const top100Cell = (p) => (top100
      ? '<td class="col-top100">' + (top100.has(p.id) ? top100.get(p.id) + "위" : "-") + "</td>"
      : "");

    $("tableHead").innerHTML =
      "<tr>" + headCell("rank", "순위", "col-rank") +
      (hasPrev ? headCell("move", "변동", "col-move", "지난주 대비 순위 변동") : "") +
      headCell("name", "선수", "col-name") +
      (isTop100 ? headCell("org", "구단", "col-team") : headCell("top100", "Top 100", "col-top100", "같은 주 MLB Pipeline 전체 Top 100 순위. 없으면 Top 100 밖")) +
      '<th class="col-team">포지션</th>' + headCell("age", "나이") + headCell("level", "현재 레벨", "col-team") +
      headCell("eta", "예상 데뷔", "", "MLB Pipeline이 예상하는 MLB 데뷔 연도") +
      '<th class="col-team">' + data.season + " 성적</th></tr>";

    const columnCount = 7 + (hasPrev ? 1 : 0) + 1;
    $("tableBody").innerHTML = rows.length
      ? rows.map((p) =>
          '<tr><td class="col-rank">' + p.rank + "</td>" +
          (hasPrev ? '<td class="col-move">' + changeCell(p) + "</td>" : "") +
          '<td class="col-name"><a href="player.html?id=' + p.id + '">' + escapeHtml(p.nameKo || p.name) + "</a></td>" +
          (isTop100 ? '<td class="col-team">' + escapeHtml(p.org || "-") + "</td>" : "") +
          top100Cell(p) +
          '<td class="col-team">' + escapeHtml(p.pos || "-") + "</td>" +
          "<td>" + (p.age || "-") + "</td>" +
          '<td class="col-team" title="' + escapeHtml(p.club || "") + '">' + levelBadge(p.level) + "</td>" +
          "<td>" + escapeHtml(p.eta || "-") + "</td>" +
          '<td class="col-team">' + statLine(p) + "</td></tr>"
        ).join("")
      : '<tr><td class="empty" colspan="' + columnCount + '">조건에 맞는 선수가 없습니다.</td></tr>';

    const team = data.teams.find((item) => item.abbr === state.list);
    $("status").className = "status";
    $("status").textContent =
      "MLB Pipeline " + (isTop100 ? "Top 100" : team.name + " Top 30") +
      " · " + weekLabel(data.week) + " · 순위 " + data.date + " 기준" +
      (data.checked && data.checked !== data.date ? " (" + data.checked + " 확인, 변동 없음)" : "") + " · " + rows.length + "명";
    writeUrl();
  }

  function bindEvents() {
    $("listSelect").addEventListener("change", () => {
      state.list = $("listSelect").value;
      renderPosOrgSelect();
      renderLevelSelect();
      render();
    });
    $("typeSelect").addEventListener("change", () => {
      state.type = $("typeSelect").value;
      render();
    });
    $("posSelect").addEventListener("change", () => {
      state.pos = $("posSelect").value;
      render();
    });
    $("orgSelect").addEventListener("change", () => {
      state.org = $("orgSelect").value;
      render();
    });
    $("tableHead").addEventListener("click", (event) => {
      const th = event.target.closest("th[data-key]");
      if (!th) return;
      const key = th.dataset.key;
      if (key === "rank") { state.sortKey = "rank"; state.sortDir = "asc"; }
      else if (state.sortKey === key) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
      else { state.sortKey = key; state.sortDir = SORTS[key].asc ? "asc" : "desc"; }
      keepSortFocus($("prospectTable"), event, render);
    });
    $("levelSelect").addEventListener("change", () => {
      state.level = $("levelSelect").value;
      render();
    });
    $("searchInput").addEventListener("input", () => {
      state.search = $("searchInput").value;
      render();
    });
  }

  async function init() {
    readUrl();
    try {
      data = await loadJson("data/milb/prospects.json");
    } catch (error) {
      $("status").className = "status error";
      $("status").textContent = "유망주 데이터를 불러오지 못했습니다: " + error.message;
      return;
    }
    renderListSelect();
    renderPosOrgSelect();
    renderLevelSelect();
    $("typeSelect").value = state.type;
    $("searchInput").value = state.search;
    bindEvents();
    render();
  }

  init();
})();
