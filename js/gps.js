// GPS 위치를 {d, dt} 구간으로 바꾼다. 정지 중 흔들림과 튀는 값을 거른다.
export function haversine(a, b) {
  const R = 6371008.8, r = Math.PI / 180;
  const x = Math.sin((b.lat - a.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

const MAX_ACC = 60;        // 오차가 이보다 큰 위치는 버린다 (m)
const MAX_SPEED = 200 / 3.6;
const STILL = .7;          // 이보다 느리면 정지로 본다 (m/s)

export class Tracker {
  /** saved: 새로고침 뒤 이어가기 위한 이전 상태 */
  constructor(onMove, saved) {
    this.onMove = onMove;
    this.s = saved ?? { anchor: null, counted: null, speed: 0, bridged: 0 };
  }

  /** p: {lat, lon, acc, speed(m/s 또는 null), t(ms)} */
  fix(p) {
    const s = this.s;
    if (p.acc > MAX_ACC) return false;
    this.heardAt = p.t;
    if (!s.anchor) {
      s.anchor = p; s.counted ??= p.t; s.speed = p.speed ?? 0;
      return true;
    }
    const gap = (p.t - s.anchor.t) / 1000;
    if (gap <= 0) return false;
    const line = haversine(s.anchor, p);
    if (line / gap > MAX_SPEED) return false;
    const known = p.speed != null && !Number.isNaN(p.speed);
    let d;
    if (known && gap <= 5) {
      // 도플러 속도가 좌표 차이보다 정확하다
      d = p.speed < STILL ? 0 : (p.speed + (s.anchor.speed ?? p.speed)) / 2 * gap;
    } else if (line < Math.max(5, p.acc * .5)) {
      if (!known || p.speed >= STILL) return true; // 아직 흔들림과 구분되지 않는다
      d = 0;
    } else {
      d = line;
      if (gap > 15) s.bridged += line;             // 터널 등은 직선거리로 잇는다
    }
    s.speed = known ? p.speed : d / gap;
    s.anchor = p;
    this.emit(d, p.t);
    return true;
  }

  /** 1초마다 호출. 서 있을 때는 새 위치가 오지 않아도 시간을 흘려보낸다. */
  tick(now) {
    const s = this.s;
    if (s.counted == null || now - s.counted < 3000) return;
    const quiet = now - (s.anchor?.t ?? 0);
    if (s.speed * 3.6 < 5 || (quiet > 4000 && this.heardAt && now - this.heardAt < 3000)) {
      s.speed = 0;
      this.emit(0, now);
    }
  }

  emit(d, t) {
    const dt = Math.max(0, (t - this.s.counted) / 1000);
    this.s.counted = Math.max(t, this.s.counted);
    this.onMove({ d, dt, end: t });
  }
}
