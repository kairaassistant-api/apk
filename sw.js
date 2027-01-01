/* Kaira v14 kill-switch service worker (?v14)
   Purano cached index.html (black screen) atke thakle ei SW update hoye
   sob cache delete + nijeke unregister kore client fresh reload korbe.
   Erpor kono SW thakbe na, page sobsomoy network theke asbe. */
self.addEventListener('install', function (e) {
  self.skipWaiting();
});
self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    try {
      var keys = await caches.keys();
      await Promise.all(keys.map(function (k) { return caches.delete(k); }));
    } catch (err) {}
    try { await self.registration.unregister(); } catch (err) {}
    try {
      var clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      await Promise.all(clients.map(function (client) {
        try {
          var u = new URL(client.url);
          if (u.searchParams.get('v') !== '14') {
            u.searchParams.set('v', '14');
            return client.navigate(u.toString());
          }
          return client.navigate(client.url);
        } catch (err) { return null; }
      }));
    } catch (err) {}
  })());
});
/* Cache kokhono na: sob request soja network-e */
self.addEventListener('fetch', function (e) {
  e.respondWith(fetch(e.request));
});
