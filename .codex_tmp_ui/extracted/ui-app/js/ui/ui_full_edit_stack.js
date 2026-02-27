import { createEditStacks } from "./ui_edit_stacks_shared.js";

let stacksCache = null;

/**
 * Ensure edit stack controllers are created once.
 * @param {object} ctx
 * @param {object} deps
 * @returns {object}
 */
export function ensureEditStacks(ctx, deps = {}) {
  if (!stacksCache) {
    stacksCache = createEditStacks(ctx, deps);
  }
  return stacksCache;
}

/**
 * Setup full edit stack.
 * @param {object} ctx
 * @param {object} deps
 * @returns {object}
 */
export function setupFullEditStack(ctx, deps = {}) {
  const stacks = ensureEditStacks(ctx, deps);
  stacks.resetFullPanelsToDefault();
  stacks.FullEditStack.setup();
  return stacks.FullEditStack;
}

/**
 * Reset desktop full panels to defaults.
 */
export function resetFullPanelsToDefault() {
  stacksCache?.resetFullPanelsToDefault();
}

/**
 * Try to activate desktop full panel for action source.
 * @param {string} action
 * @param {HTMLElement} sourceEl
 * @returns {boolean}
 */
export function tryActivateFullPanelForAction(action, sourceEl) {
  if (!stacksCache) {
    return false;
  }
  return Boolean(stacksCache.tryActivateFullPanelForAction(action, sourceEl));
}
