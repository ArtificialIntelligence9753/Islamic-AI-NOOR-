/* Noor service worker: network first (so updates always arrive), cached copy when offline. */
var CACHE = "noor-v1";
var SHELL = ["./", "./index.html", "./app.js", "./i18n.js", "./auth.js", "./admin.js", "./admin-nx.js", "./logger.js", "./firebase-config.js", "./manifest.webmanifest", "./icon-192.png"];
self.addEventListener("install", function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
  }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(fetch(r).then(function (res) {
    if (res && res.status === 200) {
      var cp = res.clone();
      caches.open(CACHE).then(function (c) { return c.put(r, cp); }).catch(function () {});
    }
    return res;
  }).catch(function () {
    return caches.match(r).then(function (m) { return m || caches.match("./index.html"); });
  }));
});
