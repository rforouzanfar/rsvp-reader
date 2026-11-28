/*
 * Offline support for the hosted web app (not used inside the native apps).
 * The build fills in the cache version and the list of files; see vite.config.ts.
 */
const CACHE = 'rsvp-reader-__VERSION__';
const PRECACHE = __PRECACHE__;
// Hosts often send `Vary: Origin`, and Vite loads scripts in CORS mode, so a
// strict match would miss. Cached files are immutable, so ignoring Vary is safe.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rsvp-reader-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // Network first so a new release shows up on the next visit; the cached
    // app shell keeps it working offline.
    event.respondWith(fetch(request).catch(() => caches.match('./', MATCH).then((res) => res || caches.match(request, MATCH))));
    return;
  }

  // Build assets have content hashes in their file names, so cache-first is safe.
  event.respondWith(caches.match(request, MATCH).then((cached) => cached || fetch(request)));
});
