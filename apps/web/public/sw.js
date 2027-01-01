// Minimal service worker: shows phone notifications (gym notices sent by the API, even when
// the website is closed, and meal/water reminders) and opens the right page on a tap.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // not ours: still show something, browsers require a visible notification
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'RV Fitness', {
      body: data.body || 'You have a new notice from the gym.',
      icon: '/logo-192.png',
      badge: '/favicon.png',
      tag: data.tag,
      vibrate: [200, 100, 200],
      data: { url: data.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const wanted = event.notification.data && event.notification.data.url;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      if (!wanted) {
        const open = clients.find((c) => c.url.includes('/portal'));
        return open ? open.focus() : self.clients.openWindow('/portal/dashboard');
      }
      const url = new URL(wanted, self.location.origin);
      if (url.origin !== self.location.origin) return undefined;
      const open = clients.find((c) => c.url === url.href);
      return open ? open.focus() : self.clients.openWindow(url.href);
    }),
  );
});
