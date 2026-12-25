import test from 'node:test';
import assert from 'node:assert/strict';
import { getRate, isOff, REGIONS, CLASSES } from '../js/rates.js';
import { nightRate, surcharge, startRide, advance, bill } from '../js/meter.js';
import { Tracker } from '../js/gps.js';

const kst = s => Date.parse(`2026-12-25T${s}:00+09:00`);
function drive(region, cls, at, { km = 0, kmh = 40, stopSec = 0, opt = {} }) {
  const rate = getRate(region, cls), t = kst(at), ride = startRide(rate, t, opt);
  const dt = km / kmh * 3600;
  for (let i = 1; i <= dt; i++) advance(ride, rate, { d: kmh / 3.6, dt: 1, end: t + i * 1000, ...opt });
  if (stopSec) advance(ride, rate, { d: 0, dt: stopSec, end: t + (dt + stopSec) * 1000, ...opt });
  return bill(ride, rate, opt);
}

test('서울 중형 기본요금: 주간 4,800 / 5,800 / 6,700 (서울시 공시값)', () => {
  assert.equal(drive('seoul', 'mid', '12:00', {}).total, 4800);
  assert.equal(drive('seoul', 'mid', '22:30', {}).total, 5800);
  assert.equal(drive('seoul', 'mid', '23:30', {}).total, 6700);
  assert.equal(drive('seoul', 'deluxe', '23:30', {}).total, 8400);
});
test('서울 중형 주간 10km = 4,800 + 64×100', () =>
  assert.equal(drive('seoul', 'mid', '12:00', { km: 10 }).total, 11200));
test('정차 시간요금: 기본거리 이후 5분 = 10회', () => {
  const a = drive('seoul', 'mid', '12:00', { km: 10 }).total;
  assert.equal(drive('seoul', 'mid', '12:00', { km: 10, stopSec: 300 }).total, a + 1000);
});
test('모범은 저속일 때 시간만 계산', () => {
  const rate = getRate('seoul', 'deluxe'), r = startRide(rate, kst('12:00'));
  advance(r, rate, { d: 100, dt: 36, end: kst('12:01') });
  assert.ok(Math.abs(r.units - 1) < 1e-9);
});
test('심야 경계', () => {
  const s = getRate('seoul', 'mid'), b = getRate('busan', 'mid'), j = getRate('jeonbuk', 'mid');
  assert.deepEqual(['21:59', '22:00', '23:00', '01:59', '02:00', '03:59', '04:00'].map(t => nightRate(s, kst(t))), [0, .2, .4, .4, .2, .2, 0]);
  assert.deepEqual(['22:59', '23:00', '00:00', '02:00', '04:00'].map(t => nightRate(b, kst(t))), [0, .2, .3, .2, 0]);
  assert.deepEqual(['23:59', '00:00', '04:00'].map(t => nightRate(j, kst(t))), [0, .2, 0]);
});
test('심야와 시계외 중복', () => {
  const s = (r, t) => +surcharge(getRate(r, 'mid'), kst(t), { out: true }).toFixed(2);
  assert.equal(s('seoul', '23:30'), .6);
  assert.equal(s('incheon', '23:30'), .7);
  assert.equal(s('busan', '00:30'), .5);
  assert.equal(s('daejeon', '00:30'), .5);
  assert.equal(s('seoul', '12:00'), .2);
});
test('할증은 켜진 뒤 구간에만 붙는다', () => {
  const rate = getRate('seoul', 'mid'), t = kst('21:50'), r = startRide(rate, t);
  advance(r, rate, { d: 5000, dt: 540, end: kst('21:59') });
  assert.equal(r.sur, 0);
  advance(r, rate, { d: 1310, dt: 118, end: kst('22:02') });
  assert.ok(r.sur > 0 && r.sur <= 220);
});
test('통행료와 호출료에는 할증이 붙지 않는다', () => {
  assert.equal(drive('seoul', 'mid', '23:30', { opt: { tolls: 3200, call: 1000 } }).total, 6700 + 4200);
});
test('모든 지역·차종이 유효한 값을 낸다', () => {
  for (const r of REGIONS) for (const c of CLASSES) {
    const b = drive(r.id, c.id, '23:50', { km: 8, stopSec: 60, opt: { out: true } });
    assert.ok(b.total > 4000 && b.total < 90000, `${r.id} ${c.id} ${b.total}`);
  }
});

