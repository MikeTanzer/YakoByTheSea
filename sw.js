/* Yako by the Sea — service worker (offline + installable PWA) */
const CORE = 'yako-core-v194';    // versioned: bumped whenever the code/art below changes
const MEDIA = 'yako-media';      // persistent: clips + scene stills cached as played (survives version bumps)
// Retired: fonts are self-hosted and precached in CORE. The name is kept ONLY so the
// activate handler below keeps deleting the old cache on clients that still carry it.
const FONTS = 'yako-fonts';
// The MEDIA cache is deliberately NEVER wiped on a version bump, and clip URLs carry no
// query, so a device that already played a line kept the OLD recording forever -- a
// re-recorded clip could never reach it. Bump VOICE_V whenever any clip under /voice/ is
// re-recorded: activate() then drops the cached voice entries ONCE and they refetch on
// next play. Scenes and other media are untouched.
const VOICE_V = 2;
const VOICE_TAG = './__voice_version';
const CORE_ASSETS = [
  './',
  './index.html',
  './keyboard-fun.html',
  './privacy.html',
  './terms.html',
  './manifest.webmanifest',
  './favicon.ico',
  './favicon-16.png',
  './favicon-32.png',
  './favicon-48.png',
  './favicon-180.png',
  './js/i18n.js',
  './js/audio.js',
  './js/cloud.js',
  './js/ranch.js',
  './data/firebase.js',
  './data/lessons.js',
  './data/vocab.js',
  './data/music.js',
  './data/stories.js',
  './data/scene-views.js',
  './data/sentences.js',
  './data/reel.js',
  './data/strings.en.js',
  './data/strings.fr.js',
  './data/strings.es.js',
  './data/strings.he.js',
  './data/strings.tl.js',
  './data/strings.zh.js',
  './background.jpg',
  './gameui.png',
  './freepanel.png',
  './yako.png',
  './yako_cheer.png',
  './ui/yako_wave2.png',
  './ui/yako_dog.png',
  './ui/yako_poses.png',
  './ui/icon_play.png',
  './ui/icon_explore.png',
  './ui/icon_watch.png',
  './ui/favicon.png',
  './ui/icon-192.png',
  './ui/icon-512.png',
  './ui/icon-maskable-512.png',
  // Self-hosted webfonts — first-party since the Google Fonts <link> was removed,
  // so they belong in CORE rather than the old persistent FONTS cache.
  './fonts/Baloo2-500-latin-ext.woff2',
  './fonts/Baloo2-500-latin.woff2',
  './fonts/Baloo2-600-latin-ext.woff2',
  './fonts/Baloo2-600-latin.woff2',
  './fonts/Baloo2-700-latin-ext.woff2',
  './fonts/Baloo2-700-latin.woff2',
  './fonts/Baloo2-800-latin-ext.woff2',
  './fonts/Baloo2-800-latin.woff2',
  './fonts/Fredoka-500-hebrew.woff2',
  './fonts/Fredoka-500-latin-ext.woff2',
  './fonts/Fredoka-500-latin.woff2',
  './fonts/Fredoka-600-hebrew.woff2',
  './fonts/Fredoka-600-latin-ext.woff2',
  './fonts/Fredoka-600-latin.woff2',
  './fonts/Fredoka-700-hebrew.woff2',
  './fonts/Fredoka-700-latin-ext.woff2',
  './fonts/Fredoka-700-latin.woff2'
];
// Painted scene stills + the piper are small; precache them so backgrounds show
// OFFLINE even before the (large, runtime-cached) looping videos are downloaded.
const MEDIA_PRECACHE = [
  './scenes/mission.png', './scenes/bigsur.png', './scenes/carmelvalley.png',
  './scenes/pebble.png', './scenes/pacificgrove.png', './scenes/montereybay.png',
  './scenes/piper.png',
  './scenes/music_clubhouse.jpg', './scenes/music_seawall.jpg', './scenes/music_point.jpg',
  './scenes/music_cypress.jpg', './scenes/music_green.jpg',
  './scenes/thumbs/mission.jpg', './scenes/thumbs/bigsur.jpg', './scenes/thumbs/carmelvalley.jpg',
  './scenes/thumbs/pebble.jpg', './scenes/thumbs/pacificgrove.jpg', './scenes/thumbs/montereybay.jpg',
  './scenes/mission_ranch_field.jpg',
  './decor/frame1.png', './decor/frame2.png', './decor/frame3.png', './decor/frame4.png'
];

// Add a list one-by-one so a single missing/renamed OPTIONAL file can't fail install.
function addAllSafe(cacheName, urls) {
  return caches.open(cacheName).then((c) =>
    Promise.all(urls.map((u) => c.add(u).catch(() => {})))
  );
}

// The files without which the app cannot boot at all. These are added ATOMICALLY: if any
// one of them fails (a flaky connection mid-install), install REJECTS, the new worker
// never activates, and activate() therefore never deletes the previous, complete cache.
// Swallowing these failures the way the optional art does is what could leave a device
// with a half-filled new cache and no old one to fall back on -- i.e. no offline at all.
const ESSENTIAL = CORE_ASSETS.filter((u) =>
  u === './' || /\.(html)$/.test(u) || u.startsWith('./js/') || u.startsWith('./data/'));
