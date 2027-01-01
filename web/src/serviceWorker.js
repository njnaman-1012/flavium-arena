// Keeps the app itself (not the festival data) on the phone, so it opens without internet.
// The two names below are filled in when the app is built (vite.config.ts).
const VERSION = '__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  // Everything or nothing: a half stored version is never used.
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(
    FILES.map((file) => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n !== VERSION).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// A new version waits until the person taps "reload": a form is never lost to an update.
self.addEventListener('message', (event) => {
  if (event.data === 'use the new version') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return; // Firebase and everything else goes straight to the network and is never stored
  }
  const file = event.request.mode === 'navigate' ? '/index.html' : url.pathname;
  event.respondWith(caches.open(VERSION)
    .then((cache) => cache.match(file))
    .then((stored) => stored || fetch(event.request)));
});
