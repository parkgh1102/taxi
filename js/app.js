import { REGIONS, CLASSES, CHECKED, getRate, isOff } from './rates.js';
import { nightRate, surcharge, startRide, advance, progress, bill } from './meter.js';
import { Tracker, haversine } from './gps.js';
import { TollBook } from './toll.js';
import { RideMap } from './map.js';
import { search, route, Guide } from './nav.js';
import { Heading } from './snap.js';

const $ = id => document.getElementById(id);
const won = n => Math.round(n).toLocaleString('ko-KR');
const pct = r => `${Math.round(r * 100)}%`;
const clock = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가여도 미터기는 돈다 */ } };
const el = (tag, text, props) => Object.assign(document.createElement(tag), { textContent: text ?? '' }, props);
const num = (id, lo, hi, d = lo) => { const v = parseFloat($(id).value); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

const set = { region: 'seoul', cls: 'mid', edits: {}, ...load('taxi.set', {}) };
let trip = null;      // 운행 상태. 새로고침해도 이어지도록 통째로 저장한다
let rate, tracker, watch = null, wake = null, sim = null, last = null, paid = Infinity;

const freshOpts = () => ({ out: false, extra: 0, tolls: [], call: 0, surge: 1 });
let opts = freshOpts();
const o = () => trip?.opts ?? opts;
const sumTolls = () => o().tolls.reduce((a, b) => a + b.won, 0);
const now = () => sim ? sim.t : Date.now();
const running = () => trip?.state === 'run';

/* ---------- 요금 설정 ---------- */
const key = () => `${set.region}.${set.cls}`;
const region = () => REGIONS.find(r => r.id === set.region) ?? REGIONS[0];
const cls = () => CLASSES.find(c => c.id === set.cls) ?? CLASSES[0];
function applyRate() { rate = trip?.rate ?? getRate(set.region, set.cls, set.edits[key()]); }
const label = () => trip?.label ?? `${region().name} ${cls().name}`;

/* ---------- 화면 ---------- */
function billNow() {
  const ride = trip?.ride ?? startRide(rate, now(), { extra: o().extra });
  return bill(ride, rate, { tolls: sumTolls(), call: o().call, surge: rate.surge ? o().surge : 1 });
}
function render() {
  const t = trip?.state === 'done' ? trip.end : now();
  const ride = trip?.ride, b = trip?.state === 'done' ? trip.bill : billNow();
  const night = nightRate(rate, t);
  const s = surcharge(rate, t, { out: o().out, extra: o().extra, dist: ride?.dist ?? 0 });

  $('pickName').textContent = label();
  $('pickFare').textContent = `기본 ${won(rate.base)}원${rate.baseDist ? ` · ${(rate.baseDist / 1000).toLocaleString()}km` : ''}${rate.check === 'none' && !rate.edited ? ' · 서울 요금 적용' : ''}`;
  const box = $('fare').parentElement, up = trip && b.total > paid;
  paid = b.total;
  $('fare').textContent = won(b.total);
  box.className = `fare d${won(b.total).length}`;
  if (up) { void box.offsetWidth; box.classList.add('up'); }
  $('parts').textContent = [b.tolls && `통행료 ${won(b.tolls)}원`, b.call && `호출료 ${won(b.call)}원`].filter(Boolean).join(' + ') + (b.tolls || b.call ? ' 포함' : '');

  const sign = !trip ? '빈차' : trip.state === 'done' ? '지불' : trip.state === 'pause' ? '일시정지' : s > 0 ? '할증' : '주행';
  $('sign').textContent = trip?.sim ? `시험 ${sign}` : sign;
  $('sign').classList.toggle('free', !trip);
  document.body.classList.toggle('hot', s > 0);
  taxiTheme.apply(set.theme);
  $('themeBtn').textContent = `화면 ${{ day: '낮', night: '밤' }[set.theme] ?? '자동'}`;

  const kmh = running() ? (sim ? sim.kmh : tracker.s.speed * 3.6) : 0;
  $('dist').textContent = ((ride?.dist ?? 0) / 1000).toFixed(2);
  $('time').textContent = clock(trip ? trip.elapsed : 0);
  $('speed').textContent = Math.round(kmh);
  $('sur').textContent = s ? pct(s) : '없음';
  $('sur').classList.toggle('none', !s);

  const p = ride ? progress(ride, rate) : 0;
  const h = $('horse');
  h.classList.toggle('jump', last !== null && p < last);
  last = p;
  $('track').style.setProperty('--p', p.toFixed(3));
  $('track').setAttribute('aria-valuenow', Math.round(p * 100));
  h.classList.toggle('run', running());
  h.style.setProperty('--gait', `${kmh > 60 ? .34 : kmh > 25 ? .46 : kmh > 3 ? .7 : 1.5}s`);
  $('nextUp').textContent = `+${won(rate.step * (1 + s) * (rate.surge ? o().surge : 1))}원`;

  $('out').setAttribute('aria-pressed', o().out);
  $('out').disabled = !rate.out;
  $('outRate').textContent = rate.out ? `${o().out ? '적용 중' : '끔'} · ${pct(rate.out)}` : '해당 없음';
  $('tollSum').textContent = sumTolls() ? `${won(sumTolls())}원` : trip && tollBook ? '자동' : '추가';
  $('moreSum').textContent = [o().extra && pct(o().extra), o().call && `${won(o().call)}원`, rate.surge && o().surge !== 1 && `${o().surge}배`].filter(Boolean).join(' · ') || '설정';

  const live = running() || trip?.state === 'pause';
  document.body.classList.toggle('live', !!trip);
  $('main').textContent = !trip ? '출발' : live ? '도착' : '새 운행';
  $('main').classList.toggle('stop', live);
  $('pause').hidden = !live;
  $('pause').textContent = trip?.state === 'pause' ? '계속' : '일시정지';
  $('simBtn').disabled = live;
}
function notice(msg) { $('notice').textContent = msg ?? ''; $('notice').hidden = !msg; }

/* ---------- 지도·통행료 자동 ---------- */
const map = new RideMap({ el: $('map'), back: $('mapBack'), msg: $('mapMsg') });
let tollData = null, tollBook = null, tollTimer, savedAt = 0;
async function openRoad() {
  render(); // 지도 칸이 먼저 펼쳐져야 크기를 잰다
  map.show(trip.path);
  try { tollData ??= await (await fetch('js/tolls.json')).json(); } catch { return; } // 못 받으면 직접 더하는 방식으로 쓴다
  if (trip && !tollBook) { tollBook = new TollBook(tollData, trip.toll); trip.toll = tollBook.s; }
}
function closeRoad() { tollBook = null; map.hide(); tollSay(); guideOff(); }
function tollSay(text, item) {
  clearTimeout(tollTimer);
  $('tollMsg').hidden = !text;
  $('tollMsg').firstElementChild.textContent = text ?? '';
  $('tollNo').hidden = !item;
  $('tollNo').onclick = () => { dropToll(item); tollSay(); };
  if (text) tollTimer = setTimeout(tollSay, item ? 20000 : 8000);
}
/** 받아들인 위치마다 불린다 */
function place(p) {
  map.move(p, p.age, lead(p));
  const e = tollBook?.move(p, trip.ride.dist);
  if (e?.type === 'enter') tollSay(`${e.name} 요금소 통과. 나갈 때 통행료를 계산합니다.`);
  else if (e) {
    const item = { won: e.won, name: e.name };
    o().tolls.push(item);
    map.toll([p.lat, p.lon], `${won(e.won)}원`);
    tollSay(`${e.name} 통행료 ${won(e.won)}원을 더했습니다.`, item);
  }
}

/* ---------- 목적지·길안내 ---------- */
let goal = null, guide = null, asked = 0, asking = false, spotNow = null, compass = new Heading(); // goal: 출발 전에 고른 목적지
const far = m => m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.max(10, Math.round(m / 10) * 10)}m`;
const span = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간 ${m % 60}분`; };
function guideSay(main, sub, turn) {
  $('guideMain').textContent = main; $('guideSub').textContent = sub;
  $('guideTurn').hidden = turn == null;
  $('guide').classList.toggle('on', turn != null);
  if (turn != null) $('guideTurn').firstElementChild.style.transform = `rotate(${turn}deg)`;
}
function guideOff() { guide = null; asked = 0; map.guide(null); guideSay('목적지', '길안내 받기'); }
/** 위치마다 불린다. 안내하는 길 위의 자리를 돌려준다 */
function lead(p) {
  const to = trip.dest;
  p.dir = compass.push(p);
  spotNow = { lat: p.lat, lon: p.lon, dir: p.dir };
  if (!to) return null;
  const g = guide?.move(p, spotNow.dir);
  if (!guide || (g.lost && !trip.sim)) findWay(p, spotNow.dir);
  if (!g) return null;
  if (g.left < 40) { trip.dest = null; guide = null; map.guide(null); guideSay('목적지 근처입니다', '다른 목적지 고르기'); return null; }
  if (g.lost) guideSay('길을 벗어났습니다', '다시 찾는 중');
  else guideSay(g.next ? `${far(g.next.dist)} ${g.next.text}` : `${far(g.left)} 직진`, [g.next?.road, `남은 거리 ${far(g.left)}, 약 ${span(g.secs)}`].filter(Boolean).join(' · '), g.next?.turn ?? 0);
  return g;
}
async function findWay(p, dir) {
  if (asking || Date.now() - asked < 15000) return;
  asking = true; asked = Date.now();
  const to = trip.dest, ride = trip.ride;
  if (!guide) guideSay('길 찾는 중', to.name);
  try {
    const r = await route(p, to, dir);
    if (trip?.ride !== ride || trip.dest !== to || trip.state === 'done') return;
    guide = new Guide(r); map.guide(r.line, to);
    guideSay(far(r.dist), `${to.name}까지 약 ${span(r.secs)}`);
  } catch { if (trip?.dest === to) guideSay('길을 찾지 못했습니다', '잠시 뒤 다시 찾습니다'); }
  finally { asking = false; }
}
function setGoal(x) {
  if (trip && trip.state !== 'done') {
    trip.dest = x; guideOff();
    if (x) { guideSay('길 찾는 중', x.name); if (spotNow) findWay(spotNow, spotNow.dir); }
    persist();
  } else goal = x;
  $('destBtn').textContent = goal ? '목적지 있음' : '목적지';
}
function openDest() {
  const x = trip && trip.state !== 'done' ? trip.dest : goal;
  $('destNow').hidden = !x; $('destName').textContent = x?.name ?? '';
  $('destMsg').textContent = ''; $('destList').replaceChildren(); $('destIn').value = '';
  $('dDest').showModal();
}
$('guide').onclick = $('destBtn').onclick = openDest;
$('destStop').onclick = () => { setGoal(null); $('dDest').close(); };
$('destForm').onsubmit = async e => {
  e.preventDefault();
  const text = $('destIn').value.trim();
  if (!text) { $('destMsg').textContent = '찾을 곳을 입력하세요.'; return; }
  $('destMsg').textContent = '찾는 중'; $('destList').replaceChildren();
  let list;
  try { list = await search(text, spotNow); } catch { list = null; }
  if ($('destIn').value.trim() !== text) return;
  $('destMsg').textContent = !list ? '검색 서버에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요.' : list.length ? '' : '찾지 못했습니다. 건물이나 역 이름, 도로명 주소로 찾아 보세요.';
  $('destList').replaceChildren(...(list ?? []).map(x => {
    const li = el('li'), b = el('button', '', { type: 'button', onclick: () => { setGoal({ name: x.name, lat: x.lat, lon: x.lon }); $('dDest').close(); } });
    b.append(el('b', x.name), el('small', x.where)); li.append(b); return li;
  }));
};

