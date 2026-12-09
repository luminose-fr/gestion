/*
 * Le service worker de la console (SPEC §14.6.9) : il ne fait que deux choses.
 *
 *   - afficher une alerte reçue par notification web — un titre, une phrase,
 *     jamais de donnée de santé (le Worker les compose ainsi) ;
 *   - ouvrir la console au bon endroit quand on la touche.
 *
 * AUCUN cache, aucune interception de requête : la console reste servie comme
 * avant, et une version publiée n'attend pas qu'un ancien worker la libère.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let n = { titre: 'Luminose', texte: '', lien: '/' };
  try { n = { ...n, ...e.data.json() }; } catch { /* une charge illisible : le titre seul */ }
  e.waitUntil(self.registration.showNotification(n.titre, {
    body: n.texte,
    icon: '/icone-192.png',
    badge: '/icone-192.png',
    data: { lien: n.lien },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const lien = new URL(e.notification.data?.lien || '/', self.location.origin);
  // Seulement la console : un lien d'ailleurs ouvre l'accueil.
  const cible = lien.origin === self.location.origin ? lien.href : self.location.origin + '/';
  e.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const f of fenetres) {
      if (new URL(f.url).origin === self.location.origin && 'focus' in f) {
        await f.focus();
        if ('navigate' in f) await f.navigate(cible);
        return;
      }
    }
    await self.clients.openWindow(cible);
  })());
});
