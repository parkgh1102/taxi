// 목적지 찾기와 길안내. OpenStreetMap 자료를 쓰는 공개 서버(Photon, Nominatim, OSRM)에 묻는다. 교통 상황은 모른다
import { haversine } from './gps.js';
import { foot, between } from './snap.js';

async function ask(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
// 번지 위치는 국토교통부 브이월드에서 찾는다. 무료 인증키(하루 4만 건)이고, 페이지에서 바로 부르므로 숨길 수 없다
const VWORLD = '7FA6F7BE-FF70-467C-99F3-ED0B00D5184D';

/** '오남리 100-2번지' → { base: '오남리', lot: '100-2' }. 번지가 없거나 도로명주소이면 null */
export function lotOf(text) {
  const m = text.trim().match(/^(.*[가-힣]\d*(?:동|리|가|읍|면))\s*(산)?\s*(\d+)(?:\s*-\s*(\d+))?\s*(?:번지)?$/);
  return m && { base: m[1], lot: `${m[2] ? '산' : ''}${m[3]}${m[4] ? `-${m[4]}` : ''}` };
}
// 브이월드는 다른 사이트에서 읽는 것(CORS)을 막아 두어, 문서에 나온 callback 방식으로 부른다
function vworld(query) {
  return new Promise((ok, fail) => {
    const cb = `vw${Math.random().toString(36).slice(2)}`, tag = document.createElement('script');
    const end = f => v => { clearTimeout(timer); tag.remove(); delete globalThis[cb]; f(v); };
    const timer = setTimeout(end(fail), 8000, new Error('timeout'));
    globalThis[cb] = end(r => ok(r.response));
    tag.onerror = end(fail);
    tag.src = `https://api.vworld.kr/req/search?service=search&request=search&version=2.0&crs=EPSG:4326&size=30&page=1&type=address&category=parcel&format=json&key=${VWORLD}&callback=${cb}&query=${encodeURIComponent(query)}`;
    document.head.append(tag);
  });
}
/** 번지 주소로 찾기. 꼭 맞는 번지, 가까운 곳 차례. 없거나 연결되지 않으면 빈 목록 */
export async function parcels(query, near, call = vworld) {
  const r = await call(query).catch(() => null), lot = query.replace(/산\s*/, '산').split(/\s+/).at(-1);
  return (r?.result?.items ?? []).map(({ address, point }) => {
    const [, where, town, n] = address.parcel.match(/^(.*?)\s*(\S+) ((?:산 )?\S+)$/) ?? [, '', address.parcel, ''];
    const x = { name: `${town} ${n}`.trim(), where, lat: +point.y, lon: +point.x };
    return [(n.replace(' ', '') === lot ? 0 : 1e9) + (near ? haversine(near, x) : 0), x];
  }).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 8);
}
const inKorea = p => p.lat > 33 && p.lat < 38.7 && p.lon > 124.5 && p.lon < 132;

/** 이름이나 주소로 찾기. near가 있으면 가까운 곳부터 */
export async function search(text, near) {
  const lot = lotOf(text), q = encodeURIComponent(lot ? lot.base : text.trim());
  const [a, b, exact] = await Promise.allSettled([
    ask(`https://photon.komoot.io/api/?q=${q}&limit=8&lang=default&bbox=124.5,33,131.9,38.7${near ? `&lat=${near.lat.toFixed(2)}&lon=${near.lon.toFixed(2)}` : ''}`),
    ask(`https://nominatim.openstreetmap.org/search?q=${q}&format=jsonv2&limit=6&countrycodes=kr&accept-language=ko`),
    /\d\s*(번지)?$/.test(text) ? parcels(lot ? `${lot.base} ${lot.lot}` : text.trim(), near) : [],
  ]);
  const found = exact.value;
  if (lot && found.length) return found.filter(inKorea);
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  for (const x of b.value ?? []) {
    const parts = x.display_name.split(', ').filter(s => !/^\d{5}$|대한민국/.test(s));
    // 이름이 동 번호뿐인 건물은 주소를 앞세운다
    const named = x.name && !/^\d+$/.test(x.name), where = parts.slice(1).reverse().join(' ');
    found.push(named ? { name: x.name, where, lat: +x.lat, lon: +x.lon } : { name: where.split(' ').slice(-2).join(' ') + (parts[0].length < 5 && x.name ? ` ${parts[0]}동` : ''), where, lat: +x.lat, lon: +x.lon });
  }
  for (const f of a.value?.features ?? []) {
    const p = f.properties, [lon, lat] = f.geometry.coordinates;
    const where = [...new Set([p.state, p.county, p.city, p.district, p.locality, p.street, p.housenumber].filter(Boolean))].join(' ');
    if (p.name || where) found.push({ name: p.name || where, where: p.name ? where : '', lat, lon });
  }
  const out = [];
  if (lot) { // 번지로 찾았으면 이름만 비슷한 가게 따위는 빼고 동·리만 남긴다
    const town = lot.base.split(/\s+/).at(-1), towns = found.filter(x => x.name === town);
    if (towns.length) found.splice(0, found.length, ...towns.map(x => ({ ...x, rough: lot.lot })));
  }
  for (const x of found) if (inKorea(x) && !out.some(y => y.name === x.name && (y.where === x.where || haversine(x, y) < 300))) out.push(x);
  return out.slice(0, 8);
}

