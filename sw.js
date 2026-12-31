const CACHE_NAME = 'shrine-ramen-log-v5';
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css?v=2.3.0',
  './js/drive.js?v=2.3.0',
  './js/map-engine.js?v=2.3.0',
  './js/app.js?v=2.3.0',
  './manifest.webmanifest',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Google API / Google Maps / Places / 国土地理院 / 地図タイル等の外部オリジンは一切キャッシュしない
  if (url.origin !== self.location.origin) {
    return;
  }

  // Network-First: オンライン時は常に最新アプリを取得し、オフライン時のみキャッシュを使用
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