const OPTIONAL = CORE_ASSETS.filter((u) => ESSENTIAL.indexOf(u) < 0);

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CORE)
      .then((c) => c.addAll(ESSENTIAL))          // atomic: rejects install on any failure
      .then(() => Promise.all([addAllSafe(CORE, OPTIONAL), addAllSafe(MEDIA, MEDIA_PRECACHE)]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // drop stale CORE versions; keep the persistent MEDIA + FONTS caches
      .then((keys) => Promise.all(keys.filter((k) => k !== CORE && k !== MEDIA).map((k) => caches.delete(k))))
      // the scene loop videos were re-rendered (same filenames) — purge the old
      // copies from the persistent MEDIA cache so returning users refetch them once
      .then(() => caches.open(MEDIA).then((c) => c.keys().then((reqs) =>
        Promise.all(reqs.filter((r) => /\/scenes\/.*\.mp4$/i.test(new URL(r.url).pathname)).map((r) => c.delete(r))))))
      // voice clips: purge once per VOICE_V bump so re-recorded lines actually arrive
      .then(() => caches.open(MEDIA).then((c) =>
        c.match(VOICE_TAG)
          .then((tag) => (tag ? tag.text() : '0'))
          .then((seen) => {
            if (seen === String(VOICE_V)) return;
            return c.keys()
              .then((reqs) => Promise.all(reqs
                .filter((r) => new URL(r.url).pathname.includes('/voice/'))
                .map((r) => c.delete(r))))
              .then(() => c.put(VOICE_TAG, new Response(String(VOICE_V))));
          })
          .catch(() => {})))
      .then(() => self.clients.claim())
  );
});

// A clip/scene is immutable once recorded — cache-first, kept in the persistent MEDIA cache.
const isMedia = (url) => url.origin === location.origin &&
  (url.pathname.includes('/voice/') ||
   (/\.png$/i.test(url.pathname) && (url.pathname.includes('/objects/') || url.pathname.includes('/decor/'))) ||
   (/\.(mp3|jpg|jpeg|png|mp4)$/i.test(url.pathname) && url.pathname.includes('/scenes/')));

// Cache-first helper for immutable, persistent assets (media, fonts).
function cacheFirst(cacheName, req) {
  return caches.open(cacheName).then((c) => c.match(req).then((hit) =>
    hit || fetch(req).then((res) => {
      if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
      return res;
    }).catch(() => hit)
  ));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Recorded voice clips + painted scene stills: cache-first so replays work OFFLINE.
  // Stored full (played start-to-finish, never range-seeked).
  if (isMedia(url) && !req.headers.has('range')) {
    e.respondWith(cacheFirst(MEDIA, req));
    return;
  }

  // Looping background videos + any ranged request: never intercept, let the
  // range-capable server stream them (video seeking / the ping-pong loop).
  if (req.headers.has('range') || req.destination === 'video' || req.destination === 'audio') return;

  // Runtime caching is limited to our own origin plus the Firebase SDK scripts.
  // Never cache other cross-origin traffic (e.g. Firestore/auth API responses —
  // they carry per-user data and must not be replayed stale from Cache Storage).
  const cacheable = url.origin === location.origin ||
    (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/'));
  if (!cacheable) return;   // let the network handle it untouched

  // Everything else (html/js/data/art): network-first when online, core cache when offline.
  // Two things matter here beyond plain network-first:
  //  * ignoreSearch on the cache lookup. The home icons are requested as
  //    ui/icon_play.png?v=1 but precached bare, and a Cache match is keyed on the FULL
  //    url including the query -- so offline they never matched and the home screen lost
  //    its icons. ignoreSearch makes a cache-busting query fall back to the cached copy.
  //  * a timeout. A flaky connection (a phone with one bar) leaves fetch() hanging for
  //    the OS timeout -- tens of seconds of blank screen -- even though a perfectly good
  //    cached copy was sitting there. Serve the cache after 3.5s and let the network
  //    update it in the background.
  const fromCache = () => caches.match(req, { ignoreSearch: true }).then((h) =>
    h || (req.mode === 'navigate' ? caches.match('./keyboard-fun.html') : undefined));
  e.respondWith(new Promise((resolve) => {
    let settled = false;
    const done = (r) => { if (!settled && r) { settled = true; resolve(r); } };
    const slow = setTimeout(() => { fromCache().then(done); }, 3500);
    fetch(req).then((res) => {
      clearTimeout(slow);
      if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
        const copy = res.clone();
        caches.open(CORE).then((c) => c.put(req, copy));
      }
      if (!settled) { settled = true; resolve(res); }
    }).catch(() => {
      clearTimeout(slow);
      fromCache().then((h) => { if (!settled) { settled = true; resolve(h); } });
    });
  }));
});
