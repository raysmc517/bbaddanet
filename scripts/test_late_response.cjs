// 시즌을 빠르게 바꿀 때 먼저 보낸 요청이 늦게 끝나도 새 선택의 화면을 덮어쓰지 않는지 확인한다.
// 최소한의 가짜 DOM에 각 페이지 스크립트를 실제로 실행하고, 시즌 파일의 응답 순서를 바꾼다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = (name) => fs.readFileSync(path.join(__dirname, '../js', name), 'utf8');
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function element() {
  const handlers = {};
  return {
    innerHTML:'', textContent:'', className:'', value:'', hidden:false, dataset:{}, handlers,
    addEventListener:(type, fn) => { handlers[type] = fn; },
    querySelector:() => element(), querySelectorAll:() => [], append() {}, setAttribute() {}, focus() {},
    classList:{toggle() {}, add() {}, remove() {}},
  };
}

// slow(url)이 참인 요청은 release()를 부를 때까지 기다린다.
async function page(script, search, files) {
  const elements = {}, waiting = {};
  const document = {
    getElementById:(id) => elements[id] || (elements[id] = element()), createElement:element,
    querySelector:() => null, querySelectorAll:() => [], addEventListener() {}, body:{},
  };
  const fetch = (url) => {
    const reply = () => ({ok:url in files, status:404, json:async () => files[url]});
    if (!/202[45]/.test(url)) return Promise.resolve(reply());
    return new Promise((resolve) => { waiting[url] = () => resolve(reply()); });
  };
  const context = {document, fetch, URLSearchParams, URL, console, setTimeout, location:{search, pathname:'/', protocol:'http:'},
    history:{replaceState() {}}, MutationObserver:class { observe() {} }, requestAnimationFrame() {},
    matchMedia:() => ({matches:false, addEventListener() {}})};
  context.window = context;
  vm.runInNewContext(read('common.js'), context);
  vm.runInNewContext(read(script), context);
  await tick();
  const choose = async (id, season) => { elements[id].value = String(season); elements[id].handlers.change(); await tick(); };
  const release = async (season) => {
    const url = Object.keys(waiting).find((key) => key.includes(season));
    assert.ok(url, season + ' 요청이 있어야 한다');
    waiting[url]();
    await tick();
  };
  return {elements, choose, release};
}

const updated = '2026-12-15T00:00:00Z';
const meta = {updated, leagues:[{id:'mlb', name:'MLB', seasons:[2026, 2025, 2024]}]};
const club = {id:147, name:'Yankees', abbr:'NYY', division:'AL East', affiliates:[]};
const base = {'data/meta.json':meta, 'data/teams.json':{clubs:[club]}, 'data/ped.json':{players:{}}};
const perSeason = (name, make) => Object.fromEntries([2026, 2025, 2024].map((s) => [name(s), make(s)]));
const PAGES = [
  {script:'standings.js', search:'', select:'seasonSelect', output:'content',
    files:perSeason((s) => `data/standings_${s}.json`, (s) => ({season:s, updated, levels:[{id:'mlb', name:'MLB', leagues:[
      {id:103, name:'AL', abbr:'AL', divisions:[{name:'East', short:'AL East', teams:[{id:1, name:'Team' + s, W:1, L:1}]}]}]}]}))},
  {script:'roster.js', search:'?id=147&view=season', select:'seasonSelect', output:'content',
    files:perSeason((s) => `data/rosters/${s}/147.json`, (s) => ({updated, date:'2026-12-14', phase:'offseason',
      players:[{id:1, name:'Team' + s, pos:'C', posType:'Catcher', bat:{PA:1}}]}))},
  {script:'moves.js', search:'', select:'seasonSelect', output:'feed',
    files:perSeason((s) => `data/moves_${s}.json`, (s) => ({updated, events:[
      {type:'fa', date:s + '-11-01', teams:[147], players:[{id:1, name:'Team' + s, from:147}]}]}))},
  {script:'leaderboard.js', search:'?min=0', select:null, output:null,
    files:perSeason((s) => `data/mlb/batting_${s}.json`, (s) => ({players:[{id:1, name:'Team' + s, team:'NYY', pos:'C', G:1, PA:500, OPS:.8, q:true}]}))},
];

for (const item of PAGES) {
  // 리더보드는 화면 요소 id를 코드에서 읽어 시즌 선택 상자와 표 본문을 찾는다.
  const ids = item.select ? item : (() => {
    const source = read(item.script);
    return {select:/season: \$\("(\w+)"\)/.exec(source)[1], output:/body: \$\("(\w+)"\)/.exec(source)[1]};
  })();

  test(item.script + ': 늦게 온 이전 시즌 응답을 무시한다', async () => {
    const p = await page(item.script, item.search, {...base, ...item.files});
    assert.match(p.elements[ids.output].innerHTML, /Team2026/);
    await p.choose(ids.select, 2025);
    await p.choose(ids.select, 2024);
    await p.release(2024);
    assert.match(p.elements[ids.output].innerHTML, /Team2024/);
    await p.release(2025);
    assert.match(p.elements[ids.output].innerHTML, /Team2024/);
    assert.doesNotMatch(p.elements[ids.output].innerHTML, /Team2025/);
  });

  test(item.script + ': 늦게 온 이전 시즌 오류도 무시한다', async () => {
    const files = {...base, ...item.files};
    delete files[Object.keys(item.files).find((key) => key.includes('2025'))];
    const p = await page(item.script, item.search, files);
    await p.choose(ids.select, 2025);
    await p.choose(ids.select, 2024);
    await p.release(2024);
    await p.release(2025);
    assert.match(p.elements[ids.output].innerHTML, /Team2024/);
  });
}
