/* RESTO FLOW demo — service worker for Web Push */
self.addEventListener("install", function () {
  self.skipWaiting();
});
self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("push", function (event) {
  var data = { title: "RESTO FLOW", body: "", url: "/resto.html" };
  try {
    if (event.data) data = Object.assign(data, event.data.json());
  } catch (e) { /* plain text fallback ignored */ }
  event.waitUntil(
    self.registration.showNotification(data.title || "RESTO FLOW", {
      body: data.body || "",
      icon: data.icon || "/favicon.svg",
      badge: data.badge || "/favicon.svg",
      tag: data.tag || undefined,
      data: { url: data.url || "/resto.html" },
    })
  );
});
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || "/resto.html";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (wins) {
      for (var i = 0; i < wins.length; i++) {
        if ("focus" in wins[i]) {
          wins[i].navigate(url).catch(function () {});
          return wins[i].focus();
        }
      }
      return clients.openWindow(url);
    })
  );
});
