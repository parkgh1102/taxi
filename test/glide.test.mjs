import test from 'node:test';
import assert from 'node:assert/strict';
import { Glide } from '../js/glide.js';
import { haversine } from '../js/gps.js';

const K = 1 / 111195;
/** 1초마다(흔들리는 간격으로) 위치를 넣고 60분의 1초마다 그린다 */
function drive(at, { secs = 30, jitter = 0, skip = () => false } = {}) {
  const g = new Glide(), out = [];
  let n = 0;
  for (let f = 0; f < secs * 60; f++) {
    const now = f * 1000 / 60;
    while (n * 1000 + (n % 3) * jitter <= now) { const p = at(n); if (!skip(n)) g.push({ lat: 37.5 + p[0] * K, lon: 127, h: p[1] ?? 0, at: n * 1000, now }); n++; }
    const s = g.frame(now);
    if (s) out.push({ t: now, ...s });
  }
  return out;
}
const steps = o => o.slice(1).map((s, i) => haversine(o[i], s));

test('1초마다 오는 위치를 매 화면 고르게 잇는다', () => {
  const d = steps(drive(n => [n * 20], { jitter: 80 }).slice(300)); // 72km/h → 화면마다 0.333m
  assert.ok(Math.min(...d) > .25 && Math.max(...d) < .42, `${Math.min(...d)} ${Math.max(...d)}`);
});
test('멈출 때 앞질렀다가 뒤로 가지 않는다', () => {
  const o = drive(n => [Math.min(n, 10) * 15]);
  for (let i = 1; i < o.length; i++) assert.ok(o[i].lat - o[i - 1].lat > -1e-9);
  assert.ok(haversine(o.at(-1), { lat: 37.5 + 150 * K, lon: 127 }) < .5);
  assert.ok(o.at(-1).still);
});
test('위치가 몇 번 빠져도 튀지 않는다', () => {
  const d = steps(drive(n => [n * 20], { skip: n => n > 12 && n < 16 }).slice(300));
  assert.ok(Math.max(...d) < 6, `${Math.max(...d)}`); // 60m를 한 번에 건너뛰지 않는다
});
test('방향은 가까운 쪽으로 돈다', () => {
  const o = drive(n => [n * 10, n < 10 ? 350 : 10]);
  assert.ok(o.every(s => Math.abs(s.turn) <= 10.01));
  assert.ok(Math.abs(o.at(-1).turn - 10) < .1);
});
