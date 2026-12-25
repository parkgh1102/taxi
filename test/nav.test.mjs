import test from 'node:test';
import assert from 'node:assert/strict';
import { snap } from '../js/snap.js';
import { Guide, say } from '../js/nav.js';

const K = 1 / 111195, C = Math.cos(37.5 * Math.PI / 180);
const at = (n, e) => [37.5 + n * K, 127 + e * K / C];            // 북쪽 n(m), 동쪽 e(m)
const pos = (n, e) => { const [lat, lon] = at(n, e); return { lat, lon }; };
const east = r => (r.lon - 127) / K * C;

test('흔들린 위치를 달리던 길 위로 옮긴다', () => {
  const r = snap(pos(50, 9), 3, [{ line: [at(0, 0), at(100, 0)], oneway: 0, kind: 'primary' }]);
  assert.ok(Math.abs(east(r)) < .1 && Math.abs(r.h) < .1);
});
test('반대 차로와 교차하는 길에는 붙지 않는다', () => {
  const up = { line: [at(0, 0), at(100, 0)], oneway: 1, kind: 'trunk' }, down = { line: [at(100, -15), at(0, -15)], oneway: 1, kind: 'trunk' };
  assert.ok(Math.abs(east(snap(pos(50, -11), 0, [up, down]))) < .1);   // 반대 차로가 더 가까워도
  assert.equal(snap(pos(50, 3), 0, [{ line: [at(50, -50), at(50, 50)], oneway: 0, kind: 'minor' }]), null);
  assert.equal(snap(pos(50, 40), 0, [up]), null);                      // 길이 없는 곳
});

const step = (d, type, way, name = '') => ({ d, t: d / 10, type, way, name, to: '' });
const way = () => new Guide({ line: [at(0, 0), at(1000, 0), at(1000, 800)], steps: [step(1000, 'depart', ''), step(800, 'turn', 'right', '세종대로'), step(0, 'arrive', '')] });
test('다음 회전까지의 거리와 남은 거리를 알려준다', () => {
  const g = way().move(pos(400, 5), 0);
  assert.equal(g.next.text, '우회전'); assert.equal(g.next.road, '세종대로');
  assert.ok(Math.abs(g.next.dist - 600) < 3 && Math.abs(g.left - 1400) < 3 && Math.abs(g.secs - 140) < 1);
  assert.ok(Math.abs(east(g)) < .1);
});
test('길을 잇달아 벗어나면 다시 찾게 하고, 돌아오면 이어간다', () => {
  const w = way(); w.move(pos(400, 0), 0);
  assert.equal(w.move(pos(450, 200), 0).lost, false);
  for (let i = 0; i < 3; i++) w.move(pos(500, 200), 0);
  assert.equal(w.move(pos(520, 200), 0).lost, true);
  const g = w.move(pos(1000, 300), 90);
  assert.ok(g.on && !g.lost && g.next.text === '목적지 도착' && Math.abs(g.left - 500) < 3);
});
test('안내 문구', () => {
  const t = (type, way, more) => say({ ...step(1, type, way), ...more })?.text;
  assert.equal(t('turn', 'left'), '좌회전'); assert.equal(t('continue', 'uturn'), '유턴');
  assert.equal(t('off ramp', 'slight right'), '오른쪽 출구'); assert.equal(t('new name', 'straight'), undefined);
  assert.equal(say({ ...step(1, 'off ramp', 'slight right'), to: '수원, 용인' }).road, '수원 방면');
});
test('기기가 방향을 주지 않으면 흔들려도 앞을 향한다', async () => {
  const { Heading } = await import('../js/snap.js'), c = new Heading();
  let h;
  for (let i = 0; i < 10; i++) h = c.push({ ...pos(i * 13, i % 2 ? 6 : -6), speed: 13, heading: null });
  assert.ok(Math.abs(h) < 40);
  assert.equal(c.push({ ...pos(118, 30), speed: 0, heading: null }), h); // 서 있을 때는 그대로
});
test('번지를 떼어 내고, 도로명주소는 그대로 둔다', async () => {
  const { lotOf, parcels } = await import('../js/nav.js');
  assert.deepEqual(lotOf('경기도 남양주시 오남읍 오남리 100번지'), { base: '경기도 남양주시 오남읍 오남리', lot: '100' });
  assert.deepEqual(lotOf('세종로 1-68'), null);
  assert.deepEqual(lotOf('매산로1가 18-2'), { base: '매산로1가', lot: '18-2' });
  assert.deepEqual(lotOf('오남리 산 10'), { base: '오남리', lot: '산10' });
  for (const t of ['세종대로 110', '강남대로65길 12', '강남역', '오남리', '역삼동']) assert.equal(lotOf(t), null, t);
  const item = { address: { parcel: '경기도 남양주시 오남읍 오남리 100', bldnm: '' }, point: { x: '127.2', y: '37.7' } };
  assert.deepEqual(await parcels('오남리 100', null, async () => ({ status: 'OK', result: { items: [{ ...item, address: { parcel: '경기도 남양주시 오남읍 오남리 산 100-1' } }, item] } })).then(x => x.slice(0, 1)), [{ name: '오남리 100', where: '경기도 남양주시 오남읍', lat: 37.7, lon: 127.2 }]);
  assert.deepEqual(await parcels('x', null, async () => ({ status: 'NOT_FOUND' })), []);
  assert.deepEqual(await parcels('x', null, async () => { throw new Error(); }), []);
});
