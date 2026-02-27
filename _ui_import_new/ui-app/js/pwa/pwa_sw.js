/**
 * Register PWA service worker for app scope.
 * @param {object} ctx
 */
export function registerPwaServiceWorker(ctx) {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/pwa-sw.js", { scope: "/app/" }).catch((error) => {
      console.warn("Service worker registration failed", error);
    });
  });
}