/** 길 찾기. h: 달리는 방향(도). 돌려주는 값은 Guide에 넣는다 */
export async function route(from, to, h) {
  const at = p => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;
  const face = h == null ? '' : `&bearings=${Math.round((h + 360) % 360)},60;`;
  const url = f => `https://router.project-osrm.org/route/v1/driving/${at(from)};${at(to)}?overview=full&geometries=geojson&steps=true${f}`;
  let r = await ask(url(face)).catch(e => { if (face) return null; throw e; });
  r ??= await ask(url('')); // 그 방향으로 난 길이 없으면 방향 없이 다시 찾는다
  if (!r.routes?.length) throw new Error('no route');
  const { geometry, distance, duration, legs } = r.routes[0];
  return { line: geometry.coordinates.map(([lon, lat]) => [lat, lon]), dist: distance, secs: duration, steps: legs[0].steps.map(s => ({ d: s.distance, t: s.duration, name: s.name || s.ref || '', to: s.destinations || '', type: s.maneuver.type, way: s.maneuver.modifier || '', exit: s.maneuver.exit })) };
}

const SIDE = w => w.includes('left') ? '왼쪽' : w.includes('right') ? '오른쪽' : '';
const ANGLE = { uturn: 180, 'sharp right': 135, right: 90, 'slight right': 40, straight: 0, 'slight left': -40, left: -90, 'sharp left': -135 };
/** 안내할 것이 없으면 null */
export function say(s) {
  const side = SIDE(s.way), turn = ANGLE[s.way] ?? 0;
  const text = (() => {
    switch (s.type) {
      case 'depart': case 'notification': case 'exit roundabout': case 'exit rotary': return null;
      case 'arrive': return '목적지 도착';
      case 'merge': return '합류';
      case 'on ramp': return side ? `${side} 진입로` : '진입로로 직진';
      case 'off ramp': return side ? `${side} 출구` : '출구로 직진';
      case 'fork': return side ? `${side} 길` : '직진';
      case 'roundabout': case 'rotary': return `회전교차로 ${s.exit ?? 1}번째 출구`;
      default:
        if (s.way === 'uturn') return '유턴';
        if (!side || s.way === 'straight') return null;
        if (s.way.startsWith('slight')) return s.type === 'new name' ? null : `${side} 방향`;
        return s.type === 'new name' ? null : side === '왼쪽' ? '좌회전' : '우회전';
    }
  })();
  if (!text) return null;
  const to = s.to.split(/[:,;]/).at(s.to.includes(':') ? 1 : 0)?.trim();
  return { text, turn: s.type === 'arrive' ? 0 : turn, road: s.type === 'arrive' ? '' : to ? `${to} 방면` : s.name };
}

const NEAR = 35, LOST = 4; // 길에서 벗어난 거리(m), 이만큼 잇달아 벗어나면 다시 찾는다

export class Guide {
  constructor(r) {
    this.line = r.line; this.sum = [0];
    for (let i = 1; i < r.line.length; i++) this.sum.push(this.sum[i - 1] + haversine({ lat: r.line[i - 1][0], lon: r.line[i - 1][1] }, { lat: r.line[i][0], lon: r.line[i][1] }));
    this.total = this.sum.at(-1);
    const k = this.total / (r.steps.reduce((a, s) => a + s.d, 0) || 1);
    let d = 0;
    this.steps = r.steps.map(s => { const x = { at: d, len: s.d * k, t: s.t, say: say(s) }; d += x.len; return x; });
    this.i = 1; this.done = 0; this.miss = 0;
  }

  /** 위치 p(방향 h)가 길의 어디인지. off이면 길을 벗어난 것 */
  move(p, h) {
    const pick = (a, b) => {
      let best = null;
      for (let i = Math.max(1, a); i < Math.min(b, this.line.length); i++) {
        const f = foot(p, this.line[i - 1], this.line[i]);
        const cost = f.d + (h == null || !f.len ? 0 : between(h, f.dir) * .3);
        if (!best || cost < best.cost) best = { ...f, cost, i };
      }
      return best;
    };
    // 가까운 앞쪽부터 보고, 없으면 전체에서 찾는다
    let end = this.i;
    while (end < this.line.length && this.sum[end] < this.done + 1500) end++;
    let f = pick(this.i - 2, end + 1);
    if (!f || f.d > NEAR) { const g = pick(1, this.line.length); if (g && g.d <= NEAR) f = g; }
    const on = !!f && f.d <= NEAR && (h == null || between(h, f.dir) < 60);
    this.miss = on ? 0 : this.miss + 1;
    if (on) { this.i = f.i; this.done = this.sum[f.i - 1] + f.len * f.k; }
    const left = this.total - this.done, next = this.steps.find(s => s.say && s.at > this.done + 5);
    let secs = 0;
    for (const s of this.steps) secs += s.t * (s.len ? Math.min(1, Math.max(0, (s.at + s.len - this.done) / s.len)) : 0);
    return { on, lost: this.miss >= LOST, lat: f?.lat, lon: f?.lon, h: f?.dir, left, secs, next: next && { ...next.say, dist: next.at - this.done } };
  }
}