/* ---------- 운행 ---------- */
function onMove({ d, dt, end }) {
  if (!running()) return;
  advance(trip.ride, rate, { d, dt, end, out: o().out, extra: o().extra });
}
function begin(isSim) {
  applyRate();
  const t = isSim ? sim.t : Date.now();
  trip = { state: 'run', sim: isSim, label: label(), rate, opts, ride: startRide(rate, t, { extra: opts.extra }), elapsed: 0, seen: t, path: [], toll: undefined };
  opts = freshOpts(); spotNow = null; compass = new Heading();
  if (isSim) trip.dest = { name: '인천공항 1터미널', lat: 37.44702, lon: 126.45121 };
  else trip.dest = goal;
  tracker = new Tracker(onMove);
  last = null;
  notice();
  openRoad();
}
function persist() {
  if (!trip || trip.sim) return;
  save('taxi.trip', trip.state === 'done' ? null : { ...trip, path: undefined, gps: tracker.s });
  if (Date.now() - savedAt > 10000) { savedAt = Date.now(); save('taxi.path', trip.path); } // 긴 길은 가끔만 저장한다
}

const GPS_ERR = {
  1: '위치 권한이 꺼져 있습니다. 브라우저 주소창의 사이트 설정에서 위치를 허용한 뒤 다시 눌러 주세요.',
  2: 'GPS 신호를 찾지 못하고 있습니다. 하늘이 보이는 곳에서 잡힙니다.',
  3: 'GPS 응답이 늦습니다. 계속 찾고 있습니다.',
};
function listen() {
  if (!isSecureContext || !navigator.geolocation) {
    notice('이 주소에서는 GPS를 쓸 수 없습니다. https 주소로 열어 주세요.');
    return false;
  }
  $('gps').textContent = 'GPS 찾는 중';
  watch = navigator.geolocation.watchPosition(({ coords: c, timestamp }) => {
    // 일부 기기는 timestamp가 기기 시계와 어긋난다
    const t = Math.abs(Date.now() - timestamp) < 10000 ? timestamp : Date.now();
    const ok = tracker.fix({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, speed: c.speed, t });
    $('gps').textContent = ok || c.accuracy <= 60 ? `GPS 오차 ${Math.round(c.accuracy)}m` : `GPS 약함 ${Math.round(c.accuracy)}m`;
    if (ok) { notice(); if (running()) place({ lat: c.latitude, lon: c.longitude, t, speed: c.speed, heading: c.heading, age: Math.max(0, Date.now() - t) }); }
    render();
  }, e => {
    $('gps').textContent = 'GPS 끊김';
    notice(GPS_ERR[e.code]);
    if (e.code === 1) {
      unlisten();
      if (trip && trip.ride.dist === 0 && trip.elapsed < 60) { opts = trip.opts; const x = trip.dest; trip = null; setGoal(x); closeRoad(); persistNone(); applyRate(); }
      else if (trip) trip.state = 'pause';
      render();
    }
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  return true;
}
const persistNone = () => { save('taxi.trip', null); save('taxi.path', null); savedAt = 0; };
function unlisten() { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; }
async function stayAwake() {
  try { if (running() && !trip.sim && document.visibilityState === 'visible') wake = await navigator.wakeLock?.request('screen'); } catch { /* 배터리 절약 모드 등 */ }
}
document.addEventListener('visibilitychange', stayAwake);

function start() { begin(false); if (!listen()) { opts = trip.opts; trip = null; closeRoad(); applyRate(); } else { goal = null; $('destBtn').textContent = '목적지'; stayAwake(); persist(); } render(); }
function pause() {
  if (running()) {
    trip.state = 'pause'; unlisten(); $('gps').textContent = trip.sim ? '시험 주행' : 'GPS 쉼';
  } else {
    trip.state = 'run'; trip.seen = now();
    if (trip.toll) trip.toll.at = null; // 쉬는 동안 지나온 길은 알 수 없다
    if (!trip.sim) { tracker = new Tracker(onMove); if (!listen()) trip.state = 'pause'; else stayAwake(); }
  }
  persist(); render();
}
function finish() {
  unlisten(); wake?.release?.(); wake = null;
  trip.bill = billNow(); trip.end = now(); trip.state = 'done'; trip.bridged = tracker.s.bridged;
  const e = trip.toll?.entry; // 나온 요금소를 모르는 채 끝났으면 영수증에 알린다
  trip.open = e && trip.ride.dist - e.dist > 3000 ? e.name : null;
  if (sim) { clearInterval(sim.timer); sim = null; }
  else save('taxi.hist', [record(), ...load('taxi.hist', [])].slice(0, 50));
  $('gps').textContent = 'GPS 대기';
  persistNone(); tollSay(); render(); guideOff(); map.whole(); showBill(record());
}
// 도착을 잘못 눌렀을 때 되돌린다. 멈춘 사이의 거리와 시간도 이어서 센다
function resume() {
  save('taxi.hist', load('taxi.hist', []).filter(r => r.start !== trip.ride.start));
  trip.state = 'run'; delete trip.bill;
  $('dBill').close(); map.show(trip.path);
  if (listen()) stayAwake(); else trip.state = 'pause';
  persist(); render();
}
function reset() { trip = null; closeRoad(); opts = freshOpts(); last = null; applyRate(); render(); }

// 시험 주행: 서울역에서 인천공항까지 실제 도로를 15배 빠르게 달린다. 신호 대기와 정체를 섞는다
async function simulate() {
  if (trip?.state === 'done') reset();
  const { ROAD } = await import('./demo.js');
  if (trip) return;
  sim = { t: Date.now(), n: 0, kmh: 0, i: 0, left: 0 };
  begin(true);
  $('gps').textContent = '시험 주행 15배속';
  sim.timer = setInterval(() => {
    if (!running()) return;
    const phase = sim.n++ % 150, goal = sim.i >= ROAD.length - 1 ? 0 : sim.n > 600 ? 95 : phase < 85 ? 58 : phase < 110 ? 12 : phase < 125 ? 0 : 40;
    sim.kmh += Math.max(-9, Math.min(6, goal - sim.kmh));
    sim.t += 1000; trip.elapsed++;
    onMove({ d: sim.kmh / 3.6, dt: 1, end: sim.t });
    const at = along(ROAD, sim.kmh / 3.6);
    if (at) place({ ...at, t: sim.t });
    render();
  }, 1000 / 15);
}

/** 시험 주행 길을 d(m)만큼 나아간 자리 */
function along(road, d) {
  const pt = i => ({ lat: road[i][0], lon: road[i][1] });
  sim.left += d;
  while (sim.i < road.length - 1) {
    const a = pt(sim.i), b = pt(sim.i + 1), len = haversine(a, b);
    if (sim.left < len) return { lat: a.lat + (b.lat - a.lat) * sim.left / len, lon: a.lon + (b.lon - a.lon) * sim.left / len };
    sim.left -= len; sim.i++;
  }
  return null;
}

setInterval(() => {
  if (running() && !sim) {
    const t = Date.now();
    trip.elapsed += (t - trip.seen) / 1000; trip.seen = t;
    if (watch !== null) tracker.tick(t);
    if (tracker.heardAt && t - tracker.heardAt > 8000) $('gps').textContent = 'GPS 신호 없음';
    persist();
  }
  if (!sim) render();
}, 1000);

/* ---------- 영수증·기록 ---------- */
function record() {
  return { label: trip.label, start: trip.ride.start, end: trip.end, dist: trip.ride.dist, elapsed: trip.elapsed, slow: trip.ride.slowSec, bill: trip.bill, base: rate.base, bridged: trip.bridged, sim: trip.sim, tolls: trip.opts.tolls, open: trip.open };
}
const when = ms => new Date(ms).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
let shown;
function billRows(r) {
  const b = r.bill;
  return [['기본요금', b.plain ? r.base : 0], ['거리·시간요금', b.plain - r.base], ['할증', b.extra], ['통행료', b.tolls], ['호출료', b.call]]
    .filter(([k, v]) => v || k === '기본요금');
}
function showBill(r) {
  shown = r;
  $('resume').hidden = r.sim || trip?.state !== 'done' || trip.ride.start !== r.start;
  const dl = el('dl', '', { className: 'bill' });
  for (const [k, v] of billRows(r)) dl.append(el('dt', k), el('dd', `${won(v)}원`));
  dl.append(el('dt', '합계', { className: 'sum' }), el('dd', `${won(r.bill.total)}원`, { className: 'sum' }));
  const info = [`${r.label}${r.sim ? ' (시험 주행)' : ''}, ${when(r.start)} 출발`, `${(r.dist / 1000).toFixed(2)}km, ${clock(r.elapsed)} 운행, 저속·정차 ${clock(r.slow)}`];
  const gates = (r.tolls ?? []).filter(x => x.name);
  if (r.open) info.push(`${r.open} 요금소로 들어간 뒤 나온 요금소를 확인하지 못했습니다. 통행료를 냈다면 통행료 버튼으로 더해 주세요.`);
  if (gates.length) info.push(`자동 통행료: ${gates.map(x => `${x.name} ${won(x.won)}원`).join(', ')}`);
  if (r.bridged > 0) info.push(`GPS가 끊긴 ${(r.bridged / 1000).toFixed(2)}km는 직선거리로 이었습니다.`);
  $('billBody').replaceChildren(dl, ...info.map(t => el('p', t, { className: 'hint' })), el('p', 'GPS로 계산한 참고용 요금이며 실제 미터기와 다를 수 있습니다.', { className: 'hint' }));
  $('dHist').close(); $('dBill').showModal();
}
async function share() {
  const text = [`택시 요금 ${won(shown.bill.total)}원`, `${shown.label}, ${when(shown.start)}`, `${(shown.dist / 1000).toFixed(2)}km, ${clock(shown.elapsed)}`, ...billRows(shown).map(([k, v]) => `${k} ${won(v)}원`)].join('\n');
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); $('share').textContent = '복사했습니다'; setTimeout(() => $('share').textContent = '공유', 1800); }
  } catch { /* 사용자가 공유를 닫음 */ }
}
function showHist() {
  const list = load('taxi.hist', []);
  $('hist').replaceChildren(...(list.length ? list.map(r => {
    const li = el('li');
    li.append(el('b', r.label), el('small', `${when(r.start)}, ${(r.dist / 1000).toFixed(1)}km`), el('b', `${won(r.bill.total)}원`));
    li.tabIndex = 0; li.role = 'button'; li.style.cursor = 'pointer';
    li.onclick = () => showBill(r);
    li.onkeydown = e => { if (e.key === 'Enter') showBill(r); };
    return li;
  }) : [el('li', '아직 운행 기록이 없습니다. 도착을 누르면 여기에 쌓입니다.')]));
  $('histClear').hidden = !list.length;
  $('dHist').showModal();
}

