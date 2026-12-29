// 과거 시즌(1876~2023) MLB 세이버 지표를 선수 기록 행에 붙인다. data/saber/{선수 ID 끝 두 자리}.json (scripts/past_saber.py)
// 한 시즌 여러 팀이면 팀별 값("1930-147")은 각 행에, 시즌 값("1930")은 합계 행에 쓴다.
(function () {
  "use strict";

  const KEYS = { batting: ["wOBA", "wRCp", "WAR"], pitching: ["FIP", "ERAm", "FIPm", "LOBp", "WAR"] };
  const SHORT = { batting: "b", pitching: "p" };
  const UNTIL = 2023; // 2024년부터는 선수 파일에 이미 들어 있다
  const isPast = (row) => row.league === "mlb" && row.season <= UNTIL;
  const named = (group, values) => Object.fromEntries(KEYS[group].map((key, index) => [key, values[index] ?? null]));

  const needed = (player) => player.batting.concat(player.pitching).some(isPast);
  const url = (id) => "data/saber/" + String(id).slice(-2).padStart(2, "0") + ".json";

  // 행을 바꾸고, 여러 팀 시즌의 합계 값을 돌려준다: {batting: {시즌: 값}, pitching: {...}}
  function apply(player, entry) {
    const totals = { batting: {}, pitching: {} };
    Object.keys(KEYS).forEach((group) => {
      const values = (entry && entry[SHORT[group]]) || {};
      const count = {};
      player[group].filter(isPast).forEach((row) => { count[row.season] = (count[row.season] || 0) + 1; });
      player[group].filter(isPast).forEach((row) => {
        const several = count[row.season] > 1;
        const mine = values[several ? row.season + "-" + row.teamId : row.season];
        if (mine) Object.assign(row, named(group, mine));
        if (several && values[row.season]) totals[group][row.season] = named(group, values[row.season]);
      });
    });
    return totals;
  }

  // 합친 행들이 한 시즌의 MLB 여러 팀 기록이면 그 시즌 값. 아니면 null (통산 wOBA·wRC+·FIP 등은 만들지 않는다)
  function seasonTotal(totals, group, rows) {
    const season = rows.length > 1 ? rows[0].season : null;
    return season && rows.every((row) => row.season === season && row.league === "mlb") ? totals[group][season] || null : null;
  }

  // WAR 합계. 여러 팀 시즌은 팀별 값이 없으므로 시즌 값을 한 번만 더한다. 한 시즌이라도 모르면 null
  function sumWar(totals, group, rows) {
    let sum = 0;
    for (const season of new Set(rows.map((row) => row.season))) {
      const mine = rows.filter((row) => row.season === season);
      const known = mine.every((row) => Number.isFinite(row.WAR));
      const total = totals[group][season];
      const value = known ? mine.reduce((s, row) => s + row.WAR, 0) : total && mine.every((row) => row.league === "mlb") ? total.WAR : null;
      if (!Number.isFinite(value)) return null;
      sum += value;
    }
    return sum;
  }

  window.BB.saber = { needed, url, apply, seasonTotal, sumWar };
})();
