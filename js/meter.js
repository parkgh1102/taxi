// 요금 계산 엔진. 화면이나 GPS를 모르는 순수 계산만 담는다.
const HOUR = 3600e3;

/** 한국시간 기준 심야할증률. 기기 시간대와 무관하다. */
export function nightRate(rate, ms) {
  const h = ((ms + 9 * HOUR) % (24 * HOUR)) / HOUR;
  for (const [a, b, r] of rate.night) if (a < b ? h >= a && h < b : h >= a || h < b) return r;
  return 0;
}

/** 지금 적용할 할증률 합계 */
export function surcharge(rate, ms, { out = false, extra = 0, dist = 0 } = {}) {
  const n = nightRate(rate, ms);
  const o = out ? rate.out : 0;
  let s = n && o ? rate.both?.[n] ?? n + o : n + o;
  if (rate.far && dist > rate.far[0]) s += rate.far[1];
  return s + extra;
}

export function startRide(rate, ms, { extra = 0 } = {}) {
  const sur = nightRate(rate, ms) + extra; // 시계외는 경계를 넘은 뒤부터라 기본요금에는 붙지 않는다
  return { start: ms, dist: 0, slowSec: 0, units: 0, ticks: 0, plain: rate.base, sur: rate.base * sur };
}

const baseUnits = rate => rate.baseDist / rate.perM;

/**
 * d(m)만큼 dt(초) 동안 움직인 구간을 더한다. end는 구간이 끝난 시각.
 * 거리와 시간을 한 누산기에 모아, 기본거리를 넘긴 뒤 한 단위가 찰 때마다 그 순간의 할증률로 올린다.
 */
export function advance(ride, rate, { d, dt, end, out = false, extra = 0 }) {
  const n = Math.max(1, Math.ceil(dt / 10)); // 긴 구간은 쪼개서 할증 시간대 경계를 지킨다
  const slow = dt > 0 && d / dt * 3.6 < rate.slow;
  for (let i = 1; i <= n; i++) {
    const t = end - (n - i) * dt / n * 1000;
    ride.dist += d / n;
    if (slow) ride.slowSec += dt / n;
    const byDist = d / n / rate.perM, byTime = dt / n / rate.perS;
    ride.units += rate.mode === 'full' ? byDist + byTime
      : rate.mode === 'dist' ? byDist
      : rate.mode === 'alt' ? (slow ? byTime : byDist)
      : byDist + (slow ? byTime : 0);
    const due = Math.floor(ride.units - baseUnits(rate) + 1e-9);
    if (due > ride.ticks) {
      const won = (due - ride.ticks) * rate.step;
      ride.plain += won;
      ride.sur += won * surcharge(rate, t, { out, extra, dist: ride.dist });
      ride.ticks = due;
    }
  }
  return ride;
}

/** 다음 요금이 오를 때까지의 진행률 0~1 */
export function progress(ride, rate) {
  const b = baseUnits(rate);
  return Math.min(1, Math.max(0, ride.ticks ? ride.units - b - ride.ticks : ride.units / (b + 1)));
}

export function bill(ride, rate, { tolls = 0, call = 0, surge = 1 } = {}) {
  const raw = (ride.plain + ride.sur) * surge;
  const meter = Math.round(raw / rate.round + 1e-9) * rate.round;
  return { plain: ride.plain, extra: meter - ride.plain, meter, tolls, call, total: meter + tolls + call };
}