/* ---------- 지역·차종 ---------- */
const hourText = n => n.map(([a, b, r]) => `${a}~${b}시 ${pct(r)}`).join(', ');
function renderPick() {
  const chip = (x, on, f) => { const b = el('button', x.name); b.setAttribute('aria-pressed', on); b.onclick = f; return b; };
  const choose = (k, v) => () => { set[k] = v; if (isOff(region(), set.cls)) set.cls = 'mid'; save('taxi.set', set); if (!trip) opts.out = false; applyRate(); renderPick(); render(); };
  $('classes').replaceChildren(...CLASSES.map(c => chip(c, c.id === set.cls, choose('cls', c.id))));
  [...$('classes').children].forEach((b, i) => { b.disabled = isOff(region(), CLASSES[i].id); });
  $('regions').replaceChildren(...REGIONS.map(r => chip(r, r.id === set.region, choose('region', r.id))));

  const r = region(), q = rate, app = !!q.surge, dist = q.mode === 'dist';
  const rows = [
    ['기본요금', `${won(q.base)}원${q.baseDist ? ` (${q.baseDist.toLocaleString()}m까지)` : ''}`],
    ['거리요금', `${q.perM}m당 ${q.step}원`],
    ['시간요금', dist ? '없음' : `${q.perS}초당 ${q.step}원${app ? '' : ` (시속 ${q.slow}km 미만)`}`],
    app ? ['탄력배수', `${q.surge[0]}~${q.surge[1]}배`] : ['심야할증', hourText(q.night) || '없음'],
    !app && ['시계외할증', q.out ? pct(q.out) : '없음'],
    !app && ['시행일', r.since],
    ['대상', [cls().desc, !app && r.area].filter(Boolean).join(', ')],
    !app && (q.check === 'ok' && q.note || r.note) && ['참고', q.check === 'ok' && q.note || r.note],
    r.big?.off && ['운행 안 함', '모범, 대형 승용'],
  ].filter(Boolean);
  const table = el('table');
  for (const [k, v] of rows) { const tr = el('tr'); tr.append(el('th', k, { scope: 'row' }), el('td', v)); table.append(tr); }
  const src = el('p', `${CHECKED} 확인. `, { className: 'hint' });
  src.append(el('a', '요금 출처', { href: app ? REGIONS[0].src : q.src ?? r.src, target: '_blank', rel: 'noopener' }));
  const warn = q.edited ? '직접 고친 요금을 쓰고 있습니다.'
    : q.check === 'none' ? (app ? '서울 신고요금입니다. 이 지역은 다를 수 있습니다.' : `${r.name} ${cls().name} 요금은 확인하지 못해 서울 요금을 넣었습니다. 실제 값을 알면 아래에서 고쳐 주세요.`)
    : q.check === 'part' ? [q.proxy && `${r.name} 모범 요금은 확인하지 못해 대형 요금을 넣었습니다.`, q.note].filter(Boolean).join(' ') : '';
  $('rateInfo').replaceChildren(...(warn ? [el('p', warn, { className: 'warn' })] : []), table, src);
  [q.base, q.baseDist, q.perM, q.perS, q.step, Math.round(q.out * 100)].forEach((v, i) => $('e' + i).value = v);
}
$('pick').onclick = () => {
  if (trip && trip.state !== 'done') return notice('운행 중에는 지역과 차종을 바꿀 수 없습니다.');
  if (trip) reset();
  renderPick(); $('dPick').showModal();
};
$('editSave').onclick = () => {
  set.edits[key()] = { fare: [num('e0', 0, 1e6), num('e1', 0, 1e5), num('e2', 1, 1e5, rate.perM), num('e3', 1, 3600, rate.perS), num('e4', 1, 1e5, rate.step)], out: num('e5', 0, 100) / 100 };
  save('taxi.set', set); applyRate(); renderPick(); render();
};
$('editReset').onclick = () => { delete set.edits[key()]; save('taxi.set', set); applyRate(); renderPick(); render(); };

