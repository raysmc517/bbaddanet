(function () {
  "use strict";
  const { loadJson, escapeHtml: esc } = window.BB;
  const $ = (id) => document.getElementById(id);
  const time = (value) => value ? new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "시각 미제공";
  const score = (value) => value === null || value === undefined ? "-" : value;
  const teamLink = (team) => window.BB.teamLogo(team.id, 20) + '<a href="team.html?id=' + team.id + '">' + esc(team.name) + '</a>';
  let request = 0;
  async function renderGames() {
    const version = ++request;
    $("gamesFeed").textContent = "불러오는 중…";
    try {
      const data = await loadJson("data/games/" + $("gameDate").value + ".json");
      if (version !== request) return;
      const favorites = window.BB.favorites.read().teams.map((t) => t.id);
      const rows = data.games.filter((game) => !$("favoriteGames").checked ||
        favorites.includes(game.teams.home.id) || favorites.includes(game.teams.away.id));
      $("gameUpdated").textContent = "경기 자료 갱신: " + time(data.updated) + " (한국 시간) · 수집 당시 상태";
      $("gamesFeed").innerHTML = rows.map((game) => {
        const away = game.teams.away, home = game.teams.home;
        const labels = {Final:"종료", Live:"진행 중", Preview:"예정"};
        const decisions = Object.entries(game.decisions).map(([kind, person]) =>
          ({winner:"승",loser:"패",save:"세이브"}[kind] || kind) + ': <a href="player.html?id=' + person.id + '">' + esc(person.name) + '</a>').join(" · ");
        return '<article class="game-card"><p class="muted">' + (labels[game.state] || esc(game.state)) + " · " + esc(game.status) +
          " · " + time(game.start) + ' (한국 시간)</p><h3>' + teamLink(away) + ' ' + score(away.score) + ' : ' + score(home.score) + ' ' + teamLink(home) + '</h3>' +
          (game.innings.length ? '<div class="table-scroll"><table class="stats"><thead><tr><th>구단</th>' +
            game.innings.map((i) => '<th>' + i.n + '</th>').join("") + '</tr></thead><tbody>' + ["away", "home"].map((side) =>
              '<tr><th>' + teamLink(game.teams[side]) + '</th>' + game.innings.map((i) => '<td>' + score(i[side]) + '</td>').join("") + '</tr>').join("") + '</tbody></table></div>' : "") +
          '<p>' + decisions + '</p><a href="https://www.mlb.com/gameday/' + game.id + '" target="_blank" rel="noopener">MLB 경기 상세</a></article>';
      }).join("") || '<p class="status">' + ($("favoriteGames").checked ? "이 날짜에 관심 팀 경기가 없습니다. 관심 팀은 구단 페이지에서 설정하세요." : "이 날짜의 MLB 경기가 없습니다.") + '</p>';
      const params = new URLSearchParams();
      params.set("date", data.date);
      history.replaceState(null, "", "?" + params);
    } catch (_) {
      if (version === request) { $("gamesFeed").textContent = "경기 자료를 불러오지 못했습니다."; $("gameUpdated").textContent = ""; }
    }
  }
  async function init() {
    try {
      const dates = await loadJson("data/games/index.json");
      $("gameDate").innerHTML = dates.map((d) => '<option>' + esc(d) + '</option>').join("");
      const selected = new URLSearchParams(location.search).get("date");
      if (dates.includes(selected)) $("gameDate").value = selected;
      $("gameDate").addEventListener("change", renderGames);
      $("favoriteGames").addEventListener("change", renderGames);
      if (dates.length) renderGames();
      else $("gamesFeed").textContent = "수집된 경기 날짜가 없습니다.";
    } catch (_) { $("gamesFeed").textContent = "경기 날짜 목록을 불러오지 못했습니다."; }
    try {
      const news = await loadJson("data/news.json");
      $("newsUpdated").textContent = "뉴스 갱신: " + time(news.updated) + " (한국 시간)";
      $("newsFeed").innerHTML = news.items.map((item) => '<li><a href="' + window.BB.safeHref(item.url) + '" target="_blank" rel="noopener">' + esc(item.title) +
        '</a><p class="muted">보도 · ' + esc(item.source) + " · " + time(item.published) + ' (한국 시간)</p></li>').join("");
    } catch (_) { $("newsFeed").textContent = "뉴스 자료를 불러오지 못했습니다."; }
  }

  // 관심 목록 (2026-12-15 사용자 요청: '선수 성적' 칸을 관심 목록으로). 경기·뉴스와 따로 그려 한쪽이 실패해도 보인다.
  // 관심 선수는 가장 최근 시즌 MLB 기록이 있으면 핵심 기록 한 줄을 붙인다. 마이너·은퇴 선수는 이름만 둔다.
  const chip = (label, extra) => '<li>' + label + (extra ? ' <span class="muted">' + extra + "</span>" : "") + "</li>";
  async function renderFavorites() {
    const favorites = window.BB.favorites.read();
    const box = $("favoriteBox");
    const teams = favorites.teams.length
      ? '<ul class="favorite-chips">' + favorites.teams.map((t) => chip(window.BB.teamLogo(t.id, 20) + '<a href="team.html?id=' + t.id + '">' + esc(t.name) + "</a>")).join("") + "</ul>" +
        '<p class="page-note">아래 경기 결과에서 \'관심 팀 경기만\'을 켜면 이 팀들의 경기만 모아 봅니다.</p>'
      : '<p class="muted">관심 팀이 없습니다. <a href="teams.html">구단 페이지</a>에서 ☆ 관심 팀을 추가하세요.</p>';
    const playersHtml = (lines) => favorites.players.length
      ? '<ul class="favorite-chips">' + favorites.players.map((p) => chip('<a href="player.html?id=' + p.id + '">' + esc(p.name) + "</a>", lines[p.id])).join("") + "</ul>"
      : '<p class="muted">관심 선수가 없습니다. <a href="search.html">선수 검색</a>으로 선수 페이지에서 ☆ 관심 선수를 추가하세요.</p>';
    const draw = (lines, season) => {
      box.innerHTML = '<p class="favorite-group">관심 팀</p>' + teams + '<p class="favorite-group">관심 선수' + (season ? ' <span class="muted">(' + season + " MLB 기록)</span>" : "") + "</p>" + playersHtml(lines);
    };
    draw({}, null);
    if (!favorites.players.length) return;
    try {
      const meta = await loadJson("data/meta.json");
      const season = meta.leagues.find((l) => l.id === "mlb").seasons[0];
      const [batting, pitching] = await Promise.all([
        loadJson("data/mlb/batting_" + season + ".json"), loadJson("data/mlb/pitching_" + season + ".json")]);
      const { fmt } = window.BB;
      const num = (v, f) => (typeof v === "number" ? f(v) : "-");
      const lines = {};
      favorites.players.forEach((p) => {
        const parts = [];
        const b = batting.players.find((row) => String(row.id) === String(p.id));
        const pi = pitching.players.find((row) => String(row.id) === String(p.id));
        if (b) parts.push("OPS " + num(b.OPS, fmt.rate) + " · " + num(b.HR, fmt.int) + "홈런");
        if (pi) parts.push("ERA " + num(pi.ERA, fmt.dec2) + " · " + num(pi.SO, fmt.int) + "탈삼진");
        if (parts.length) lines[p.id] = parts.join(" / ");
      });
      draw(lines, season);
    } catch (_) {
      // 기록을 못 받아도 이름 목록은 이미 그렸다
    }
  }

  renderFavorites();
  window.addEventListener("storage", renderFavorites);
  init();
})();
