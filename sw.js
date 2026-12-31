// Service worker for "Ate Nina": seamless auto-updates + Web Push notifications.
const SW_VERSION = 'v20261231-workouts';
const CACHE_NAME = 'nina-glow-shell-' + SW_VERSION;
const TAILWIND_CDN_URL = 'https://cdn.tailwindcss.com';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './favicon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all([
        cache.addAll(SHELL_ASSETS).catch(() => {}),
        fetch(new Request(TAILWIND_CDN_URL, { mode: 'no-cors' }))
          .then((res) => { if (res && (res.ok || res.type === 'opaque')) return cache.put(TAILWIND_CDN_URL, res); })
          .catch(() => {}),
      ]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('nina-glow-shell-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never cache cross-origin API calls (/app/bundle, /auth/*, /state/*, /admin/*, etc.)
  if (url.origin === 'https://cdn.tailwindcss.com') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(TAILWIND_CDN_URL).then((cached) => {
          const net = fetch(new Request(req.url, { mode: 'no-cors' }))
            .then((res) => {
              if (res && (res.ok || res.type === 'opaque')) cache.put(TAILWIND_CDN_URL, res.clone()).catch(() => {});
              return res;
            })
            .catch(() => cached);
          return cached || net;
        })
      )
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  const isNav = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  const isStaticAsset = /\.(webmanifest|png|webp|jpg|jpeg|svg|ico)$/i.test(url.pathname);
  if (!isNav && !isStaticAsset) return;

  // Network-first: always pull fresh deployed updates when online; fall back to cache offline.
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || (isNav ? caches.match('./index.html') : undefined))),
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json() || {};
    } catch (e) {
      data = { body: event.data.text() };
    }
  }
  const title = data.title || 'Ate Nina';
  const options = {
    body: data.body || '',
    icon: './icon-192.png',
    badge: './favicon.png',
    tag: data.tag || 'nina-glow',
    data: { url: data.url || './', kind: data.kind || '', itemId: data.itemId || '', title: title, body: data.body || '' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const nd = event.notification.data || {};
  const target = new URL(nd.url || './', self.registration.scope).href;
  const info = { type: 'NOTIF_CLICK', kind: nd.kind || '', itemId: nd.itemId || '', title: nd.title || event.notification.title || '', body: nd.body || event.notification.body || '' };
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          // App already open: focus it and tell it which notification was tapped.
          try { client.postMessage(info); } catch (e) {}
          return client.focus();
        }
      }
      // Cold launch (common on iPhone): open the app with the notification details in the URL.
      if (self.clients.openWindow) return self.clients.openWindow(target);
    }),
  );
});
