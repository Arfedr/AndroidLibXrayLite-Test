/**
 * Create status text controller for action status line.
 * @param {object} ctx
 * @returns {{showStatus: Function, setDefaultLabel: Function, getDefaultLabel: Function}}
 */
export function createActionStatusController(ctx) {
  const showStatus = (message, tone) => {
    const el = ctx.elements.actionStatus;
    if (!el) {
      return;
    }
    el.textContent = message;
    if (tone) {
      el.dataset.tone = tone;
    } else {
      delete el.dataset.tone;
    }
    if (ctx.ui.statusTimer) {
      clearTimeout(ctx.ui.statusTimer);
    }
    ctx.ui.statusTimer = setTimeout(() => {
      if (ctx.elements.actionStatus) {
        ctx.elements.actionStatus.textContent = ctx.ui.defaultLabel;
        delete ctx.elements.actionStatus.dataset.tone;
      }
    }, 4000);
  };

  const setDefaultLabel = (label) => {
    ctx.ui.defaultLabel = String(label || "Подключиться");
    const el = ctx.elements.actionStatus;
    if (el && !el.dataset.tone) {
      el.textContent = ctx.ui.defaultLabel;
    }
  };

  const getDefaultLabel = () => ctx.ui.defaultLabel;

  return {
    showStatus,
    setDefaultLabel,
    getDefaultLabel,
  };
}
