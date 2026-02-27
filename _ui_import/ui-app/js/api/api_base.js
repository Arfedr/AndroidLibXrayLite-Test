import { ACTION_ENDPOINTS } from "../core/constants.js";

/**
 * Build common payload used for action endpoints.
 * @param {object} ctx
 * @returns {object}
 */
export function baseActionPayload(ctx) {
  return {
    userId: ctx.runtimeUserId,
    platform: ctx.runtimePlatform,
    appId: ctx.state.appId,
    ts: Date.now(),
  };
}

/**
 * Resolve endpoint by action key.
 * @param {string} action
 * @returns {string}
 */
export function actionEndpoint(action) {
  return ACTION_ENDPOINTS[String(action || "")] || "";
}
