const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const context = {window:{BB:{}}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/saber.js'), 'utf8'), context);
const saber = context.window.BB.saber;
const player = () => ({id:110007, batting:[
  {league:'mlb', season:1930, teamId:1}, {league:'mlb', season:1931, teamId:1}, {league:'mlb', season:1931, teamId:2},
  {league:'milb', season:1931, teamId:9}, {league:'mlb', season:2024, teamId:1, wOBA:.4, WAR:3}], pitching:[]});
const entry = {b:{1930:[.35,120,2.5], 1931:[.3,90,1], '1931-1':[.31,95,null], '1931-2':[.28,80,null], 2024:[.1,1,1]}};

test('season, team and total values go to the right rows', () => {
  const p = player(), totals = saber.apply(p, entry);
  assert.equal(p.batting[0].wRCp, 120);
  assert.equal(p.batting[1].wRCp, 95);
  assert.equal(p.batting[2].wOBA, .28);
  assert.equal(p.batting[3].wOBA, undefined);   // 마이너 기록에는 붙이지 않는다
  assert.equal(p.batting[4].wOBA, .4);          // 최근 시즌 값은 그대로
  assert.equal(saber.seasonTotal(totals, 'batting', p.batting.slice(1,3)).wRCp, 90);
  assert.equal(saber.seasonTotal(totals, 'batting', p.batting.slice(0,3)), null); // 통산은 만들지 않는다
});

test('career WAR counts a multi-team season once and stays unknown when a season is missing', () => {
  const p = player(), totals = saber.apply(p, entry), mlb = p.batting.filter((r) => r.league === 'mlb');
  assert.equal(saber.sumWar(totals, 'batting', mlb), 6.5);
  const q = player(), partial = saber.apply(q, {b:{1931:[.3,90,1]}});
  assert.equal(saber.sumWar(partial, 'batting', q.batting.filter((r) => r.league === 'mlb')), null);
});

test('missing entry and bucket name', () => {
  const p = player();
  assert.equal(saber.sumWar(saber.apply(p, undefined), 'batting', [p.batting[4]]), 3);
  assert.equal(saber.url(110007), 'data/saber/07.json');
  assert.equal(saber.needed({batting:[{league:'mlb', season:2024}], pitching:[]}), false);
});
