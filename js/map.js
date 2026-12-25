// 달리는 위치를 보여주는 지도. 지도가 안 떠도 요금 계산에는 영향이 없다.
import { haversine } from './gps.js';
import { Glide } from './glide.js';
import { snap, between } from './snap.js';

const CDN = 'https://unpkg.com/maplibre-gl@5.6.0/dist/maplibre-gl';
const SRI = { js: 'sha256-B+bKcaW22DWnw4A/tITwpuXw3L+hMUB2Zu256TFlZPk=', css: 'sha256-eSrJl9z2rm9kPrTi3uRjDIXnBWUmvY+4X/6Dxn1sQbQ=' };
let ready = null;
function engine() {
  return ready ??= new Promise((ok, fail) => {
    const add = (tag, props) => document.head.append(Object.assign(document.createElement(tag), { crossOrigin: 'anonymous', ...props }));
    add('link', { rel: 'stylesheet', href: `${CDN}.css`, integrity: SRI.css });
    add('script', { src: `${CDN}.js`, integrity: SRI.js, onload: () => ok(globalThis.maplibregl), onerror: fail });
  }).catch(e => { ready = null; throw e; });
}

const root = document.documentElement;
const dark = () => root.classList.contains('dark');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
// 밤 지도는 길과 글자가 잘 안 보여 색을 밝힌다
function night(l) {
  const p = l.paint ??= {}, id = l.id;
  if (l.type === 'background') p['background-color'] = '#121d19';
  else if (l.type === 'fill') {
    if (id === 'water') p['fill-color'] = '#0f3140';
    else if (/wood|park/.test(id)) { p['fill-color'] = '#17302a'; delete p['fill-pattern']; }
    else if (id === 'building') p['fill-color'] = '#1b2924';
  } else if (l.type === 'line' && l['source-layer'] === 'transportation' && /highway/.test(id)) {
    p['line-color'] = /casing/.test(id) ? '#0c1512' : /motorway/.test(id) ? '#7f7748' : /major/.test(id) ? '#4d625a' : '#30423b';
  } else if (l.type === 'symbol') { p['text-color'] = '#b9cbc3'; p['text-halo-color'] = '#0c1512'; p['text-halo-width'] = 1.2; }
}
/** 밤낮에 맞는 지도 모양. 이름은 한글로 바꾼다 */
async function style() {
  const s = await (await fetch(`https://tiles.openfreemap.org/styles/${dark() ? 'dark' : 'liberty'}`)).json();
  s.layers = s.layers.filter(l => l.type !== 'raster' && l.type !== 'fill-extrusion' && !/^poi_r(20|7|1)$/.test(l.id));
  for (const l of s.layers) {
    const f = JSON.stringify(l.layout?.['text-field'] ?? '');
    if (f.includes('name')) l.layout['text-field'] = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
    if (dark()) night(l);
  }
  return s;
}
const lineOf = pts => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.length > 1 ? pts.map(([a, b]) => [b, a]) : [] } });

const ARROW = '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21"/><path d="M24 8 L36 36 L24 29 L12 36Z"/></svg>';
const CHUNK = 40;
const ROADS = /^(motorway|trunk|primary|secondary|tertiary|minor|service)/;

export class RideMap {
  /** el: 지도 칸, back: '내 위치' 버튼, msg: 안내 문구 */
  constructor({ el, back, msg, view }) {
    this.flat = view ? view === '2d' : calm.matches;
    Object.assign(this, { el, back, msg, path: [], trail: [], marks: [], follow: true, glide: new Glide() });
    back.onclick = () => { this.follow = true; this.zoom = null; back.hidden = true; this.blend(); this.run(); };
    addEventListener('online', () => { if (this.on && !this.map) this.show(this.path); });
  }

