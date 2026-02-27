import { ensureEditStacks } from "./ui_full_edit_stack.js";

/**
 * Setup inline settings stack.
 * @param {object} ctx
 * @param {object} deps
 * @returns {object}
 */
export function setupInlineSettingsStack(ctx, deps = {}) {
  const stacks = ensureEditStacks(ctx, deps);
  stacks.InlineSettingsStack.setup();
  return stacks.InlineSettingsStack;
}
