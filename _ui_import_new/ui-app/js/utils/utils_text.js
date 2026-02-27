/**
 * Safely set text on an element or NodeList.
 * @param {Element|NodeList|null} el
 * @param {string} value
 */
export function setText(el, value) {
  if (!el) {
    return;
  }
  if (el instanceof NodeList) {
    el.forEach((node) => {
      node.textContent = value || "—";
    });
    return;
  }
  el.textContent = value || "—";
}

/**
 * Format date-like value as DD-MM-YYYY.
 * @param {string|Date|null|undefined} value
 * @returns {string}
 */
export function formatDate(value) {
  if (!value) {
    return "—";
  }
  const text = String(value);
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) {
    return text;
  }
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear());
  return `${day}-${month}-${year}`;
}

/**
 * Extract initials from a display name.
 * @param {string} name
 * @returns {string}
 */
export function getInitials(name) {
  if (!name) {
    return "?";
  }
  const parts = String(name).trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return String(name).substring(0, 2).toUpperCase();
}
