/*
 * NumberLens offline shell.
 *
 * Makes "works with no signal" true for the app itself: once the page has
 * been opened one time, it loads again with no connection. On-device reads
 * then work offline too, because they never needed the network.
 * Only same-origin GET requests are handled; Firebase calls go straight out.
 */
const CACHE = 'numberlens-v3'

// Saved files are looked up by URL alone. Without ignoreVary, a script saved by one kind of
// request (no Origin header) is not found by another (a module script sends one), and the
// page comes up blank offline. Found by testing with the server switched off.
const ANY = { ignoreVary: true }
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The page tells us which files it loaded before we took control, so the
// very first visit is enough to work offline afterwards.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache' || !Array.isArray(event.data.urls)) return
  const urls = event.data.urls.filter((u) => typeof u === 'string' && new URL(u, self.location.origin).origin === self.location.origin)
  event.waitUntil(caches.open(CACHE).then((c) => Promise.all(urls.map((u) => c.add(u).catch(() => {})))))
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Pages: try the network for the newest version, fall back to the saved shell.
  if (req.mode === 'navigate') {
    event.respondWith(
      // no-cache: always ask the server whether the page changed, so a new release shows at once.
      fetch(req, { cache: 'no-cache' })
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/index.html', copy)); return res })
        .catch(() => caches.match('/index.html', ANY)),
    )
    return
  }

  // Built files have a hash in their name, so a saved copy is always the right one.
  event.respondWith(
    caches.match(req, ANY).then((hit) => hit ?? fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
      return res
    })),
  )
})
