// Service worker: lets the page be installed, and shows a phone notification when a push
// arrives. The push carries no text; the message below is fixed, so nothing private ever
// passes through the push service.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
self.addEventListener("push", (e) => {
  e.waitUntil(self.registration.showNotification("Quorumplane", { body: "Something needs you.", tag: "needs-you" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((cs) => cs[0] ? cs[0].focus() : self.clients.openWindow("./")));
});
