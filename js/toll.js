// 요금소를 지난 것을 위치로 알아내 통행료를 계산한다.
// 정액: 지날 때마다 정해진 금액. 구간: 들어간 요금소와 나온 요금소의 짝으로 요금표를 찾는다.
import { haversine } from './gps.js';

const NEAR = 35;           // 요금소 차로에서 이 거리 안을 지나면 통과로 본다 (m)
const NEAR_FAST = 20;      // 빠를 때는 좁게 본다. 본선 바로 옆 나들목 요금소를 잘못 세지 않기 위해서다
const SLIM = 12;           // 본선에 붙은 진출입로(tolls.json의 slim)는 느릴 때만, 아주 가까워야 센다
const FAST = 70 / 3.6;     // (m/s)
const LONG_GAP = 1500;     // 신호가 끊겨 이보다 멀리 건너뛴 구간은 지나온 길을 알 수 없다 (m)
const AGAIN = 180e3;       // 같은 요금소를 다시 세기까지의 시간 (ms)

/** 점 p와 선분 a-b의 거리 (m). 짧은 거리라 평면으로 계산한다. */
export function offLine(p, a, b) {
  const k = 111195, c = Math.cos(p.lat * Math.PI / 180);
  const ax = (a.lon - p.lon) * k * c, ay = (a.lat - p.lat) * k, dx = (b.lon - a.lon) * k * c, dy = (b.lat - a.lat) * k;
  const len = dx * dx + dy * dy, t = len ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** 한국시간 평일 [시작, 끝, ...] 시간대인지 */
function inHours(hours, ms) {
  const k = new Date(ms + 9 * 3600e3), day = k.getUTCDay(), h = k.getUTCHours();
  if (!hours || day === 0 || day === 6) return false;
  for (let i = 0; i < hours.length; i += 2) if (h >= hours[i] && h < hours[i + 1]) return true;
  return false;
}

export class TollBook {
  /** data: tolls.json 내용. saved: 새로고침 뒤 이어가기 위한 상태 */
  constructor(data, saved) {
    this.data = data;
    this.s = saved ?? { entry: null, seen: {}, at: null };
    this.grid = new Map();
    data.gates.forEach((g, i) => {
      for (const [at, slim] of [[g.at, false], [g.slim ?? [], true]]) for (let j = 0; j < at.length; j += 2) {
        const key = `${Math.floor(at[j] * 50)},${Math.floor(at[j + 1] * 50)}`;
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key).push([i, { lat: at[j], lon: at[j + 1], slim }]);
      }
    });
  }

  /** 두 구간식 요금소 사이의 요금. 요금표에 없으면 0 */
  fare(a, b) {
    const { rows } = this.data, row = rows[a.id];
    for (const [r, x] of [[row, b.id], [rows[b.id], a.id]]) { // 한쪽 방향만 있는 경우 반대 방향 값을 쓴다
      const i = x * 2, v = r && parseInt(r.slice(i, i + 2), 36);
      if (v) return v * 100;
    }
    return 0;
  }

  near(a, b, limit) {
    const hit = new Map(), y0 = Math.floor(Math.min(a.lat, b.lat) * 50 - .1), y1 = Math.floor(Math.max(a.lat, b.lat) * 50 + .1);
    const x0 = Math.floor(Math.min(a.lon, b.lon) * 50 - .1), x1 = Math.floor(Math.max(a.lon, b.lon) * 50 + .1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) for (const [i, p] of this.grid.get(`${y},${x}`) ?? []) {
      if (p.slim && limit < NEAR) continue;
      const d = offLine(p, a, b);
      if (d <= (p.slim ? SLIM : limit) && !(hit.get(i) <= d)) hit.set(i, d);
    }
    return [...hit].sort((p, q) => p[1] - q[1]).map(([i]) => this.data.gates[i]);
  }

  /**
   * 새 위치 p와 그때까지의 주행거리 dist(m)를 받아, 지난 요금소를 알려준다.
   * 돌려주는 값: {type:'paid', name, won} | {type:'enter', name} | null
   */
  move(p, dist) {
    const s = this.s, a = s.at;
    const gone = a ? haversine(a, p) : Infinity, now = a ? gone / ((p.t - a.t) / 1000) : 0;
    s.at = { lat: p.lat, lon: p.lon, t: p.t, v: a ? a.v * .8 + now * .2 : 0 }; // 흔들림에 속지 않게 속도를 고르게 한다
    if (gone > LONG_GAP) return null;
    const g = this.near(a, s.at, s.at.v > FAST ? NEAR_FAST : NEAR)[0];
    if (!g) return null;
    const before = s.seen[g.name];
    s.seen[g.name] = p.t;
    if (before && p.t - before < AGAIN) return null;
    if (g.won) {
      const chain = g.after && p.t - s.seen[g.after[0]] < 3600e3; // 두 본선 요금소를 잇달아 지나면 나머지만 낸다
      const won = inHours(g.free, p.t) ? 0 : chain ? g.after[1] : g.won;
      return won ? { type: 'paid', name: g.name, won } : null;
    }
    const from = s.entry;
    if (g.keep?.includes(from?.name)) return null; // 방금 들어온 요금소에 이어 지나는 본선 요금소
    if (from && from.name !== g.name) {
      const won = this.fare(from, g), km = (dist - from.dist) / 1000, need = (won - 900) / 44.3;
      // 요금에 해당하는 거리와 실제 달린 거리가 크게 다르면 고속도로를 나갔다가 다시 들어온 것이다.
      // 민자 구간은 km당 요금이 비싸므로 아래쪽 기준은 느슨하게 둔다
      if (won && km > need * (need < 40 ? .2 : .5) - 2 && km < need * 2.2 + 8) {
        s.entry = null;
        return { type: 'paid', name: `${from.name}~${g.name}`, won };
      }
    }
    s.entry = { id: g.id, name: g.name, dist };
    return { type: 'enter', name: g.name };
  }
}