const lat = m => 37.5 + m / 111195;
test('GPS: 정속 주행 거리 오차 1% 이내 (속도값 있음/없음)', () => {
  for (const has of [true, false]) {
    let d = 0, sec = 0; const g = new Tracker(m => { d += m.d; sec += m.dt; });
    for (let i = 0; i <= 600; i++) { g.fix({ lat: lat(i * 12), lon: 127, acc: 10, speed: has ? 12 : null, t: i * 1000 }); g.tick(i * 1000); }
    assert.ok(Math.abs(d - 7200) < 72, `${has} ${d}`); assert.equal(Math.round(sec), 600);
  }
});
test('GPS: 정차 중 흔들림은 거리로 세지 않고 시간은 흐른다', () => {
  for (const has of [true, false]) {
    let d = 0, sec = 0; const g = new Tracker(m => { d += m.d; sec += m.dt; });
    for (let i = 0; i <= 300; i++) { g.fix({ lat: lat(Math.sin(i) * 3), lon: 127, acc: 15, speed: has ? 0 : null, t: i * 1000 }); g.tick(i * 1000); }
    assert.equal(d, 0); assert.ok(sec >= 296, String(sec));
  }
});
test('GPS: 튀는 위치는 버리고 터널은 잇는다', () => {
  let d = 0; const g = new Tracker(m => { d += m.d; });
  const f = (m, s, acc = 10) => g.fix({ lat: lat(m), lon: 127, acc, speed: 20, t: s * 1000 });
  f(0, 0); f(20, 1);
  assert.equal(f(9000, 2), false);
  assert.equal(f(40, 2, 500), false);
  f(1220, 61);
  assert.ok(Math.abs(d - 1220) < 5, String(d));
  assert.ok(g.s.bridged > 1100);
});
test('GPS: 새로고침해도 저장한 상태에서 이어 센다', () => {
  let d = 0, sec = 0; const add = m => { d += m.d; sec += m.dt; };
  const f = (g, s) => g.fix({ lat: lat(s * 15), lon: 127, acc: 8, speed: 15, t: s * 1000 });
  const a = new Tracker(add); for (let s = 0; s <= 10; s++) f(a, s);
  const b = new Tracker(add, JSON.parse(JSON.stringify(a.s))); for (let s = 20; s <= 30; s++) f(b, s);
  assert.ok(Math.abs(d - 450) < 3, String(d)); assert.equal(sec, 30);
});
test('모범·대형 요금: 연합회 공시표(2026-12-19)와 일치', () => {
  const table = {
    seoul: [7000, 3000, 151, 36], busan: [7500, 3000, 140, 33], daegu: [6000, 3000, 113, 26], incheon: [7000, 3000, 151, 36],
    gwangju: [5400, 1700, 149, 36], daejeon: [6000, 3000, 111, 27], gg1: [7000, 3000, 144, 35], gangwon: [5700, 3000, 84, 20],
    chungbuk: [5500, 3000, 120, 35], chungnam: [5500, 3000, 152, 36], jeonbuk: [5300, 3000, 146, 35], jeonnam: [6200, 3000, 103, 23],
    gyeongbuk: [6000, 3000, 113, 26], gyeongnam: [5900, 3000, 136, 33],
  };
  for (const [id, want] of Object.entries(table)) for (const c of ['deluxe', 'large']) {
    const x = getRate(id, c);
    assert.deepEqual([x.base, x.baseDist, x.perM, x.perS, x.step], [...want, 200], id);
    assert.equal(x.check, 'ok', id);
  }
  assert.ok(REGIONS.every(r => isOff(r, 'large') || getRate(r.id, 'large').check !== 'none'));
});
test('울산: 모범·대형 승용은 운행 안 함, 대형승합은 거리만 계산', () => {
  assert.ok(isOff(REGIONS.find(r => r.id === 'ulsan'), 'deluxe'));
  assert.equal(drive('ulsan', 'van', '23:30', { km: 20.05, stopSec: 600 }).total, 50000);
});
test('제주 대형은 저속에서 시간과 거리를 함께 센다', () => {
  const rate = getRate('jeju', 'large'), r = startRide(rate, kst('12:00'));
  advance(r, rate, { d: 60, dt: 29, end: kst('12:01') });
  assert.ok(Math.abs(r.units - 1.5) < 1e-9);
});

test('세종 대형: 기본요금만 다르고 나머지는 중형과 똑같이 오른다', () => {
  const total = (c, start) => {
    const q = getRate('sejong', c), t = Date.parse(start), r = startRide(q, t);
    for (let i = 1; i <= 900; i++) advance(r, q, { d: i % 3 ? 12 : 1, dt: 1, end: t + i * 1000 });
    return bill(r, q).total;
  };
  assert.equal(total('large', '2026-12-25T12:00+09:00') - total('mid', '2026-12-25T12:00+09:00'), 500);
  assert.equal(total('large', '2026-12-25T23:00+09:00') - total('mid', '2026-12-25T23:00+09:00'), 650);
  assert.equal(getRate('sejong', 'large').check, 'part');
});