/* ---------- 추가 요금 ---------- */
const locked = () => trip?.state === 'done';
$('out').onclick = () => { if (locked()) return; o().out = !o().out; persist(); render(); };
const tollView = () => {
  $('tollBig').textContent = won(sumTolls());
  $('tollList').replaceChildren(...o().tolls.map(x => {
    const li = el('li');
    li.append(el('span', x.name ?? '직접 입력'), el('b', `${won(x.won)}원`), el('button', '지우기', { onclick: () => dropToll(x) }));
    return li;
  }));
  if (trip?.state === 'done') { // 도착한 뒤 통행료를 고치면 영수증과 기록도 고친다
    trip.bill = billNow();
    if (!trip.sim) save('taxi.hist', load('taxi.hist', []).map(r => r.start === trip.ride.start ? record() : r));
  }
  persist(); render();
};
const addToll = v => { if (v > 0) { o().tolls.push({ won: v }); if (trip) trip.open = null; } tollView(); };
function dropToll(x) { o().tolls = o().tolls.filter(y => y !== x); tollView(); }
$('tollKeys').append(...[100, 500, 1000, 5000].map(v => el('button', `+${won(v)}`, { onclick: () => addToll(v) })));
$('toll').onclick = () => { $('tollIn').value = ''; tollView(); $('dToll').showModal(); };
$('tollAdd').onclick = () => { addToll(Math.round(num('tollIn', 0, 200000))); $('tollIn').value = ''; };
$('more').onclick = () => {
  if (locked()) return;
  $('extra').value = Math.round(o().extra * 100); $('call').value = o().call; $('surge').value = o().surge;
  $('surgeRow').hidden = !rate.surge; $('dMore').showModal();
};
$('dMore').oninput = () => {
  o().extra = num('extra', 0, 150) / 100; o().call = Math.round(num('call', 0, 100000));
  if (rate.surge) o().surge = num('surge', ...rate.surge, 1);
  persist(); render();
};

