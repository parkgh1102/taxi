// 첫 화면이 번쩍이지 않도록 head에서 바로 실행하는 일반 스크립트.
// 자동일 때는 해가 진 뒤부터 뜨기 전까지 어둡게 한다 (한국 중부 기준, 오차 약 15분).
globalThis.taxiTheme = {
  // 그날의 해 뜨고 지는 시각 [시, 시] (한국시간)
  sun(ms) {
    const k = new Date(ms + 9 * 3600e3), day = (Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - Date.UTC(k.getUTCFullYear(), 0, 0)) / 864e5;
    const rad = Math.PI / 180, lat = 36.5 * rad, turn = 2 * Math.PI / 365;
    const tilt = -23.44 * rad * Math.cos(turn * (day + 10)), b = turn * (day - 81);
    const noon = 12 + (135 - 127.8) / 15 - (9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)) / 60;
    const half = Math.acos((Math.sin(-.833 * rad) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt))) / rad / 15;
    return [noon - half, noon + half];
  },
  isDark(mode, ms) {
    if (mode === 'day' || mode === 'night') return mode === 'night';
    const h = (ms / 3600e3 + 9) % 24, [rise, set] = this.sun(ms);
    return h < rise || h >= set;
  },
  apply(mode) {
    const dark = this.isDark(mode, Date.now());
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name=theme-color]').content = dark ? '#0a1310' : '#00714e';
  },
};
if (globalThis.document) {
  let mode;
  try { mode = JSON.parse(localStorage.getItem('taxi.set'))?.theme; } catch { /* 저장소를 못 쓰면 자동 */ }
  taxiTheme.apply(mode);
}
