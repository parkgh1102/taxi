// GPS 위치를 가까운 도로 위로 옮긴다. 화면 표시에만 쓰고 요금 계산에는 쓰지 않는다
const LIMIT = 22;  // 이보다 먼 길에는 붙이지 않는다 (m)
const TURN = 40;   // 진행 방향과 이보다 어긋난 길은 다른 길이다 (도)
export const between = (a, b) => Math.abs(((a - b + 540) % 360 + 360) % 360 - 180);

/** 점 p에서 선분 a-b로 내린 자리. a, b는 [lat, lon]. d는 거리(m), dir은 a→b 방향(도), k는 0~1 */
export function foot(p, a, b) {
  const m = 111195, c = m * Math.cos(p.lat * Math.PI / 180);
  const ax = (a[1] - p.lon) * c, ay = (a[0] - p.lat) * m, dx = (b[1] - a[1]) * c, dy = (b[0] - a[0]) * m;
  const len = dx * dx + dy * dy, k = len ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len)) : 0;
  return { lat: a[0] + (b[0] - a[0]) * k, lon: a[1] + (b[1] - a[1]) * k, d: Math.hypot(ax + k * dx, ay + k * dy), dir: Math.atan2(dx, dy) * 180 / Math.PI, k, len: Math.sqrt(len) };
}

/**
 * roads: [{ line: [[lat, lon], ...], oneway: 1|-1|0, kind }]. h: 진행 방향(도). kind: 방금까지 달리던 길의 종류
 * 붙일 길이 없으면 null
 */
export function snap(p, h, roads, kind) {
  let best = null;
  for (const r of roads) for (let i = 1; i < r.line.length; i++) {
    const f = foot(p, r.line[i - 1], r.line[i]);
    if (f.d > LIMIT || !f.len) continue;
    const on = between(h, f.dir), back = between(h, f.dir + 180);
    const off = r.oneway > 0 ? on : r.oneway < 0 ? back : Math.min(on, back);
    if (off > TURN) continue;
    const cost = f.d + off * .25 + (kind && r.kind !== kind ? 5 : 0) + (r.kind.startsWith('service') ? 5 : 0);
    if (!best || cost < best.cost) best = { cost, lat: f.lat, lon: f.lon, h: off === on ? f.dir : f.dir + 180, kind: r.kind };
  }
  return best;
}

/** 진행 방향(도). 기기가 알려주지 않으면 20m 넘게 떨어진 지난 위치에서 잰다. 짧게 재면 GPS 흔들림에 방향이 뒤집힌다 */
export class Heading {
  constructor() { this.trail = []; this.h = null; }
  push(p) {
    if (p.heading != null && p.speed > 1.5) this.h = p.heading;
    else {
      const from = this.trail.findLast(q => foot(p, q, q).d >= 20);
      if (from && !(p.speed < .7)) this.h = Math.atan2((p.lon - from[1]) * Math.cos(p.lat * Math.PI / 180), p.lat - from[0]) * 180 / Math.PI;
    }
    this.trail.push([p.lat, p.lon]);
    if (this.trail.length > 12) this.trail.shift();
    return this.h;
  }
}
