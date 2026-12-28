// Service worker služi samo za push obaveštenja; ništa ne kešira, pa ne može
// da prikaže zastarelu verziju aplikacije.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Neispravan sadržaj: ispod se svejedno prikazuje opšte obaveštenje, jer
    // iOS ukida dozvolu ako push stigne a ništa se ne prikaže
  }

  event.waitUntil(
    self.registration.showNotification(data.title || "CR HUB", {
      body: data.body || "",
      icon: "/android-chrome-192x192.png",
      tag: data.tag || undefined,
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const url = new URL(
    event.notification.data?.url || "/",
    self.location.origin,
  );
  if (url.origin !== self.location.origin) return;

  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window" });
      if (open) {
        try {
          await open.focus();
          await open.navigate(url.href);
          return;
        } catch {
          // Prozor se u međuvremenu zatvorio — otvara se nov
        }
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
