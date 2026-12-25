// 새 버전을 먼저 받고, 신호가 없을 때만 저장본을 쓴다.
// GitHub Pages는 파일을 10분간 브라우저에 남기므로, 옛 파일이 섞이지 않게 매번 서버에 확인한다
const CACHE = 'taxi-v8';
const FILES = ['./', 'style.css', 'js/theme.js', 'js/app.js', 'js/rates.js', 'js/meter.js', 'js/gps.js', 'js/toll.js', 'js/map.js', 'js/glide.js', 'js/snap.js', 'js/nav.js', 'js/demo.js', 'js/tolls.json', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // 지도 조각과 목적지 검색·길찾기 응답은 저장하지 않는다
  if (!/^(unpkg\.com|fonts\.(googleapis|gstatic)\.com)$/.test(new URL(e.request.url).host) && new URL(e.request.url).origin !== location.origin) return;
  const own = new URL(e.request.url).origin === location.origin;
  e.respondWith(fetch(e.request, own ? { cache: 'no-cache' } : {}).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
