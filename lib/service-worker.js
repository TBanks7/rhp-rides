/**
 * Runs in the background on a phone, even when the app is closed. It shows a
 * notification and opens the right page when one is tapped.
 *
 * It never keeps a copy of any page, because pages hold personal details.
 */

self.addEventListener("push", (event) => {
  // Something must always be shown. Phones stop notifications for apps that
  // receive a message and stay silent.
  let notice = {
    title: "RHP Rides",
    body: "Something has changed. Tap to see.",
    navigate: "/",
  };
  try {
    notice = { ...notice, ...event.data.json().notification };
  } catch {
    // An empty or unreadable message still gets the words above.
  }
  event.waitUntil(
    self.registration.showNotification(notice.title, {
      body: notice.body,
      icon: "/icon-192.png",
      badge: "/badge.png",
      data: notice.navigate,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever a page of this app.
  const page = new URL(event.notification.data, self.location.origin);
  const isOurs = page.origin === self.location.origin;
  // A new window, so that nobody loses a form they were filling in.
  event.waitUntil(self.clients.openWindow(isOurs ? page.href : "/"));
});