/* ---------- 예상 요금 ---------- */
function estimate() {
  const q = getRate(set.region, set.cls, set.edits[key()]);
  const km = num('estKm', 0, 600), slow = num('estSlow', 0, 600) * 60;
  const [h, m] = ($('estAt').value || '12:00').split(':').map(Number);
  const t0 = Date.UTC(2026, 0, 1, h - 9, m), kmh = km > 30 ? 70 : 40, move = km / kmh * 3600;
  const ride = startRide(q, t0, { extra: o().extra });
  // 정차 시간을 주행 사이에 고르게 섞는다
  const n = Math.max(1, Math.ceil((move + slow) / 60));
  let t = t0;
  for (let i = 0; i < n; i++) {
    t += move / n * 1000; advance(ride, q, { d: km * 1000 / n, dt: move / n, end: t, extra: o().extra, out: o().out });
    t += slow / n * 1000; if (slow) advance(ride, q, { d: 0, dt: slow / n, end: t, extra: o().extra, out: o().out });
  }
  const b = bill(ride, q, { tolls: sumTolls(), call: o().call, surge: q.surge ? o().surge : 1 });
  $('estOut').textContent = won(b.total);
  $('estHint').textContent = `${region().name} ${cls().name}, 약 ${Math.round((move + slow) / 60)}분 기준${b.extra > 0 ? `, 할증 ${won(b.extra)}원 포함` : ''}${o().out ? ', 전 구간 시계외' : ''}${b.tolls ? `, 통행료 ${won(b.tolls)}원 포함` : ''}`;
}
$('dEst').oninput = estimate;
$('estBtn').onclick = () => {
  $('estAt').value = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });
  estimate(); $('dEst').showModal();
};

