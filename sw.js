// Service worker : garde l'app disponible hors ligne.
// Change VERSION à chaque mise à jour publiée (même numéro que VERSION_APP dans js/app.js).
const VERSION = 'epicerie-v0.16.1';
const FICHIERS = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/api.js', 'js/recherche.js', 'js/qrcode.js', 'js/android.js', 'js/prix.js', 'js/photo.js', 'js/recettes.js', 'js/recette-photo.js', 'js/dico.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

// N'efface QUE ses propres copies (epicerie-*) : le domaine est partagé avec Prix et Budget.
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(cles => Promise.all(cles.filter(k => k.startsWith('epicerie-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // serveur Google et images Flipp : direct
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(rep => {
    if (rep.ok) { const copie = rep.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); }
    return rep;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('./'))));
});
