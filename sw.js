/* Kip service worker: the app shell works offline; index.html and config.js come from the network first,
   so a new release shows up on the next open. Bump KIP_CONFIG.VERSION in config.js with every release:
   this file reads it, so the cache name changes and old files are dropped. */
importScripts('config.js');
var CACHE = 'kip-' + (self.KIP_CONFIG ? self.KIP_CONFIG.VERSION : 'dev');
var SHELL = ['./', 'index.html', 'styles.css', 'config.js', 'engine.js', 'model.js', 'sync.js', 'app.js',
  'manifest.webmanifest', 'fonts/nunito.woff2', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('kip-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // CloudKit and its API calls always go to the network
  // Network first for every file of Kip's own (checked against the server, never a stale browser copy),
  // so a new release is used on the next open; the saved copy is only for when there is no connection.
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req).then(function (hit) { return hit || caches.match('index.html'); });
  }));
});