  async show(path) {
    this.on = true; this.path = path; this.follow = true; this.zoom = null; this.back.hidden = true;
    if (this.map) return this.redraw();
    this.msg.textContent = '지도 불러오는 중';
    let gl, look;
    try { [gl, look] = await Promise.all([engine(), style()]); } catch { return this.fail(); }
    if (this.map || !this.on) return;
    let map;
    try {
      map = new gl.Map({ container: this.el, style: look, center: [127.9, 36.4], zoom: 6, maxPitch: 60, attributionControl: false, fadeDuration: 150,
        locale: { 'NavigationControl.ZoomIn': '확대', 'NavigationControl.ZoomOut': '축소', 'AttributionControl.ToggleAttribution': '지도 출처' } });
    } catch { return this.fail(); } // WebGL을 못 쓰는 기기
    this.map = map; this.gl = gl; this.look(this.flat);
    map.addControl(new gl.AttributionControl({ compact: false }), 'bottom-right');
    map.addControl(new gl.NavigationControl({ showCompass: false }), 'top-right');
    map.scrollZoom.enable({ around: 'center' }); map.touchZoomRotate.enable({ around: 'center' });
    const pin = Object.assign(document.createElement('div'), { className: 'car', innerHTML: ARROW });
    this.car = new gl.Marker({ element: pin, rotationAlignment: 'map', pitchAlignment: 'map', subpixelPositioning: true });
    // 끌거나 돌리면 따라가기를 멈춘다. 확대·축소는 그 배율로 계속 따라간다
    const free = e => { if (!e.originalEvent) return; this.follow = false; this.back.hidden = !this.path.length; };
    map.on('dragstart', free); map.on('rotatestart', free); map.on('pitchstart', free);
    map.on('zoomstart', e => { if (e.originalEvent) this.hold = true; });
    map.on('zoomend', () => { if (this.hold) { this.hold = false; this.zoom = map.getZoom(); this.run(); } });
    map.on('styleimagemissing', e => map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }));
    map.on('style.load', () => this.layers());
    this.night = dark();
    new MutationObserver(async () => {
      if (dark() === this.night) return;
      this.night = dark();
      try { map.setStyle(await style(), { diff: false }); } catch { /* 다음 밤낮 전환 때 다시 한다 */ }
    }).observe(root, { attributes: true, attributeFilter: ['class'] });
    if (this.to) this.guide(this.way, this.to); // 지도보다 길을 먼저 찾은 경우
    this.redraw();
  }
  /** 2D는 위에서 내려다보고 3D는 비스듬히 본다 */
  look(flat) {
    this.flat = flat;
    if (!this.map) return;
    this.map.touchPitch[flat ? 'disable' : 'enable']();
    if (this.follow) { this.blend(); this.run(); } else this.map.easeTo({ pitch: flat ? 0 : 50, duration: calm.matches ? 0 : 600 });
  }
  fail() { this.msg.textContent = '지도를 불러오지 못했습니다. 요금은 그대로 계산됩니다.'; }

  /** 지나온 길. 긴 길은 가끔, 끝부분은 자주 다시 그린다 */
  layers() {
    const map = this.map, all = map.getStyle().layers;
    const under = all[all.findLastIndex(l => l.type === 'line' && l['source-layer'] === 'transportation') + 1]?.id;
    const [edge, fill] = this.night ? ['#0a1310', '#6fe0a9'] : ['#ffffff', '#00714e'];
    // 갈 길은 파랗게, 지나온 길 아래에 깐다
    map.addSource('way', { type: 'geojson', data: lineOf(this.way ?? []) });
    for (const [kind, color, width] of [['edge', edge, 13], ['fill', this.night ? '#4f9dff' : '#1f6fe5', 8]]) map.addLayer({ id: `way-${kind}`, type: 'line', source: 'way', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } }, under);
    for (const id of ['road', 'tip']) map.addSource(id, { type: 'geojson', data: lineOf([]), tolerance: .2 });
    for (const [kind, color, width] of [['edge', edge, 13], ['fill', fill, 8]]) for (const id of ['road', 'tip']) {
      map.addLayer({ id: `${id}-${kind}`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } }, under);
    }
    this.lines = null; this.cut = null; this.ink();
  }
  ink() {
    const road = this.map?.getSource('road');
    if (!road) return;
    const n = this.trail.length, cut = n - n % CHUNK;
    if (cut !== this.cut) { this.cut = cut; road.setData(lineOf(this.trail.slice(0, cut))); }
    this.map.getSource('tip').setData(lineOf([...this.trail.slice(Math.max(0, cut - CHUNK)), ...(this.spot ? [this.spot] : [])]));
  }

  hide() {
    this.on = false; this.path = [];
    this.marks.forEach(m => m.remove()); this.marks = []; this.guide(null);
    this.redraw();
  }

  redraw() {
    this.trail = this.path.slice(); this.spot = null; this.was = null; this.put = null; this.from = null; this.cut = null; this.glide.clear();
    if (!this.map) return;
    this.ink();
    const last = this.path.at(-1), prev = this.path.at(-2);
    if (!last) { this.car.remove(); this.shown = false; this.msg.textContent = this.on ? '위치를 기다리는 중' : ''; return; }
    const now = performance.now();
    this.glide.push({ lat: last[0], lon: last[1], h: prev ? this.toward(prev, last) : null, at: now, now });
    this.run();
  }

  toward(a, b) { return Math.atan2((b[1] - a[1]) * Math.cos(b[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI; }

  /** 새 위치. 20m마다 지나온 길에 점을 남긴다. age: 위치를 잰 뒤 지난 시간(ms), way: 안내하는 길 위의 자리 */
  move(p, age = 0, way = null) {
    const now = performance.now(), was = this.was, step = was ? haversine(was, p) : 0;
    // 서 있을 때 GPS가 흔들려도 화살표는 가만히 둔다
    const stay = was && p.speed != null && p.speed < .7 && step < 25;
    let spot = stay ? was : { lat: p.lat, lon: p.lon };
    let h = stay ? null : p.dir;
    this.was = spot;
    if (!stay) {
      const r = this.onRoad(p, h, way);
      if (r) { spot = { lat: r.lat, lon: r.lon }; h = r.h; }
      this.put = spot;
    } else spot = this.put ?? spot;
    const last = this.path.at(-1), at = [+spot.lat.toFixed(5), +spot.lon.toFixed(5)];
    if (!last || haversine({ lat: last[0], lon: last[1] }, spot) >= 20) this.path.push(at);
    this.glide.push({ ...spot, h, at: now - age, now });
    this.run();
  }

  /** 붙일 도로 위의 자리. 안내하는 길을 먼저 보고, 없으면 화면에 그려진 도로에서 찾는다 */
  onRoad(p, h, way) {
    if (h == null) return null;
    if (way?.on && way.lat != null && haversine(p, way) < 25 && between(h, way.h) < 60) { this.kind = null; return way; }
    if (!this.map?.getSource('way')) return null;
    const { x, y } = this.map.project([p.lon, p.lat]), box = 30;
    if (x < 0 || y < 0 || x > this.el.clientWidth || y > this.el.clientHeight) return null;
    this.lines ??= this.map.getStyle().layers.filter(l => l.type === 'line' && l['source-layer'] === 'transportation').map(l => l.id);
    const roads = [];
    for (const f of this.map.queryRenderedFeatures([[x - box, y - box], [x + box, y + box]], { layers: this.lines })) {
      if (!ROADS.test(f.properties.class)) continue;
      for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) {
        roads.push({ line: line.map(([lon, lat]) => [lat, lon]), oneway: +f.properties.oneway || 0, kind: f.properties.class + (f.properties.ramp ? '+' : '') });
      }
    }
    const r = snap(p, h, roads, this.kind);
    this.kind = r?.kind;
    return r;
  }

  /** 갈 길과 목적지를 그린다. null이면 지운다 */
  guide(line, to) {
    this.way = line ?? []; this.to = line && to;
    this.map?.getSource('way')?.setData(lineOf(this.way));
    this.flag?.remove(); this.flag = null;
    if (line && to && this.map) this.flag = new this.gl.Marker({ color: '#c4210d' }).setLngLat([to.lon, to.lat]).addTo(this.map);
  }

  run() {
    if (this.busy || !this.map || !this.on) return;
    this.busy = true;
    requestAnimationFrame(t => this.tick(t));
  }

  tick() {
    this.busy = false;
    const now = performance.now(), idle = now - (this.last ?? now), g = this.on && this.glide.frame(now);
    this.last = now;
    if (!g) return;
    this.msg.textContent = '';
    this.spot = [g.lat, g.lon];
    if (idle > 3000 && this.trail.length < this.path.length) this.trail = this.path.slice(0, -1); // 화면이 꺼져 있던 동안의 길
    const end = this.trail.at(-1);
    if (!end || haversine({ lat: end[0], lon: end[1] }, g) >= 12) this.trail.push(this.spot);
    this.car.setLngLat([g.lon, g.lat]).setRotation(g.turn);
    if (!this.shown) { this.shown = true; this.car.addTo(this.map); }
    if (now - (this.inked ?? 0) > 80) { this.inked = now; this.ink(); }
    if (this.follow && !this.hold) this.aim(g, now);
    if (!g.still || this.from) this.run(); else this.ink();
  }

  /** 진행 방향이 위로 오게 내려다본다. 빠를수록 멀리 본다 */
  aim(g, now) {
    const auto = Math.max(13, 16.4 - Math.log2(Math.max(1, g.v / 15)));
    const to = { center: [g.lon, g.lat], zoom: this.zoom ?? auto, bearing: calm.matches ? 0 : g.turn, pitch: this.flat ? 0 : 50 };
    const f = this.from;
    if (f) {
      const k = Math.min(1, (now - f.t) / 700), e = 1 - (1 - k) ** 3, mix = (a, b) => a + (b - a) * e;
      to.center = [mix(f.center.lng, g.lon), mix(f.center.lat, g.lat)]; to.zoom = mix(f.zoom, to.zoom); to.pitch = mix(f.pitch, to.pitch);
      to.bearing = f.bearing + ((to.bearing - f.bearing + 540) % 360 + 360) % 360 * e - 180 * e;
      if (k === 1) this.from = null;
    }
    this.map.jumpTo({ ...to, padding: { top: Math.round(this.el.clientHeight * .4), bottom: 0, left: 0, right: 0 } });
  }
  blend() {
    const m = this.map;
    if (m) this.from = { t: performance.now(), center: m.getCenter(), zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing() };
  }

  toll(at, text) {
    if (!this.map) return;
    const el = Object.assign(document.createElement('div'), { className: 'tollMark', textContent: text });
    this.marks.push(new this.gl.Marker({ element: el, anchor: 'bottom', offset: [0, -14] }).setLngLat([at[1], at[0]]).addTo(this.map));
  }

  /** 도착하면 지나온 길 전체를 보여준다 */
  whole() {
    if (!this.map || this.path.length < 2) return;
    this.follow = false; this.from = null; this.back.hidden = true;
    const la = this.path.map(p => p[0]), lo = this.path.map(p => p[1]);
    // 맞출 배율은 평평하게 놓고 재야 맞다
    const m = this.map, now = { center: m.getCenter(), zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing(), padding: m.getPadding() };
    const flat = { pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } };
    m.jumpTo(flat);
    const cam = m.cameraForBounds([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]], { padding: 50, maxZoom: 16 });
    m.jumpTo(now);
    m.easeTo({ ...flat, ...cam, padding: flat.padding, duration: calm.matches ? 0 : 900 });
  }
}
