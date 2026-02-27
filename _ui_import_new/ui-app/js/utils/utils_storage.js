/**
 * Read localStorage key with safety guards.
 * @param {string} key
 * @returns {string}
 */
export function readStorage(key) {
  try {
    return window.localStorage.getItem(key) || "";
  } catch (_) {
    return "";
  }
}

/**
 * Write localStorage key with safety guards.
 * @param {string} key
 * @param {string} value
 */
export function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, String(value || ""));
  } catch (_) {
    // no-op
  }
}

/**
 * Remove localStorage key with safety guards.
 * @param {string} key
 */
export function removeStorage(key) {
  try {
    window.localStorage.removeItem(key);
  } catch (_) {
    // no-op
  }
}
