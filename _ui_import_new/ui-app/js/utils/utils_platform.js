/**
 * Detect current device platform.
 * @returns {string}
 */
export function detectPlatform() {
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
    return "ios";
  }
  if (/Macintosh|Mac OS X/.test(ua)) {
    return "macos";
  }
  if (/Android/.test(ua)) {
    return "android";
  }
  if (/Linux/.test(ua)) {
    return "linux";
  }
  if (/Windows/.test(ua)) {
    return "windows";
  }
  return "windows";
}

/**
 * Check if app runs in standalone/PWA mode.
 * @returns {boolean}
 */
export function isStandaloneMode() {
  const standaloneByMedia =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const standaloneByNavigator = window.navigator && window.navigator.standalone === true;
  return Boolean(standaloneByMedia || standaloneByNavigator);
}
