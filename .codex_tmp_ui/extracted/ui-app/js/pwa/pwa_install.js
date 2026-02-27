import { detectPlatform, isStandaloneMode } from "../utils/utils_platform.js";
import { readStorage, removeStorage, writeStorage } from "../utils/utils_storage.js";

/**
 * Setup install prompt workflow.
 * @param {object} ctx
 * @param {{showStatus: Function}} deps
 */
export function setupInstallPrompt(ctx, deps) {
  const showStatus = typeof deps?.showStatus === "function" ? deps.showStatus : () => {};
  if (detectPlatform() !== "android") {
    return;
  }

  const state = ctx.installPrompt;

  const shouldOfferInstallPrompt = () => {
    if (detectPlatform() !== "android") {
      return false;
    }
    if (isStandaloneMode()) {
      return false;
    }
    const dismissedAt = Number.parseInt(readStorage(state.dismissedAtKey), 10);
    if (!Number.isFinite(dismissedAt) || dismissedAt <= 0) {
      return true;
    }
    return Date.now() - dismissedAt >= state.cooldownMs;
  };

  const clearInstallPromptDismissedAt = () => {
    removeStorage(state.dismissedAtKey);
  };

  const setInstallPromptDismissedNow = () => {
    writeStorage(state.dismissedAtKey, String(Date.now()));
  };

  const bindInstallPromptToNextInteraction = () => {
    if (state.interactionBound || !state.deferredPrompt) {
      return;
    }
    state.interactionBound = true;
    const tryOnInteraction = () => {
      state.interactionBound = false;
      void requestInstallPrompt("interaction");
    };
    window.addEventListener("pointerdown", tryOnInteraction, { once: true });
  };

  const requestInstallPrompt = async (source) => {
    if (!state.deferredPrompt || state.inProgress) {
      return false;
    }
    if (!shouldOfferInstallPrompt()) {
      return false;
    }
    const promptEvent = state.deferredPrompt;
    state.inProgress = true;
    try {
      await promptEvent.prompt();
      state.deferredPrompt = null;
      const choiceResult = await promptEvent.userChoice;
      const accepted = choiceResult && choiceResult.outcome === "accepted";
      if (accepted) {
        clearInstallPromptDismissedAt();
        showStatus("Установка приложения…", "success");
        return true;
      }
      setInstallPromptDismissedNow();
      if (source === "auto") {
        bindInstallPromptToNextInteraction();
      }
      return false;
    } catch (error) {
      console.warn("PWA install prompt failed", error);
      if (source === "auto") {
        bindInstallPromptToNextInteraction();
      }
      return false;
    } finally {
      state.inProgress = false;
    }
  };

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.deferredPrompt = event;
    if (!shouldOfferInstallPrompt()) {
      return;
    }
    if (state.autoTimer) {
      clearTimeout(state.autoTimer);
    }
    state.autoTimer = window.setTimeout(() => {
      state.autoTimer = 0;
      void requestInstallPrompt("auto");
    }, 900);
  });

  window.addEventListener("appinstalled", () => {
    state.deferredPrompt = null;
    clearInstallPromptDismissedAt();
    showStatus("Приложение установлено", "success");
  });
}