$('main').onclick = () => !trip ? start() : trip.state === 'done' ? reset() : finish();
$('pause').onclick = pause;
$('simBtn').onclick = simulate;
$('histBtn').onclick = showHist;
$('themeBtn').onclick = () => { set.theme = { auto: 'day', day: 'night' }[set.theme ?? 'auto'] ?? 'auto'; save('taxi.set', set); render(); };
$('histClear').onclick = () => { if (confirm('운행 기록을 모두 지울까요?')) { save('taxi.hist', []); $('dHist').close(); } };
$('share').onclick = share;
$('resume').onclick = resume;
$('newRide').onclick = () => { $('dBill').close(); if (locked()) reset(); };
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

/* ---------- 시작 ---------- */
const old = load('taxi.trip', null);
if (old && Date.now() - old.seen < 6 * 3600e3) {
  const { gps, ...rest } = old;
  trip = { ...rest, path: load('taxi.path', null) ?? [] };
  trip.opts.tolls = trip.opts.tolls.map(x => typeof x === 'number' ? { won: x } : x); // 예전 형식
  tracker = new Tracker(onMove, gps);
  if (running()) { if (listen()) stayAwake(); else trip.state = 'pause'; }
  applyRate(); openRoad();
} else if (old) persistNone();
applyRate();
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
