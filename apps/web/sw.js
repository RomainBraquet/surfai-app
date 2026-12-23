// SurfAI : l'app s'ouvre même sans réseau. Le réseau passe toujours en premier, la copie gardée ne sert qu'en secours.
const CACHE = 'surfai-v3';
const COQUE = ['./', 'index.html', 'v4.js', 'share-cards.js', 'v4-screens.js', 'v4-spots.js', 'v4-affluence.js', 'v4-voyage.js', 'v4-auth.js', 'manifest.json', 'icons/icon-192.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(COQUE)).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  // Seuls les fichiers de l'app sont gardés : jamais les données (prévisions, sessions, affluence).
  const outils = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'].indexOf(u.hostname) >= 0;   // bibliothèque et police
  if (r.method !== 'GET' || (u.origin !== self.location.origin && !outils)) return;
  e.respondWith(
    fetch(r).then(rep => { if (rep.ok || rep.type === 'opaque') { const copie = rep.clone(); caches.open(CACHE).then(c => c.put(r, copie)); } return rep; })
      .catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || (r.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
