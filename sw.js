// 인터넷이 있으면 최신 앱을, 없으면 저장해 둔 앱을 연다
const FILES = [".", "style.css", "app.js", "sync.js", "bible.js", "quotes.js", "manifest.webmanifest", "icon-192.png"];

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(caches.open("app").then(c => c.addAll(FILES)));
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request.url, { cache: "no-cache" }).then(r => {
    if (r.ok) {
      const copy = r.clone();
      e.waitUntil(caches.open("app").then(c => c.put(e.request.url, copy)));
    }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
