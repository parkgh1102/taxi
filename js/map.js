// 달리는 위치를 보여주는 지도. 지도가 안 떠도 요금 계산에는 영향이 없다.
import { haversine } from './gps.js';

const CDN = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet';
const SRI = { css: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=', js: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=' };
let ready = null;
function leaflet() {
  return ready ??= new Promise((ok, fail) => {
    const add = (tag, props) => document.head.append(Object.assign(document.createElement(tag), { crossOrigin: 'anonymous', ...props }));
    add('link', { rel: 'stylesheet', href: `${CDN}.css`, integrity: SRI.css });
    add('script', { src: `${CDN}.js`, integrity: SRI.js, onload: () => ok(globalThis.L), onerror: fail });
  }).catch(e => { ready = null; throw e; });
}

const ARROW = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18"/><path d="M20 7 L30 30 L20 24 L10 30Z"/></svg>';

export class RideMap {
  /** el: 지도 칸, back: '내 위치' 버튼, msg: 안내 문구 */
  constructor({ el, back, msg }) {
    Object.assign(this, { el, back, msg, path: [], follow: true, turn: 0 });
    back.onclick = () => { this.follow = true; back.hidden = true; this.draw(true); };
    addEventListener('online', () => { if (this.on && !this.map) this.show(this.path); });
  }

  async show(path) {
    this.on = true; this.path = path; this.follow = true; this.back.hidden = true;
    if (this.map) return this.redraw();
    this.msg.textContent = '지도 불러오는 중';
    try { await leaflet(); } catch {
      this.msg.textContent = '지도를 불러오지 못했습니다. 요금은 그대로 계산됩니다.';
      return;
    }
    if (this.map || !this.on) return;
    const map = this.map = L.map(this.el, { zoomControl: false, zoomSnap: 1 }).setView([36.4, 127.9], 7);
    map.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
    L.control.zoom({ position: 'topright', zoomInTitle: '확대', zoomOutTitle: '축소' }).addTo(map);
    this.edge = L.polyline([], { className: 'road-edge', weight: 10, interactive: false }).addTo(map);
    this.line = L.polyline([], { className: 'road', weight: 6, interactive: false }).addTo(map);
    this.marks = L.layerGroup().addTo(map);
    this.car = L.marker([0, 0], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'car', html: ARROW, iconSize: [40, 40] }) });
    map.on('dragstart', () => { this.follow = false; this.back.hidden = !this.path.length; });
    new ResizeObserver(() => { map.invalidateSize({ animate: false }); if (this.follow) this.draw(true); }).observe(this.el);
    this.redraw();
  }

  hide() { this.on = false; this.path = []; this.now = null; this.zoomed = false; if (this.map) { this.marks.clearLayers(); this.redraw(); } }

  redraw() {
    this.edge.setLatLngs(this.path); this.line.setLatLngs(this.path);
    if (!this.path.length) { this.car.remove(); this.msg.textContent = this.on ? '위치를 기다리는 중' : ''; return; }
    this.draw(true);
  }

  /** 새 위치. 20m마다 지나온 길에 점을 남긴다 */
  move(p) {
    const last = this.path.at(-1), at = [+p.lat.toFixed(5), +p.lon.toFixed(5)];
    const gone = last ? haversine({ lat: last[0], lon: last[1] }, p) : Infinity;
    if (gone >= 20) {
      if (last) this.turn = Math.atan2((at[1] - last[1]) * Math.cos(at[0] * Math.PI / 180), at[0] - last[0]) * 180 / Math.PI;
      this.path.push(at);
      this.edge?.addLatLng(at); this.line?.addLatLng(at);
    }
    this.now = at;
    this.draw(false);
  }

  draw(jump) {
    const at = this.now ?? this.path.at(-1);
    if (!this.map || !this.path.length || !at) return;
    this.msg.textContent = '';
    this.car.setLatLng(at).addTo(this.map);
    this.car.getElement().firstChild.style.transform = `rotate(${this.turn}deg)`;
    if (!this.follow) return;
    if (!this.zoomed) { this.zoomed = true; this.map.setView(at, 15, { animate: false }); }
    else this.map.panTo(at, { animate: !jump, duration: .5, easeLinearity: 1 });
  }

  toll(at, text) {
    if (this.map) L.marker(at, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'tollMark', html: text, iconSize: null }) }).addTo(this.marks);
  }

  /** 도착하면 지나온 길 전체를 보여준다 */
  whole() {
    if (!this.map || this.path.length < 2) return;
    this.follow = false; this.back.hidden = true;
    this.map.fitBounds(this.line.getBounds(), { padding: [30, 30], animate: false });
  }
}
