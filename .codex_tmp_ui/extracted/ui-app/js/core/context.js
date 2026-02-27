import {
  HARD_CODED_SERVERS_TXT,
  INSTALL_PROMPT_COOLDOWN_MS,
  INSTALL_PROMPT_DISMISSED_AT_KEY,
} from "./constants.js";
import { getElements } from "./dom.js";

/**
 * Build a normalized app context from #zvo-data payload and DOM.
 * @returns {object | null}
 */
export function createContext() {
  const dataEl = document.getElementById("zvo-data");
  if (!dataEl) {
    return null;
  }

  let data = {};
  try {
    data = JSON.parse(dataEl.textContent || "{}");
  } catch (error) {
    console.error("Failed to parse fallback data", error);
    return null;
  }

  const availableApps = Array.isArray(data.apps)
    ? data.apps
    : (Array.isArray(data.instructions?.apps) ? data.instructions.apps : []);

  const runtimePlatform = resolveRuntimePlatform(data.platform);
  const runtimeUserId = resolveRuntimeUserId(data.userId);

  const assetsBaseUrl = String(data.assetsBaseUrl || "").replace(/\/+$/, "");
  const notificationsFeedUrl = resolveNotificationsFeedUrl(data.notificationsFeedUrl, runtimeUserId, runtimePlatform);
  const notificationsApiUrl = resolveNotificationsApiUrl(data.notificationsApiUrl, runtimeUserId, runtimePlatform);

  const tabletSplitMq = typeof window.matchMedia === "function"
    ? window.matchMedia("(min-width: 760px)")
    : null;

  const ctx = {
    data,
    dataEl,
    elements: getElements(),
    availableApps,
    serversUrl: typeof data.serversUrl === "string" ? data.serversUrl.trim() : "",
    hardcodedServersTxt: HARD_CODED_SERVERS_TXT,
    runtimePlatform,
    runtimeUserId,
    assetsBaseUrl,
    notificationsFeedUrl,
    notificationsApiUrl,
    tabletSplitMq,
    prefersReducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    hasGsap: typeof window.gsap !== "undefined",
    state: {
      appId: null,
      servers: [],
      serverUrl: null,
      assetsBaseUrl,
    },
    ui: {
      defaultLabel: "Подключиться",
      statusTimer: 0,
      profileEditStatusTimer: 0,
    },
    installPrompt: {
      deferredPrompt: null,
      inProgress: false,
      autoTimer: 0,
      interactionBound: false,
      cooldownMs: INSTALL_PROMPT_COOLDOWN_MS,
      dismissedAtKey: INSTALL_PROMPT_DISMISSED_AT_KEY,
    },
    paymentCaptcha: {
      token: "",
      issuedAt: 0,
      pending: null,
      siteKey: String(window.ZVO_TURNSTILE_SITE_KEY || "").trim(),
      action: "payment_create",
      ttlMs: 4 * 60 * 1000,
    },
  };

  return ctx;
}

/**
 * Resolve runtime platform value.
 * @param {string} rawPlatform
 * @returns {string}
 */
export function resolveRuntimePlatform(rawPlatform) {
  const value = String(rawPlatform || "").trim().toLowerCase();
  if (value === "vk" || value === "vkontakte") {
    return "vk";
  }
  if (value === "st" || value === "site") {
    return "st";
  }
  return "tg";
}

/**
 * Resolve runtime user id from payload/path/query.
 * @param {unknown} rawUserId
 * @returns {number | null}
 */
export function resolveRuntimeUserId(rawUserId) {
  const fromPayload = Number.parseInt(rawUserId, 10);
  if (Number.isFinite(fromPayload) && fromPayload > 0) {
    return fromPayload;
  }

  const pathMatch = window.location.pathname.match(/\/app\/(\d+)/);
  if (pathMatch) {
    const fromPath = Number.parseInt(pathMatch[1], 10);
    if (Number.isFinite(fromPath) && fromPath > 0) {
      return fromPath;
    }
  }

  const fromQuery = Number.parseInt(new URLSearchParams(window.location.search).get("user_id"), 10);
  if (Number.isFinite(fromQuery) && fromQuery > 0) {
    return fromQuery;
  }

  return null;
}

/**
 * Resolve notifications RSS url.
 * @param {string} rawUrl
 * @param {number | null} userId
 * @param {string} platform
 * @returns {string}
 */
export function resolveNotificationsFeedUrl(rawUrl, userId, platform) {
  const fromPayload = String(rawUrl || "").trim();
  if (fromPayload) {
    return fromPayload;
  }

  const base = "https://zvo-net.ru";
  const params = new URLSearchParams();
  if (userId) {
    params.set("user_id", String(userId));
  }
  if (platform) {
    params.set("platform", platform);
  }
  const query = params.toString();
  return query ? `${base}/api/notifications/rss.xml?${query}` : `${base}/api/notifications/rss.xml`;
}

/**
 * Resolve notifications API url.
 * @param {string} rawUrl
 * @param {number | null} userId
 * @param {string} platform
 * @returns {string}
 */
export function resolveNotificationsApiUrl(rawUrl, userId, platform) {
  const fromPayload = String(rawUrl || "").trim();
  if (fromPayload) {
    return fromPayload;
  }

  const base = "https://zvo-net.ru";
  const params = new URLSearchParams();
  if (userId) {
    params.set("user_id", String(userId));
  }
  if (platform) {
    params.set("platform", platform);
  }
  params.set("limit", "20");
  const query = params.toString();
  return query ? `${base}/api/notifications?${query}` : `${base}/api/notifications?limit=20`;
}
