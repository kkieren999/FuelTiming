// Push only. Always let the browser request fresh prices from the application.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function validTarget(data) {
  return (
    typeof data?.station === "string" &&
    /^\d{1,15}$/.test(data.station) &&
    (data.grade === "E10" || data.grade === "U91")
  );
}

self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data?.json();
  } catch {
    // Keep the notification visible without guessing at a price or action.
  }
  const fresh = message?.expiresAt === undefined || (Number.isSafeInteger(message.expiresAt) && Date.now() < message.expiresAt);
  const valid =
    fresh && validTarget(message) &&
    [message.title, message.body, message.tag].every(
      (value) => typeof value === "string" && value.trim().length > 0,
    );
  event.waitUntil(
    self.registration.showNotification(valid ? message.title : "FuelTiming", {
      body: valid ? message.body : "Open FuelTiming to check your alerts.",
      icon: "/icon-192.png",
      tag: valid ? message.tag : "fueltiming",
      data: valid ? { station: message.station, grade: message.grade } : null,
    }),
  );
});

async function showPrices(data) {
  // Revalidate stored notification data as well. Never follow a supplied URL.
  const target = new URL("/prices", self.location.origin);
  if (validTarget(data)) {
    target.searchParams.set("station", data.station);
    target.searchParams.set("grade", data.grade);
  }
  try {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing =
      windows.find((client) => client.url === target.href) ??
      windows.find((client) => {
        const url = new URL(client.url);
        return url.origin === target.origin && url.pathname === target.pathname;
      });
    if (existing) {
      const board = existing.url === target.href ? existing : await existing.navigate(target.href);
      if (board) return await board.focus();
    }
  } catch {
    // A previously open tab may have closed while the notification was tapped.
  }
  return self.clients.openWindow(target.href);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(showPrices(event.notification.data));
});
