import { actionEndpoint, baseActionPayload } from "./api_base.js";

/**
 * Fire-and-forget POST request.
 * @param {string} url
 * @param {object} payload
 * @returns {Promise<void>}
 */
export async function fireAndForget(url, payload) {
  if (!url) {
    return;
  }
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
      keepalive: true,
    });
  } catch (_) {
    // no-op
  }
}

/**
 * Send telemetry/action event using endpoint map.
 * @param {object} ctx
 * @param {string} action
 * @param {object} payload
 */
export function reportAction(ctx, action, payload = {}) {
  const endpoint = actionEndpoint(action);
  if (!endpoint) {
    return;
  }
  void fireAndForget(endpoint, {
    action,
    ...payload,
    ...baseActionPayload(ctx),
  });
}
