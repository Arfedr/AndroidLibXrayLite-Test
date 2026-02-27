/**
 * Check if profile status means active access.
 * @param {string} value
 * @returns {boolean}
 */
export function isActiveStatus(value) {
  if (!value) {
    return false;
  }
  const normalized = String(value).toLowerCase();
  return ["active", "paid", "trial", "ok", "success"].some((token) =>
    normalized.includes(token)
  );
}

/**
 * Update days-left badge.
 * @param {string} expiresAt
 */
export function updateDaysLeft(expiresAt) {
  const el = document.querySelector("[data-days-left]");
  if (!el || !expiresAt) {
    return;
  }
  const now = new Date();
  const expires = new Date(expiresAt);
  const diff = expires - now;
  if (diff <= 0) {
    el.textContent = "ВСЕ СЕРВЕРА";
    return;
  }
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
  el.textContent = `${days} ДНЕЙ`;
}

/**
 * Update top status icon.
 * @param {object} ctx
 * @param {string} value
 */
export function updateStatusIcon(ctx, value) {
  const icon = ctx.elements.statusIcon;
  if (!icon) {
    return;
  }
  const active = isActiveStatus(value);
  icon.classList.toggle("is-active", active);
  icon.classList.toggle("is-inactive", !active);
  const iconEl = icon.querySelector(".svg-icon") || icon.querySelector("i");
  if (iconEl) {
    iconEl.className = active ? "svg-icon svg-icon--activity" : "svg-icon svg-icon--x";
  }
}

/**
 * Update profile status icon in profile card.
 * @param {object} ctx
 * @param {string} value
 */
export function updateProfileStatusIcon(ctx, value) {
  const icon = ctx.elements.statusIconProfile;
  if (!icon) {
    return;
  }
  const active = isActiveStatus(value);
  icon.classList.toggle("is-active", active);
  icon.classList.toggle("is-inactive", !active);
  const iconEl = icon.querySelector(".svg-icon") || icon.querySelector("i");
  if (iconEl) {
    iconEl.className = active ? "svg-icon svg-icon--activity" : "svg-icon svg-icon--x";
  }
}

/**
 * Set leading text node in container.
 * @param {HTMLElement|null} container
 * @param {string} text
 */
export function setLeadingText(container, text) {
  if (!container) {
    return;
  }
  const textNode = Array.from(container.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
  if (textNode) {
    textNode.textContent = text;
    return;
  }
  container.insertBefore(document.createTextNode(text), container.firstChild || null);
}

/**
 * Update access badges in profile sections.
 * @param {string} statusValue
 * @param {string} expiresText
 */
export function updateAccessBadges(statusValue, expiresText) {
  const active = isActiveStatus(statusValue);
  const expiresLabel = expiresText || "—";

  document.querySelectorAll(".profileExpires.statusBadge").forEach((badge) => {
    const expiresEl = badge.querySelector("[data-profile='expires']");
    badge.classList.toggle("is-inactive-access", !active);
    if (active) {
      setLeadingText(badge, "Доступ активен до ");
      if (expiresEl) {
        expiresEl.style.display = "";
        expiresEl.textContent = expiresLabel;
      }
    } else {
      setLeadingText(badge, "Доступ не активен");
      if (expiresEl) {
        expiresEl.style.display = "none";
      }
    }
  });

  document.querySelectorAll(".profileStatus .statusBadge").forEach((badge) => {
    const textWrap = badge.querySelector("span");
    const expiresEl = badge.querySelector("[data-profile='expires']");
    badge.classList.toggle("is-inactive-access", !active);
    if (!textWrap) {
      return;
    }
    if (active) {
      setLeadingText(textWrap, "Все сервера до ");
      if (expiresEl) {
        expiresEl.style.display = "";
        expiresEl.textContent = expiresLabel;
      }
    } else {
      setLeadingText(textWrap, "Доступ не активен");
      if (expiresEl) {
        expiresEl.style.display = "none";
      }
    }
  });
}
