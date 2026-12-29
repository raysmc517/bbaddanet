// 빠따넷 대문
// 순위·경기·뉴스·이동의 최신 몇 건을 저장된 JSON에서 읽어 미리 보여준다. 각 영역은 따로 실패한다.

(function () {
  "use strict";

  const { loadJson, escapeHtml: esc, fmt, rankMark } = window.BB;
  const $ = (id) => document.getElementById(id);
  const kst = (value, options) => new Date(value).toLocaleString("ko-KR", Object.assign({ timeZone: "Asia/Seoul" }, options));
  const DIRECTIONS = { East: "동부", West: "서부", Central: "중부" };
  const MOVE_TYPES = { trade: "트레이드", sign: "FA 계약", claim: "웨이버 클레임", release: "방출", fa: "FA 선언" };

  const fail = (id, text) => { $(id).innerHTML = '<p class="status">' + esc(text) + "</p>"; };
  // 미리보기 영역은 내용이 길어 화면 읽기 프로그램에 실시간으로 읽히지 않게 두고, 다 불러오면 aria-busy만 끈다
  const done = (id) => () => $(id).setAttribute("aria-busy", "false");

  // MLB 공식 로고. 파일을 저장하지 않고 주소로만 걸며(js/team.js와 같은 방식) 못 받으면 숨긴다
  const LOGO_BASE = "https://www.mlbstatic.com/team-logos/";
  const logo = (team) =>
    '<picture class="home-logo"><source media="(prefers-color-scheme: dark)" srcset="' + LOGO_BASE + "team-cap-on-dark/" + team.id + '.svg">' +
    '<img src="' + LOGO_BASE + team.id + '.svg" alt="" width="32" height="32" loading="lazy"></picture>';
  const hideBrokenLogos = (root) => root.querySelectorAll(".home-logo img").forEach((img) =>
    img.addEventListener("error", () => { img.parentNode.style.visibility = "hidden"; }));

  const currentSeason = loadJson("data/meta.json").then((meta) => ({ meta, season: meta.leagues.find((l) => l.id === "mlb").seasons[0] }));

  // 팀 순위: 가장 최근 시즌의 MLB 지구 1위 6팀 또는 와일드카드 진출권 6팀(리그당 3팀).
  // 옆 '개인 순위'의 타자/투수 버튼과 같은 모양의 버튼으로 바꿔 본다(2026-12-15 사용자 결정 A안).
  let standingView = "division";
  const teamRow = (label, t, extra) => {
    const pct = t.W + t.L ? fmt.rate(t.W / (t.W + t.L)) : "-";
    return "<li>" + label + logo(t) + '<a class="home-team" href="team.html?id=' + t.id + '">' + esc(t.name) + "</a>" +
      '<span class="home-record">' + t.W + "-" + t.L + ' <span class="muted">' + pct + "</span>" + (extra || "") + "</span></li>";
  };
  // 와일드카드 승차: 진출권 안쪽 팀은 음수로 저장돼 있어 +를 붙인다(js/standings.js와 같은 표기). 3위는 기준이라 '-'
  const wcBack = (value) => (value === null || value === undefined || value === 0 ? "-" : value < 0 ? "+" + (-value).toFixed(1) : value.toFixed(1));

  function renderStandings(mlb, season) {
    const wc = standingView === "wc";
    const leagues = mlb.leagues.map((league) => {
      let rows;
      if (wc) {
        const cut = league.wildCards || 3;
        rows = league.divisions.flatMap((division) => division.teams)
          .filter((t) => typeof t.wcRank === "number" && t.wcRank <= cut)
          .sort((a, b) => a.wcRank - b.wcRank)
          .map((t) => teamRow('<span class="home-wc-rank">WC' + t.wcRank + "</span>", t, '<span class="home-gb" title="와일드카드 3위와의 승차">' + wcBack(t.wcGB) + "</span>"))
          .join("");
      } else {
        rows = league.divisions.map((division) => {
          const word = String(division.short || "").split(" ").pop();
          return teamRow('<span class="home-division">' + esc(DIRECTIONS[word] || word) + "</span>", division.teams[0]);
        }).join("");
      }
      return '<section class="home-league"><h4>' + esc(league.name) + '</h4><ul class="home-leaders">' + (rows || '<li class="muted">와일드카드 순위 없음</li>') + "</ul></section>";
    });
    const caption = wc ? season + " MLB 와일드카드 진출권 (리그당 3팀) · 오른쪽 숫자는 3위와의 승차" : season + " MLB 지구 1위";
    $("homeStandings").innerHTML = '<p class="muted">' + caption + "</p>" + '<div class="home-leagues">' + leagues.join("") + "</div>";
    hideBrokenLogos($("homeStandings"));
    $("homeMoreStandings").href = "standings.html" + (wc ? "?view=wc" : "");
  }

  async function standings() {
    const { meta, season } = await currentSeason;
    const data = await loadJson("data/standings_" + season + ".json");
    const mlb = data.levels.find((level) => level.id === "mlb");
    const buttons = $("homeStandingSwitch").querySelectorAll("button");
    const sync = () => buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === standingView)));
    $("homeStandingSwitch").addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || button.dataset.value === standingView) return;
      standingView = button.dataset.value;
      sync();
      renderStandings(mlb, season);
    });
    sync();
    $("homeStandingSwitch").hidden = false;
    renderStandings(mlb, season);
    $("updatedText").textContent = "데이터 갱신: " + kst(meta.updated) + " (한국 시간)";
  }

  // 개인 순위: 최근 시즌 MLB 부문별 상위 3명. 비율 지표는 규정타석·규정이닝(q)을 채운 선수만 센다.
  // 같은 값은 같은 순위이며, 3위 안에 동률이 걸리면 모두 보여준다.
  const CATEGORIES = {
    batting: [
      { key: "HR", label: "홈런", format: fmt.int },
      { key: "AVG", label: "타율", format: fmt.rate, qualified: true },
      { key: "wRCp", label: "wRC+", format: fmt.int, qualified: true, term: "wrc-plus" },
      { key: "OPS", label: "OPS", format: fmt.rate, qualified: true, term: "ops" },
    ],
    pitching: [
      { key: "SO", label: "탈삼진", format: fmt.int },
      { key: "ERA", label: "평균자책점", format: fmt.dec2, qualified: true, asc: true },
      { key: "FIP", label: "FIP", format: fmt.dec2, qualified: true, asc: true, term: "fip" },
      { key: "SV", label: "세이브", format: fmt.int },
    ],
  };
  // 선수 얼굴 사진: 파일을 저장하지 않고 MLB 공식 이미지 주소로만 표시한다(js/player.js와 같은 주소). 사진이 없으면 기본 실루엣이 온다
  const PHOTO_URL = "https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_96,q_auto:best/v1/people/";
  const photo = (id) => '<img class="home-photo" src="' + PHOTO_URL + encodeURIComponent(id) + '/headshot/67/current" alt="" width="32" height="32" loading="lazy">';
  // 락아웃(2026-12-02~) 동안 MLB가 현역 선수 사진 대신 보내는 홈플레이트 그림은 이 주소(w_96)에서 96×143이다.
  // 실제 사진과 실루엣은 96×144라 크기로 구분한다(js/player.js의 213×318과 같은 방식). 사진이 복구되면 안내도 나오지 않는다.
  const LOCKOUT_IMAGE = { width: 96, height: 143 };
  // 사진은 지연 로딩되고 타자·투수 전환 때 다시 그려지므로, 카드 전체에서 load를 받아 한 장이라도 대체 그림이면 안내를 켠다
  $("homePlayers").addEventListener("load", (event) => {
    const img = event.target;
    if (!img.classList || !img.classList.contains("home-photo")) return;
    if (img.naturalWidth === LOCKOUT_IMAGE.width && img.naturalHeight === LOCKOUT_IMAGE.height) $("homePhotoNote").hidden = false;
  }, true);
  const players = {};
  let group = "batting";

  function top3(rows, category) {
    const pool = rows.filter((p) => typeof p[category.key] === "number" && (!category.qualified || p.q));
    pool.sort((a, b) => (category.asc ? a[category.key] - b[category.key] : b[category.key] - a[category.key]));
    const out = [];
    for (let i = 0, rank = 0; i < pool.length; i++) {
      if (!i || pool[i][category.key] !== pool[i - 1][category.key]) rank = i + 1;
      if (rank > 3) break;
      out.push({ p: pool[i], rank });
    }
    return out;
  }

  function renderLeaders(season) {
    const rows = players[group];
    const groupName = group === "batting" ? "타자" : "투수";
    $("homePlayers").innerHTML = '<p class="muted">' + season + " MLB " + groupName + " · 비율 지표는 " +
      (group === "batting" ? "규정타석" : "규정이닝") + ' 이상</p><div class="home-categories">' +
      CATEGORIES[group].map((category) => {
        const list = top3(rows, category).map(({ p, rank }) =>
          '<li><span class="home-rank">' + rankMark(rank) + "</span>" + photo(p.id) + '<a href="player.html?id=' + p.id + '" title="' + esc(p.name) + '">' + esc(p.name) + "</a>" +
          ' <span class="muted">' + esc(p.nt > 1 ? p.nt + "팀" : p.team) + '</span><span class="home-value">' + category.format(p[category.key]) + "</span></li>").join("");
        const title = category.term ? '<a href="glossary.html#' + category.term + '">' + esc(category.label) + "</a>" : esc(category.label);
        return '<section class="home-category"><h4>' + title + '</h4><ol class="home-top">' + (list || '<li class="muted">기록 없음</li>') + "</ol></section>";
      }).join("") + "</div>";
  }

  async function leaders() {
    const { season } = await currentSeason;
    const [batting, pitching] = await Promise.all([
      loadJson("data/mlb/batting_" + season + ".json"),
      loadJson("data/mlb/pitching_" + season + ".json"),
    ]);
    players.batting = batting.players;
    players.pitching = pitching.players;
    const buttons = $("homePlayerSwitch").querySelectorAll("button");
    const sync = () => buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === group)));
    $("homePlayerSwitch").addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || button.dataset.value === group) return;
      group = button.dataset.value;
      sync();
      renderLeaders(season);
    });
    sync();
    $("homePlayerSwitch").hidden = false;
    $("homeMoreLeaders").href = "leaderboard.html?league=mlb&season=" + season;
    renderLeaders(season);
  }

  // 수집된 가장 최근 경기일. 경기가 없으면(비시즌) 그렇다고 적고 뉴스 제목을 보여준다
  async function games() {
    let html = "";
    try {
      const dates = await loadJson("data/games/index.json");
      const day = dates.length ? await loadJson("data/games/" + dates[0] + ".json") : null;
      if (!day) html += '<p class="status">수집된 경기 날짜가 없습니다.</p>';
      else if (!day.games.length) html += '<p class="muted">' + esc(day.date) + " (미국 현지) · 이 날 MLB 경기가 없습니다.</p>";
      else {
        html += '<p class="muted">' + esc(day.date) + " (미국 현지)</p><ul class=\"home-list\">" + day.games.slice(0, 4).map((g) => {
          const a = g.teams.away, h = g.teams.home;
          const s = (v) => (v === null || v === undefined ? "-" : v);
          return "<li>" + esc(a.name) + " <strong>" + s(a.score) + " : " + s(h.score) + "</strong> " + esc(h.name) + "</li>";
        }).join("") + "</ul>";
        if (day.games.length > 4) html += '<p class="muted">외 ' + (day.games.length - 4) + "경기</p>";
      }
    } catch (_) { html += '<p class="status">경기 자료를 불러오지 못했습니다.</p>'; }
    try {
      const news = await loadJson("data/news.json");
      html += '<p class="muted home-news-title">MLB.com 뉴스</p><ul class="home-list">' + news.items.slice(0, 3).map((item) =>
        '<li><a href="' + window.BB.safeHref(item.url) + '" target="_blank" rel="noopener">' + esc(item.title) + "</a></li>").join("") + "</ul>";
    } catch (_) { html += '<p class="status">뉴스 자료를 불러오지 못했습니다.</p>'; }
    $("homeGames").innerHTML = html;
  }

  // 최근 이적(트레이드·FA 계약 등) 최신 5건. 명단 등록·양도지명은 빼고 시장 소식만 둔다.
  // 연도는 성적 시즌이 아니라 이동이 있는 해를 따른다. 연초라 5건이 안 되면 지난해 것으로 채운다.
  async function moves() {
    let years;
    try { years = (await loadJson("data/move_seasons.json")).seasons.slice(0, 2); } catch (_) { years = [(await currentSeason).season]; }
    const rows = [];
    for (const year of years) {
      if (rows.length >= 5) break;
      rows.push(...(await loadJson("data/moves_" + year + ".json")).events.filter((e) => MOVE_TYPES[e.type]));
    }
    rows.length = Math.min(rows.length, 5);
    if (!rows.length) return fail("homeMoves", "이적 기록이 없습니다.");
    // 구단 약칭은 구단 정보에서 찾는다. 못 받아도 선수 이름은 보여준다
    const abbr = {};
    try { (await loadJson("data/teams.json")).clubs.forEach((c) => { abbr[c.id] = c.abbr; }); } catch (_) { /* 약칭 없이 표시 */ }
    const club = (id) => (abbr[id] ? window.BB.teamLogo(id, 16) + '<span class="home-move-team">' + esc(abbr[id]) + "</span>" : "");
    const person = (p) => (p.page ? '<a href="player.html?id=' + p.id + '">' + esc(p.name) + "</a>" : esc(p.name));
    // 트레이드는 구단마다 받은 선수나 대가(현금 등)를 적는다(2026-12-15 2차 화면 개선). 그 밖에는 간 구단을 붙인다
    const detail = (e) => {
      if (e.type === "trade") {
        return e.teams.map((team) => {
          const gets = e.players.filter((p) => p.to === team);
          const sent = e.teams.length === 2 ? e.players.find((p) => p.from === team) : null;
          const pay = gets.length || !sent ? [] : window.BB.tradePay.of(e.desc, sent.name);
          const what = gets.length ? gets.map(person).join(", ") : pay.map((key) => esc(window.BB.tradePay.label(key))).join(", ");
          return what ? club(team) + " ← " + what : "";
        }).filter(Boolean).join(' <span class="muted">/</span> ') || e.players.map(person).join(", ");
      }
      const to = e.players[0] && e.players[0].to;
      return e.players.map(person).join(", ") + (to && (e.type === "sign" || e.type === "claim") ? " → " + club(to) : "");
    };
    $("homeMoves").innerHTML = '<ul class="home-list home-moves">' + rows.map((e) =>
      '<li><span class="move-badge move-' + e.type + '">' + MOVE_TYPES[e.type] + "</span> " + detail(e) +
      ' <span class="muted">' + esc(e.date.slice(5).replace("-", ".")) + "</span></li>").join("") + "</ul>";
  }

  standings().catch(() => fail("homeStandings", "순위 자료를 불러오지 못했습니다.")).finally(done("homeStandings"));
  leaders().catch(() => fail("homePlayers", "선수 기록을 불러오지 못했습니다.")).finally(done("homePlayers"));
  games().finally(done("homeGames"));
  moves().catch(() => fail("homeMoves", "이동 자료를 불러오지 못했습니다.")).finally(done("homeMoves"));
})();
