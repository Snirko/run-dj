// Keeps the page itself available with no connection. Songs live in IndexedDB; /api is never cached.
const CACHE = 'run-dj-1', SHELL = ['./', 'app.js', 'local.js', 'bpm.js', 'icon.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('run-dj-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const shell = new Set(SHELL.map(p => new URL(p, self.registration.scope).href));
self.addEventListener('fetch', e => {
  const url = e.request.url.split(/[?#]/)[0];
  if (e.request.method !== 'GET' || !shell.has(url)) return;
  // answer from the cache at once, then refresh it for the next visit
  const fresh = fetch(e.request, { cache: 'no-cache' }).then(async r => { if (r.ok) await (await caches.open(CACHE)).put(url, r.clone()); return r; });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.match(url).then(hit => hit || fresh));
});
