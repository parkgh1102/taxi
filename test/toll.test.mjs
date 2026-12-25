import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TollBook } from '../js/toll.js';
import { ROAD } from '../js/demo.js';

const data = JSON.parse(readFileSync(new URL('../js/tolls.json', import.meta.url)));
const gate = name => data.gates.find(g => g.name === name);
const at = name => { const g = gate(name); return { lat: g.at[0], lon: g.at[1] }; };
const NOON = Date.parse('2026-12-25T12:00:00+09:00'); // 금요일

/** 요금소를 남북으로 곧게 지난다 */
function cross(book, name, t, km, side = 0) {
  const g = at(name), out = [];
  for (let i = -6; i <= 6; i++) out.push(book.move({ lat: g.lat + i * .00025, lon: g.lon + side, t: t + i * 1000 }, km * 1000));
  return out.filter(Boolean);
}

test('자료: 요금표 크기와 좌표가 온전하다', () => {
  const closed = data.gates.filter(g => g.id !== undefined);
  assert.equal(data.rows.length, closed.length);
  for (const r of data.rows) assert.equal(r.length, closed.length * 2);
  for (const g of data.gates) {
    assert.ok(g.won > 0 || g.id >= 0, g.name);
    for (let i = 0; i < g.at.length; i += 2) assert.ok(g.at[i] > 33 && g.at[i] < 38.7 && g.at[i + 1] > 124 && g.at[i + 1] < 130, g.name);
  }
});

test('구간식: 서울에서 대전은 도로공사 요금표 값과 같고, 반대 방향도 계산된다', () => {
  const b = new TollBook(data);
  assert.deepEqual(cross(b, '서울', NOON, 5), [{ type: 'enter', name: '서울' }]);
  assert.deepEqual(cross(b, '대전', NOON + 6e6, 145), [{ type: 'paid', name: '서울~대전', won: 8200 }]);
  assert.equal(b.fare(gate('대전'), gate('서울')), 8200);
});

test('정액: 한 번만 세고, 옆길로 지나가면 세지 않는다', () => {
  const b = new TollBook(data);
  assert.deepEqual(cross(b, '인천공항', NOON, 10), [{ type: 'paid', name: '인천공항', won: 3200 }]);
  assert.deepEqual(cross(b, '인천공항', NOON + 20000, 10), []);
  assert.deepEqual(cross(new TollBook(data), '서종', NOON, 10, .0006), []);
});

test('고속도로를 나갔다가 다시 들어오면 앞의 요금소와 짝짓지 않는다', () => {
  const b = new TollBook(data);
  cross(b, '서울', NOON, 5);
  assert.deepEqual(cross(b, '대전', NOON + 6e6, 20), [{ type: 'enter', name: '대전' }]);
});

test('신호가 멀리 건너뛰면 그 사이 요금소를 지어내지 않는다', () => {
  const b = new TollBook(data), g = at('인천공항');
  b.move({ lat: g.lat - .05, lon: g.lon, t: NOON }, 0);
  assert.equal(b.move({ lat: g.lat + .05, lon: g.lon, t: NOON + 6e5 }, 11000), null);
});

test('새로고침해도 들어온 요금소를 기억한다', () => {
  const b = new TollBook(data);
  cross(b, '서울', NOON, 5);
  const again = new TollBook(data, JSON.parse(JSON.stringify(b.s)));
  assert.equal(cross(again, '대전', NOON + 6e6, 145)[0].won, 8200);
});

test('부산 산성터널은 평일 출퇴근 시간에 무료', () => {
  assert.deepEqual(cross(new TollBook(data), '산성', Date.parse('2026-12-24T08:00:00+09:00'), 3), []);
  assert.equal(cross(new TollBook(data), '산성', Date.parse('2026-12-26T08:00:00+09:00'), 3)[0].won, 1500);
});

test('시험 주행 길에서는 인천공항 요금소만 한 번 지난다', () => {
  const b = new TollBook(data), got = [];
  ROAD.forEach(([lat, lon], i) => { const e = b.move({ lat, lon, t: NOON + i * 5000 }, i * 90); if (e) got.push(e); });
  assert.deepEqual(got, [{ type: 'paid', name: '인천공항', won: 3200 }]);
});

test('본선에 붙은 진출입로는 느리고 가까울 때만 센다', () => {
  const data = { gates: [{ name: '가', id: 0, at: [], slim: [37, 127] }], rows: ['00'] };
  const pass = (side, mps) => { // 남북으로 달리며 요금소에서 side(m)만큼 떨어져 지난다
    const b = new TollBook(data); let hit = null;
    for (let i = -40; i <= 40; i++) hit = b.move({ lat: 37 + i * mps / 111195, lon: 127 + side / 88800, t: 1e12 + i * 1000 }, (i + 40) * mps) ?? hit;
    return hit?.name;
  };
  assert.equal(pass(3, 11), '가');
  assert.equal(pass(27, 11), undefined);
  assert.equal(pass(3, 28), undefined);
});
test('달린 거리에 비해 요금이 너무 크면 더하지 않고 새로 들어온 것으로 본다', () => {
  const data = { gates: [{ name: '가', id: 0, at: [37, 127] }, { name: '나', id: 1, at: [37.5, 127] }], rows: ['003l', '3l00'] }; // 12,900원, 56km
  const b = new TollBook(data), out = [];
  for (let i = -5; i < 2300; i++) { const e = b.move({ lat: 37 + i * 25 / 111195, lon: 127, t: 1e12 + i * 1000 }, (i + 5) * 25); if (e) out.push(e.type); }
  assert.deepEqual(out, ['enter', 'enter']);
});
