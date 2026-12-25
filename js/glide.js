// 띄엄띄엄 오는 GPS 위치 사이를 이어, 화면을 그릴 때마다 쓸 부드러운 위치와 방향을 만든다.
// 위치를 한 번 받을 만큼 늦게 따라가므로 앞질렀다가 되돌아오는 일이 없다
const near = a => ((a + 540) % 360 + 360) % 360 - 180; // -180~180
const STRAY = 1000; // 새 위치가 늦으면 이만큼(ms)만 가던 대로 더 간다

export class Glide {
  constructor() { this.clear(); }
  clear() { this.q = []; this.gap = 1000; this.late = 0; this.off = [0, 0]; this.turn = null; this.v = 0; this.seen = null; }

  /** 새 위치. at: 잰 때(ms), now: 받은 때(ms, frame과 같은 시계), h: 진행 방향(도) 또는 null */
  push({ lat, lon, h = null, at, now }) {
    const last = this.q.at(-1);
    if (last && at <= last.at) return;
    const was = last && this.raw(now);
    if (last) {
      this.gap += (Math.min(1500, at - last.at) - this.gap) * .3;
      this.late += (Math.min(1000, Math.max(0, now - at)) - this.late) * .3;
    }
    this.q.push({ lat, lon, h: h ?? last?.h ?? null, at });
    if (this.turn == null && h != null) this.turn = h;
    if (!was) return;
    // 이어 붙인 자리가 어긋난 만큼은 서서히 없앤다
    const is = this.raw(now);
    this.off = [this.off[0] + was.lat - is.lat, this.off[1] + was.lon - is.lon];
  }

  raw(now) {
    const q = this.q, t = now - this.gap * 1.1 - this.late;
    let i = q.length - 1;
    while (i > 0 && q[i - 1].at > t) i--;
    const b = q[i], a = q[i - 1];
    if (!a) return { ...b, v: [0, 0], i };
    const span = b.at - a.at, k = Math.max(0, Math.min(t, b.at + STRAY) - a.at) / span;
    const stop = t > b.at + STRAY;
    return { lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k, h: b.h, v: stop ? [0, 0] : [(b.lat - a.lat) / span, (b.lon - a.lon) / span], i };
  }

  /** 지금 그릴 자리. v는 m/s, still이면 더 움직일 것이 없다 */
  frame(now) {
    if (!this.q.length) return null;
    const dt = this.seen == null ? 0 : Math.max(0, now - this.seen), r = this.raw(now);
    this.seen = now;
    if (r.i > 2) this.q.splice(0, r.i - 2);
    const fade = Math.exp(-dt / 300);
    this.off = this.off.map(x => x * fade);
    if (r.h != null) this.turn = this.turn == null ? r.h : this.turn + near(r.h - this.turn) * (1 - Math.exp(-dt / 280));
    const v = Math.hypot(r.v[0] * 111195, r.v[1] * 111195 * Math.cos(r.lat * Math.PI / 180)) * 1000;
    this.v += (v - this.v) * (1 - Math.exp(-dt / 1200));
    const still = !v && this.v < .1 && Math.hypot(...this.off) < 1e-7 && (r.h == null || Math.abs(near(r.h - this.turn)) < .1);
    return { lat: r.lat + this.off[0], lon: r.lon + this.off[1], turn: near(this.turn ?? 0), v: this.v, still };
  }
}
