import { reportAction as reportActionEvent } from "../api/api_telemetry.js";
import { registerPwaServiceWorker } from "../pwa/pwa_sw.js";
import { setupInstallPrompt } from "../pwa/pwa_install.js";
import { setupVideoLoop } from "../media/media_video_loop.js";
import { formatDate, setText } from "../utils/utils_text.js";
import { createActionStatusController } from "../ui/ui_action_status.js";
import { createAppDropdownController } from "../ui/ui_app_dropdown.js";
import { setupConnectBtn } from "../ui/ui_connection_button.js";
import { setupPaymentSheet } from "../ui/ui_payment_sheet.js";
import { setupProfileEdit, handleProfileActions, showProfileEditStatus } from "../ui/ui_profile_edit.js";
import {
  isActiveStatus,
  updateAccessBadges,
  updateDaysLeft,
  updateStatusIcon,
} from "../ui/ui_profile_badges.js";
import {
  setupFullEditStack,
  resetFullPanelsToDefault,
  tryActivateFullPanelForAction,
} from "../ui/ui_full_edit_stack.js";
import { setupInlineSettingsStack } from "../ui/ui_inline_settings_stack.js";
import { createServerPickerController } from "../ui/ui_server_picker.js";
import { setupSwiperNav } from "../ui/ui_swiper_nav.js";
import { setupMicroAnims } from "../ui/ui_micro_anims.js";

/**
 * Initialize modular UI app.
 * @param {object} ctx
 */
export function initApp(ctx) {
  const actionStatus = createActionStatusController(ctx);
  const reportAction = (action, payload = {}) => {
    reportActionEvent(ctx, action, payload);
  };

  const appDropdown = createAppDropdownController(ctx, {
    showStatus: actionStatus.showStatus,
    setDefaultLabel: actionStatus.setDefaultLabel,
    reportAction,
  });

  const serverPicker = createServerPickerController(ctx, {
    reportAction,
  });

  registerPwaServiceWorker(ctx);
  setupInstallPrompt(ctx, {
    showStatus: actionStatus.showStatus,
  });
  setupSwiperNav(ctx, {
    showStatus: actionStatus.showStatus,
    scheduleConnectionBackgroundClipSync: serverPicker.scheduleConnectionBackgroundClipSync,
  });

  const fullEditStack = setupFullEditStack(ctx, {
    showProfileEditStatus,
  });
  const inlineSettingsStack = setupInlineSettingsStack(ctx, {
    showProfileEditStatus,
  });

  setupPaymentSheet(ctx, {
    reportAction,
  });
  void serverPicker.initServerDropdown();
  setupConnectBtn(ctx, { reportAction });
  setupProfileEdit(ctx, { reportAction });
  setupVideoLoop();
  setupMicroAnims();

  const profile = ctx.data.profile || {};
  const activeStatus = profile.status;
  const expiresLabel = formatDate(profile.expiresAt);

  setText(ctx.elements.profileLogin, profile.login);
  setText(ctx.elements.profileStatus, profile.status);
  setText(ctx.elements.profileExpires, expiresLabel);
  updateStatusIcon(ctx, activeStatus);
  updateAccessBadges(activeStatus, expiresLabel);
  updateDaysLeft(profile.expiresAt);

  if (ctx.elements.subscriptionValue) {
    ctx.elements.subscriptionValue.textContent = ctx.data.subscriptionUrl || "—";
  }

  const preferredApp = ctx.availableApps.find((app) => app.id === "v2raytun") || ctx.availableApps[0] || null;
  if (preferredApp) {
    appDropdown.setApp(preferredApp.id);
  } else {
    appDropdown.renderDropdown();
    actionStatus.setDefaultLabel("Подключиться");
  }

  bindGlobalEvents({
    ctx,
    appDropdown,
    serverPicker,
    fullEditStack,
    inlineSettingsStack,
    reportAction,
  });

  serverPicker.scheduleConnectionBackgroundClipSync();
  window.setTimeout(() => {
    serverPicker.syncConnectionBackgroundClip();
  }, 0);
}

/**
 * Bind global document/window interactions.
 * @param {object} params
 */
function bindGlobalEvents(params) {
  const {
    ctx,
    appDropdown,
    serverPicker,
    fullEditStack,
    inlineSettingsStack,
    reportAction,
  } = params;
  const settingsPickerState = {
    stack: [],
    currentTitle: "",
  };
  let settingsPickerCleanupTimer = 0;
  const settingsPickerDefaultTitle = String(
    ctx.elements.editPanelServerLabel?.textContent
    || "",
  ).trim() || "Settings";
  const profilePickerMq = typeof window.matchMedia === "function"
    ? window.matchMedia("(max-width: 980px)")
    : null;
  const isProfilePickerCompactMode = () => (profilePickerMq ? profilePickerMq.matches : true);
  const getSettingsPickerMode = () => String(serverPicker.getEditPanelPickerMode?.() || "settings").trim().toLowerCase();
  const getSettingsPickerDefaultTitle = () => (
    getSettingsPickerMode() === "profile"
      ? "Profile"
      : settingsPickerDefaultTitle
  );
  const getSettingsPickerPlaceholderText = () => (
    getSettingsPickerMode() === "profile"
      ? "Select profile item above"
      : "Select settings item above"
  );
  const navbar = document.getElementById("cabinetNav");
  const navbarBackButton = navbar?.querySelector("[data-nav='profile']") || null;
  const navbarHiddenButton = navbar?.querySelector("[data-nav='connection']") || null;
  const navbarTitleButton = navbar?.querySelector("[data-nav='settings']") || null;
  const navbarButtons = [navbarBackButton, navbarHiddenButton, navbarTitleButton].filter(
    (button) => button instanceof HTMLButtonElement,
  );
  const navbarLabelByButton = new Map(
    navbarButtons.map((button) => [
      button,
      button.querySelector("span:not(.nav-icon)")?.textContent || "",
    ]),
  );
  const navbarIdByButton = new Map(
    navbarButtons.map((button) => [
      button,
      String(button.dataset.nav || "").trim().toLowerCase(),
    ]),
  );
  const setNavbarActiveById = (navId) => {
    const normalizedId = String(navId || "").trim().toLowerCase();
    navbarButtons.forEach((button) => {
      const isActive = navbarIdByButton.get(button) === normalizedId;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-selected", isActive ? "true" : "false");
    });
  };
  const resolveNavbarActiveId = () => {
    const hashId = String(window.location.hash || "").replace(/^#/, "").trim().toLowerCase();
    const normalizedHashId = hashId === "profile-edit" ? "profile" : hashId;
    const hasHashTarget = navbarButtons.some((button) => navbarIdByButton.get(button) === normalizedHashId);
    if (hasHashTarget) {
      return normalizedHashId;
    }
    const activeButton = navbarButtons.find((button) => button.classList.contains("is-active"));
    return navbarIdByButton.get(activeButton) || "connection";
  };
  const clearSettingsPickerCleanupTimer = () => {
    if (!settingsPickerCleanupTimer) {
      return;
    }
    window.clearTimeout(settingsPickerCleanupTimer);
    settingsPickerCleanupTimer = 0;
  };

  const isTextControl = (node) => node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement;
  const normalizeSheetViewId = (rawValue) => {
    if (typeof fullEditStack.__normalizeViewId === "function") {
      return fullEditStack.__normalizeViewId(rawValue);
    }
    return String(rawValue || "").trim().toLowerCase();
  };
  const isRoutingViewId = (viewId) => {
    if (typeof fullEditStack.__isRoutingViewId === "function") {
      return Boolean(fullEditStack.__isRoutingViewId(viewId));
    }
    return normalizeSheetViewId(viewId) === "routing" || normalizeSheetViewId(viewId) === "servers";
  };
  const resolveSettingsActionName = (actionEl, currentSheet, fallbackName) => {
    if (typeof fullEditStack.__resolveSettingsActionName === "function") {
      return fullEditStack.__resolveSettingsActionName(actionEl, currentSheet, fallbackName);
    }
    return fallbackName;
  };
  const reportSettingsPickerAction = (actionName, payload = {}) => {
    if (!actionName) {
      return;
    }
    reportAction(actionName, {
      scope: "settings-picker-panel",
      ...payload,
    });
  };
  const saveSettingsPickerCurrentSheet = (options = {}) => {
    if (!settingsPickerState.stack.length) {
      return { saved: false, blocked: false, viewId: "" };
    }
    const currentSheet = ctx.elements.editPanelServerMenu?.querySelector(".fullEditSheet");
    return fullEditStack.saveSheetChangesForBack(currentSheet, {
      showStatus: options.showStatus !== false,
      reporter: (actionName, payload = {}) => {
        reportSettingsPickerAction(actionName, payload);
      },
    });
  };
  const reportSettingsSnapshot = (reason, saveState = null, payload = {}) => {
    if (!settingsPickerState.stack.length || typeof fullEditStack.getSettingsSnapshot !== "function") {
      return;
    }
    let snapshot = null;
    try {
      snapshot = fullEditStack.getSettingsSnapshot();
    } catch (_) {
      snapshot = null;
    }
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      return;
    }
    reportSettingsPickerAction("settings-snapshot-save", {
      reason: String(reason || "close"),
      viewId: String(
        saveState?.viewId
        || settingsPickerState.stack[settingsPickerState.stack.length - 1]?.viewId
        || "",
      ),
      stackDepth: settingsPickerState.stack.length,
      saved: Boolean(saveState?.saved),
      snapshot,
      ...payload,
    });
  };
  const closeSettingsPickerWithSnapshot = (reason, options = {}) => {
    const saveState = options.persist === false
      ? (options.saveState || { saved: false, blocked: false, viewId: "" })
      : saveSettingsPickerCurrentSheet({
        showStatus: options.showStatus !== false,
      });
    if (saveState?.blocked) {
      return { closed: false, saveState };
    }
    reportSettingsSnapshot(reason, saveState, options.snapshotPayload || {});
    closeSettingsPickerPanel();
    return { closed: true, saveState };
  };
  const interfaceSettingsStorageKey = "znet_interface_settings_v1";
  const connectionStatsSettingKey = "connection_stats_visible";
  const connectionStatsToggleSelector = `[data-interface-setting='${connectionStatsSettingKey}']`;
  const readConnectionStatsVisibility = () => {
    try {
      const rawValue = localStorage.getItem(interfaceSettingsStorageKey);
      if (!rawValue) {
        return true;
      }
      const parsed = JSON.parse(rawValue);
      if (typeof parsed?.connectionStatsVisible === "boolean") {
        return parsed.connectionStatsVisible;
      }
      return true;
    } catch (_) {
      return true;
    }
  };
  const writeConnectionStatsVisibility = (visible) => {
    const safeVisible = visible !== false;
    let nextState = {
      connectionStatsVisible: safeVisible,
    };
    try {
      const rawValue = localStorage.getItem(interfaceSettingsStorageKey);
      if (rawValue) {
        const parsed = JSON.parse(rawValue);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          nextState = {
            ...parsed,
            connectionStatsVisible: safeVisible,
          };
        }
      }
    } catch (_) {
      // no-op
    }
    try {
      localStorage.setItem(interfaceSettingsStorageKey, JSON.stringify(nextState));
    } catch (_) {
      // no-op
    }
  };
  const applyConnectionStatsVisibility = (visible) => {
    const safeVisible = visible !== false;
    document.querySelectorAll("[data-connection-stats]").forEach((node) => {
      if (!(node instanceof HTMLElement)) {
        return;
      }
      node.hidden = !safeVisible;
      node.style.display = safeVisible ? "" : "none";
      node.setAttribute("aria-hidden", safeVisible ? "false" : "true");
    });
    return safeVisible;
  };
  const syncConnectionStatsToggleControls = (visible, sourceControl = null) => {
    const safeVisible = visible !== false;
    document.querySelectorAll(connectionStatsToggleSelector).forEach((control) => {
      if (!(control instanceof HTMLInputElement) || control.type !== "checkbox") {
        return;
      }
      if (sourceControl && control === sourceControl) {
        return;
      }
      control.checked = safeVisible;
    });
  };
  const setConnectionStatsVisibility = (visible, options = {}) => {
    const safeVisible = applyConnectionStatsVisibility(visible);
    if (options.persist !== false) {
      writeConnectionStatsVisibility(safeVisible);
    }
    syncConnectionStatsToggleControls(safeVisible, options.sourceControl || null);
    return safeVisible;
  };
  setConnectionStatsVisibility(readConnectionStatsVisibility(), { persist: false });

  const animationsSettingKey = "animations_enabled";
  const animationsToggleSelector = `[data-interface-setting='${animationsSettingKey}']`;
  const readAnimationsEnabled = () => {
    try {
      const rawValue = localStorage.getItem(interfaceSettingsStorageKey);
      if (!rawValue) {
        return true;
      }
      const parsed = JSON.parse(rawValue);
      if (typeof parsed?.animationsEnabled === "boolean") {
        return parsed.animationsEnabled;
      }
      return true;
    } catch (_) {
      return true;
    }
  };
  const writeAnimationsEnabled = (enabled) => {
    const safeEnabled = enabled !== false;
    let nextState = {
      animationsEnabled: safeEnabled,
    };
    try {
      const rawValue = localStorage.getItem(interfaceSettingsStorageKey);
      if (rawValue) {
        const parsed = JSON.parse(rawValue);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          nextState = {
            ...parsed,
            animationsEnabled: safeEnabled,
          };
        }
      }
    } catch (_) {
      // no-op
    }
    try {
      localStorage.setItem(interfaceSettingsStorageKey, JSON.stringify(nextState));
    } catch (_) {
      // no-op
    }
  };
  const applyAnimationsEnabled = (enabled) => {
    const safeEnabled = enabled !== false;
    document.documentElement.classList.toggle("no-animations", !safeEnabled);
    ctx.prefersReducedMotion = !safeEnabled;
    return safeEnabled;
  };
  const syncAnimationsToggleControls = (enabled, sourceControl = null) => {
    const safeEnabled = enabled !== false;
    document.querySelectorAll(animationsToggleSelector).forEach((control) => {
      if (!(control instanceof HTMLInputElement) || control.type !== "checkbox") {
        return;
      }
      if (sourceControl && control === sourceControl) {
        return;
      }
      control.checked = safeEnabled;
    });
  };
  const setAnimationsEnabled = (enabled, options = {}) => {
    const safeEnabled = applyAnimationsEnabled(enabled);
    if (options.persist !== false) {
      writeAnimationsEnabled(safeEnabled);
    }
    syncAnimationsToggleControls(safeEnabled, options.sourceControl || null);
    return safeEnabled;
  };
  setAnimationsEnabled(readAnimationsEnabled(), { persist: false });

  const setNavbarSettingsPickerMode = (enabled, title = "") => {
    if (!(navbar instanceof HTMLElement)) {
      return;
    }
    const fallbackTitle = getSettingsPickerDefaultTitle();
    const safeTitle = String(title || fallbackTitle || "").trim() || fallbackTitle;
    navbar.classList.toggle("is-settings-picker-mode", Boolean(enabled));

    if (!(navbarBackButton instanceof HTMLButtonElement)
      || !(navbarHiddenButton instanceof HTMLButtonElement)
      || !(navbarTitleButton instanceof HTMLButtonElement)) {
      return;
    }

    navbarBackButton.classList.toggle("navItem--picker-back", Boolean(enabled));
    navbarTitleButton.classList.toggle("navItem--picker-title", Boolean(enabled));
    navbarHiddenButton.classList.toggle("navItem--picker-hidden", Boolean(enabled));
    if (enabled && getSettingsPickerMode() === "settings") {
      setNavbarActiveById("profile");
    }

    const titleLabel = navbarTitleButton.querySelector("span:not(.nav-icon)");
    if (titleLabel instanceof HTMLElement) {
      titleLabel.textContent = Boolean(enabled)
        ? safeTitle
        : (navbarLabelByButton.get(navbarTitleButton) || titleLabel.textContent || "");
    }

    if (!enabled) {
      navbarLabelByButton.forEach((value, button) => {
        const label = button.querySelector("span:not(.nav-icon)");
        if (label instanceof HTMLElement) {
          label.textContent = value;
        }
      });
      setNavbarActiveById(resolveNavbarActiveId());
    }
  };
  const syncSettingsPickerNavbar = () => {
    const isPanelOpen = Boolean(ctx.elements.editPanelServerDropdown?.classList.contains("is-open"));
    const hasSheet = settingsPickerState.stack.length > 0;
    setNavbarSettingsPickerMode(isPanelOpen && hasSheet, settingsPickerState.currentTitle);
  };
  const openSettingsPickerPanel = () => {
    if (!settingsPickerState.stack.length) {
      return;
    }
    clearSettingsPickerCleanupTimer();
    serverPicker.toggleEditPanelServerDropdown(true);
    serverPicker.applyEditPanelSettingsModeDefaults?.();
    syncSettingsPickerNavbar();
  };
  const focusSettingsPickerSheet = () => {
    const currentSheet = ctx.elements.editPanelServerMenu?.querySelector(".fullEditSheet");
    if (!(currentSheet instanceof HTMLElement)) {
      return;
    }
    const focusTarget = currentSheet.querySelector(
      ".sheet-back, .sheet-close",
    );
    if (focusTarget instanceof HTMLElement) {
      focusTarget.focus({ preventScroll: true });
    }
  };
  const renderSettingsPickerSheet = (entry, options = {}) => {
    if (!(ctx.elements.editPanelServerMenu instanceof HTMLElement) || !entry) {
      return false;
    }
    const sheetEl = fullEditStack.createSheetForHost(entry.viewId, entry.payload || {});
    if (!(sheetEl instanceof HTMLElement)) {
      return false;
    }
    sheetEl.classList.add("fullEditSheet--picker", "is-active");
    sheetEl.classList.remove("is-under", "is-leaving");
    sheetEl.setAttribute("aria-hidden", "false");
    const sheetHeader = sheetEl.querySelector(".sheet-header");
    ctx.elements.editPanelServerMenu.innerHTML = "";
    ctx.elements.editPanelServerMenu.appendChild(sheetEl);
    syncConnectionStatsToggleControls(readConnectionStatsVisibility());

    const currentTitle = String(
      sheetHeader?.querySelector("h3")?.textContent
      || entry.payload?.sourceTitle
      || getSettingsPickerDefaultTitle(),
    ).trim();
    sheetHeader?.remove();
    if (ctx.elements.editPanelServerLabel) {
      ctx.elements.editPanelServerLabel.textContent = currentTitle || getSettingsPickerDefaultTitle();
    }
    settingsPickerState.currentTitle = String(
      ctx.elements.editPanelServerLabel?.textContent
      || currentTitle
      || getSettingsPickerDefaultTitle()
      || "",
    ).trim() || getSettingsPickerDefaultTitle();
    if (ctx.elements.editPanelServerLabel) {
      ctx.elements.editPanelServerLabel.textContent = settingsPickerState.currentTitle;
    }
    if (ctx.elements.editPanelServerSub) {
      ctx.elements.editPanelServerSub.textContent = "";
    }
    if (options.focus !== false) {
      window.requestAnimationFrame(() => {
        focusSettingsPickerSheet();
      });
    }
    return true;
  };
  const renderSettingsPickerPlaceholder = () => {
    if (!(ctx.elements.editPanelServerMenu instanceof HTMLElement)) {
      return;
    }
    settingsPickerState.currentTitle = "";
    ctx.elements.editPanelServerMenu.innerHTML = "";
    const placeholder = document.createElement("div");
    placeholder.className = "settingsPickerPlaceholder";
    placeholder.textContent = getSettingsPickerPlaceholderText();
    ctx.elements.editPanelServerMenu.appendChild(placeholder);
  };
  const closeSettingsPickerPanel = () => {
    clearSettingsPickerCleanupTimer();
    settingsPickerState.stack.splice(0, settingsPickerState.stack.length);
    settingsPickerState.currentTitle = "";
    serverPicker.toggleEditPanelServerDropdown(false);
    syncSettingsPickerNavbar();
    const cleanupDelay = ctx.prefersReducedMotion ? 0 : 520;
    settingsPickerCleanupTimer = window.setTimeout(() => {
      settingsPickerCleanupTimer = 0;
      const stillOpen = Boolean(ctx.elements.editPanelServerDropdown?.classList.contains("is-open"));
      if (stillOpen) {
        return;
      }
      renderSettingsPickerPlaceholder();
      serverPicker.applyEditPanelSettingsModeDefaults?.();
    }, cleanupDelay);
  };
  const pushSettingsPickerSheet = (viewId, payload, options = {}) => {
    const normalizedViewId = normalizeSheetViewId(viewId);
    if (!normalizedViewId) {
      return false;
    }
    if (options.resetStack) {
      settingsPickerState.stack.splice(0, settingsPickerState.stack.length);
    }
    const entry = {
      viewId: normalizedViewId,
      payload: payload || null,
    };
    settingsPickerState.stack.push(entry);
    if (!renderSettingsPickerSheet(entry, { focus: options.focus !== false })) {
      settingsPickerState.stack.pop();
      return false;
    }
    openSettingsPickerPanel();
    return true;
  };
  const inDevelopmentActions = {
    "toggle-edit-form": "Редактирование профиля скоро будет доступно",
    "tech-faq": "База знаний скоро будет доступна",
    "invite-friend": "Реферальная программа скоро будет доступна",
    "payment-history": "История платежей в разработке",
  };
  const openSettingsPickerFromEditAction = (sourceEl) => {
    if (!sourceEl?.classList?.contains("EditActionItem")) {
      return false;
    }
    if (sourceEl.closest("#editPanelServerMenu")) {
      return false;
    }
    const sourceAction = String(sourceEl.dataset.action || "");
    if (inDevelopmentActions[sourceAction]) {
      showProfileEditStatus(ctx, inDevelopmentActions[sourceAction], "info");
      return true;
    }
    const sourceScreen = sourceEl.closest(".screen[data-screen]")?.dataset.screen || "";
    const isSettingsScreen = sourceScreen === "settings";
    const isProfileScreen = sourceScreen === "profile";
    if (!isSettingsScreen && !isProfileScreen) {
      return false;
    }
    if (isProfileScreen && !isProfilePickerCompactMode()) {
      return false;
    }
    const viewId = fullEditStack.resolveViewIdFromAction(sourceEl);
    if (!viewId) {
      return false;
    }
    const pickerMode = isProfileScreen ? "profile" : "settings";
    serverPicker.setEditPanelPickerMode?.(pickerMode);
    serverPicker.applyEditPanelSettingsModeDefaults?.();
    const sourceTitle = String(sourceEl.querySelector(".actionTitle")?.textContent || "").trim();
    const opened = pushSettingsPickerSheet(viewId, {
      sourceAction,
      sourceTitle,
    }, {
      resetStack: true,
    });
    if (opened) {
      reportSettingsPickerAction("open-settings-sheet", {
        viewId,
        sourceAction,
        sourceTitle,
        sourceScreen,
      });
    }
    return opened;
  };
  const handleSettingsPickerBack = (options = {}) => {
    if (!settingsPickerState.stack.length) {
      return false;
    }
    const saveState = saveSettingsPickerCurrentSheet({ showStatus: true });
    if (saveState?.blocked) {
      return true;
    }
    reportSettingsPickerAction("back", {
      viewId: settingsPickerState.stack[settingsPickerState.stack.length - 1]?.viewId || "",
      stackDepth: settingsPickerState.stack.length,
      source: String(options.source || ""),
    });
    if (settingsPickerState.stack.length > 1) {
      settingsPickerState.stack.pop();
      const previousEntry = settingsPickerState.stack[settingsPickerState.stack.length - 1];
      renderSettingsPickerSheet(previousEntry);
      syncSettingsPickerNavbar();
      return true;
    }
    closeSettingsPickerWithSnapshot("back", {
      persist: false,
      saveState,
      snapshotPayload: {
        source: String(options.source || ""),
      },
    });
    if (options.focusToggleButton !== false) {
      ctx.elements.editPanelServerDropdownToggle?.focus({ preventScroll: true });
    }
    return true;
  };
  const handleSettingsPickerPanelAction = (actionEl) => {
    if (!(ctx.elements.editPanelServerMenu instanceof HTMLElement) || !ctx.elements.editPanelServerMenu.contains(actionEl)) {
      return false;
    }
    const action = String(actionEl.dataset.action || "").trim().toLowerCase();
    if (!action) {
      return false;
    }
    const currentSheet = actionEl.closest(".fullEditSheet");
    if (typeof fullEditStack.__handleServiceSheetAction === "function") {
      const handledByService = fullEditStack.__handleServiceSheetAction(
        actionEl,
        (actionName, payload = {}) => {
          reportSettingsPickerAction(actionName, payload);
        },
      );
      if (handledByService) {
        return true;
      }
    }
    if (action === "close-overlay" || action === "close-all") {
      const saveState = saveSettingsPickerCurrentSheet({ showStatus: true });
      if (saveState?.blocked) {
        return true;
      }
      reportSettingsPickerAction("close-all", {
        viewId: settingsPickerState.stack[settingsPickerState.stack.length - 1]?.viewId || "",
        stackDepth: settingsPickerState.stack.length,
        saved: Boolean(saveState?.saved),
      });
      closeSettingsPickerWithSnapshot("close-all", {
        persist: false,
        saveState,
      });
      return true;
    }
    if (action === "back") {
      return handleSettingsPickerBack();
    }
    if (action === "push-sheet") {
      const nextView = normalizeSheetViewId(actionEl.dataset.pushView);
      if (!nextView) {
        return true;
      }
      const pushTitle = String(
        actionEl.dataset.pushTitle
        || actionEl.querySelector(".actionTitle")?.textContent
        || actionEl.textContent
        || "",
      ).trim();
      reportSettingsPickerAction("push-sheet", {
        fromView: normalizeSheetViewId(currentSheet?.dataset.sheet),
        toView: nextView,
        title: pushTitle,
      });
      pushSettingsPickerSheet(nextView, { sourceTitle: pushTitle });
      return true;
    }
    if (action === "rotate-toggle") {
      const isOn = actionEl.classList.toggle("is-on");
      actionEl.setAttribute("aria-checked", isOn ? "true" : "false");
      reportSettingsPickerAction("switch-toggle", {
        viewId: normalizeSheetViewId(currentSheet?.dataset.sheet),
        value: isOn,
      });
      return true;
    }
    if (action === "add-routing-domains") {
      fullEditStack.addRoutingDomainsForSheet?.(currentSheet, { clearInput: true });
      return true;
    }
    if (action === "remove-routing-domain") {
      fullEditStack.removeRoutingDomainForSheet?.(currentSheet, actionEl.dataset.routingDomainValue);
      return true;
    }
    if (action === "save-sheet-text") {
      const input = currentSheet?.querySelector("[data-sheet-text-input]");
      if (isTextControl(input)) {
        const currentView = normalizeSheetViewId(currentSheet?.dataset.sheet);
        if (isRoutingViewId(currentView)) {
          const saved = fullEditStack.saveRoutingSettingsForSheet(currentSheet, { showStatus: true });
          if (saved) {
            reportSettingsPickerAction(resolveSettingsActionName(actionEl, currentSheet, "save-sheet-text"), {
              viewId: currentView || "",
              text: saved.domains || "",
              textLength: String(saved.domains || "").length,
              domains: saved.domainList || [],
              domainsCount: Array.isArray(saved.domainList) ? saved.domainList.length : 0,
              domainsJson: saved.domainsJson || JSON.stringify(saved.domainList || []),
            });
          }
        } else {
          fullEditStack.saveSheetText(currentView || "settings", input.value || "");
          showProfileEditStatus(ctx, "Текст сохранен", "success");
          reportSettingsPickerAction(resolveSettingsActionName(actionEl, currentSheet, "save-sheet-text"), {
            viewId: currentView || "",
            text: input.value || "",
            textLength: String(input.value || "").length,
          });
        }
      }
      return true;
    }
    if (action === "reload-service-logs") {
      if (currentSheet) {
        reportSettingsPickerAction("reload-service-logs", {
          viewId: normalizeSheetViewId(currentSheet.dataset.sheet),
        });
        void fullEditStack.refreshServiceLogsForSheet(currentSheet);
      }
      return true;
    }
    if (action === "refresh-news") {
      if (currentSheet) {
        void fullEditStack.refreshNewsForSheet(currentSheet);
      }
      return true;
    }
    return false;
  };
  const handleSettingsPickerPanelChange = (target) => {
    if (!(ctx.elements.editPanelServerMenu instanceof HTMLElement) || !ctx.elements.editPanelServerMenu.contains(target)) {
      return false;
    }
    if (!(target instanceof HTMLInputElement)) {
      return false;
    }
    const currentSheet = target.closest(".fullEditSheet");
    if (target.matches("[data-service-app-checkbox]")) {
      if (typeof fullEditStack.__syncServiceAppsDraftFromCheckboxes === "function") {
        fullEditStack.__syncServiceAppsDraftFromCheckboxes(currentSheet);
      }
      return true;
    }
    if (target.matches("[data-settings-control='radio-switch']")) {
      reportSettingsPickerAction(resolveSettingsActionName(target, currentSheet, "radio-switch"), {
        viewId: currentSheet?.dataset.sheet || "",
        name: target.name || "",
        value: target.value || "",
        checked: target.checked,
      });
      if (target.checked) {
        fullEditStack.saveRoutingSettingsForSheet(currentSheet);
      }
      return true;
    }
    if (target.matches("[data-settings-control='checkbox-switch']")) {
      reportSettingsPickerAction("checkbox-switch", {
        viewId: currentSheet?.dataset.sheet || "",
        value: target.closest("[data-settings-item='checkbox-option']")?.dataset.settingsValue || target.value || "",
        checked: target.checked,
      });
      if (isRoutingViewId(currentSheet?.dataset?.sheet)) {
        fullEditStack.saveRoutingSettingsForSheet(currentSheet);
      }
      return true;
    }
    return false;
  };
  const handleSettingsPickerPanelInput = (target) => {
    if (!(ctx.elements.editPanelServerMenu instanceof HTMLElement) || !ctx.elements.editPanelServerMenu.contains(target)) {
      return false;
    }
    if (typeof fullEditStack.__handleServiceInputEventTarget === "function") {
      return Boolean(fullEditStack.__handleServiceInputEventTarget(target));
    }
    return false;
  };

  serverPicker.setEditPanelPickerMode?.("settings");
  serverPicker.applyEditPanelSettingsModeDefaults?.();
  renderSettingsPickerPlaceholder();
  syncSettingsPickerNavbar();

  if (navbar instanceof HTMLElement) {
    navbar.addEventListener("click", (event) => {
      if (!navbar.classList.contains("is-settings-picker-mode")) {
        return;
      }
      const navButton = event.target.closest(".navItem");
      if (!(navButton instanceof HTMLButtonElement) || !navbar.contains(navButton)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (navButton === navbarBackButton) {
        handleSettingsPickerBack({
          source: "navbar-back",
          focusToggleButton: false,
        });
      }
    }, true);
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) {
      return;
    }
    reportAction("ui-click", {
      id: String(button.id || ""),
      className: String(button.className || ""),
      action: String(button.dataset.action || ""),
      nav: String(button.dataset.nav || ""),
      hasConnectionBtn: button.hasAttribute("data-connection-btn"),
      hasOpenPayment: button.hasAttribute("data-open-payment"),
      hasClosePayment: button.hasAttribute("data-close-payment"),
      hasCloseEditForm: button.hasAttribute("data-close-edit-form"),
    });
  }, { capture: true });

  document.addEventListener("click", (event) => {
    const actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      const externalLinkActions = {
        support: "https://t.me/zvo_net_support_bot",
        commutity: "https://t.me/zvo_net",
      };
      const externalUrl = externalLinkActions[actionEl.dataset.action];
      if (externalUrl) {
        event.preventDefault();
        window.open(externalUrl, "_blank", "noopener");
        return;
      }
      if (handleSettingsPickerPanelAction(actionEl)) {
        event.preventDefault();
        return;
      }
      if (openSettingsPickerFromEditAction(actionEl)) {
        event.preventDefault();
        return;
      }
      if (actionEl.closest("#editPanelServerMenu")) {
        event.preventDefault();
        return;
      }

      // Legacy fullEditSheet triggers are intentionally kept only for non-settings screens.
      if (fullEditStack.openFromEditAction(actionEl)) {
        event.preventDefault();
        return;
      }
      if (inlineSettingsStack.openFromEditAction(actionEl)) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      const action = actionEl.dataset.action;
      const isProfileAction = [
        "toggle-edit-form",
        "close-edit-form",
        "invite-friend",
        "payment-history",
        "usage-stats",
        "notifications",
        "support",
        "edit-work",
        "tg-bot",
      ].includes(action);

      if (isProfileAction) {
        handleProfileActions(ctx, action, actionEl, {
          reportAction,
          fullEdit: fullEditStack,
          tryActivateFullPanelForAction,
        });
      } else {
        appDropdown.handleAction(action);
      }
      return;
    }

    if (ctx.elements.dropdown && ctx.elements.dropdown.classList.contains("is-open")) {
      if (!ctx.elements.dropdown.contains(event.target)) {
        appDropdown.toggleDropdown(false);
      }
    }

    if (ctx.elements.serverDropdown && ctx.elements.serverDropdown.classList.contains("is-open")) {
      if (!ctx.elements.serverDropdown.contains(event.target)) {
        serverPicker.toggleServerDropdown(false);
      }
    }

    if (ctx.elements.editPanelServerDropdown && ctx.elements.editPanelServerDropdown.classList.contains("is-open")) {
      const isInsideDetachedPanel = Boolean(ctx.elements.editPanelServerPickerPanel?.contains(event.target));
      const isInsideDetachedBackdrop = Boolean(ctx.elements.editPanelServerPickerBackdrop?.contains(event.target));
      if (!ctx.elements.editPanelServerDropdown.contains(event.target) && !isInsideDetachedPanel && !isInsideDetachedBackdrop) {
        closeSettingsPickerWithSnapshot("outside-click", { showStatus: false });
      }
    }
  });

  document.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.type !== "checkbox") {
      return;
    }
    if (!target.matches(connectionStatsToggleSelector)) {
      return;
    }
    setConnectionStatsVisibility(target.checked, {
      sourceControl: target,
      persist: true,
    });
  });

  document.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.type !== "checkbox") {
      return;
    }
    if (!target.matches(animationsToggleSelector)) {
      return;
    }
    setAnimationsEnabled(target.checked, {
      sourceControl: target,
      persist: true,
    });
  });

  if (ctx.elements.dropdownToggle) {
    ctx.elements.dropdownToggle.addEventListener("click", () => appDropdown.toggleDropdown());
  }

  if (ctx.elements.serverDropdownToggle) {
    ctx.elements.serverDropdownToggle.addEventListener("click", () => serverPicker.toggleServerDropdown());
    ctx.elements.serverDropdownToggle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      event.preventDefault();
      if (!ctx.elements.serverDropdown?.classList.contains("is-open")) {
        serverPicker.toggleServerDropdown(true);
      }
      window.requestAnimationFrame(() => {
        const options = serverPicker.getServerDropdownOptions();
        if (!options.length) {
          return;
        }
        const selectedIndex = serverPicker.getSelectedServerOptionIndex(options);
        const fallbackIndex = event.key === "ArrowUp" ? options.length - 1 : 0;
        serverPicker.focusServerDropdownOption(selectedIndex >= 0 ? selectedIndex : fallbackIndex);
      });
    });
  }

  if (ctx.elements.editPanelServerDropdownToggle) {
    ctx.elements.editPanelServerDropdownToggle.addEventListener("click", () => {
      const isOpen = Boolean(ctx.elements.editPanelServerDropdown?.classList.contains("is-open"));
      if (isOpen) {
        closeSettingsPickerWithSnapshot("toggle-close", { showStatus: false });
        return;
      }
      if (!settingsPickerState.stack.length) {
        return;
      }
      openSettingsPickerPanel();
    });
    ctx.elements.editPanelServerDropdownToggle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      event.preventDefault();
      if (!ctx.elements.editPanelServerDropdown?.classList.contains("is-open")) {
        if (!settingsPickerState.stack.length) {
          return;
        }
        openSettingsPickerPanel();
      }
      window.requestAnimationFrame(() => {
        const options = serverPicker.getEditPanelServerDropdownOptions();
        if (!options.length) {
          return;
        }
        const selectedIndex = serverPicker.getSelectedEditPanelServerOptionIndex(options);
        const fallbackIndex = event.key === "ArrowUp" ? options.length - 1 : 0;
        serverPicker.focusEditPanelServerDropdownOption(selectedIndex >= 0 ? selectedIndex : fallbackIndex);
      });
    });
  }

  if (ctx.elements.serverPickerBackdrop) {
    ctx.elements.serverPickerBackdrop.addEventListener("click", (event) => {
      event.preventDefault();
      serverPicker.toggleServerDropdown(false);
      ctx.elements.serverDropdownToggle?.focus();
    });
  }

  if (ctx.elements.editPanelServerPickerBackdrop) {
    ctx.elements.editPanelServerPickerBackdrop.addEventListener("click", (event) => {
      event.preventDefault();
      const isSettingsDetached = Boolean(
        ctx.elements.editPanelServerPickerPanel?.classList.contains("is-settings-detached")
        || ctx.elements.editPanelServerPickerBackdrop?.classList.contains("is-settings-detached"),
      );
      const closeResult = closeSettingsPickerWithSnapshot(
        isSettingsDetached ? "detached-backdrop" : "backdrop",
        { showStatus: isSettingsDetached },
      );
      if (!closeResult.closed) {
        return;
      }
      ctx.elements.editPanelServerDropdownToggle?.focus();
    });
  }

  if (ctx.elements.serverMenu) {
    ctx.elements.serverMenu.addEventListener("keydown", serverPicker.handleServerMenuKeydown);

    let swipeTouchStartY = 0;
    let swipeTracking = false;

    ctx.elements.serverMenu.addEventListener("touchstart", (event) => {
      if (ctx.elements.serverMenu.scrollTop <= 0) {
        swipeTouchStartY = event.touches[0].clientY;
        swipeTracking = true;
      } else {
        swipeTracking = false;
      }
    }, { passive: true });

    ctx.elements.serverMenu.addEventListener("touchmove", () => {
      if (!swipeTracking) {
        return;
      }
      if (ctx.elements.serverMenu.scrollTop > 0) {
        swipeTracking = false;
      }
    }, { passive: true });

    ctx.elements.serverMenu.addEventListener("touchend", (event) => {
      if (!swipeTracking) {
        return;
      }
      const deltaY = event.changedTouches[0].clientY - swipeTouchStartY;
      if (deltaY > 60) {
        serverPicker.toggleServerDropdown(false);
        ctx.elements.serverDropdownToggle?.focus();
      }
      swipeTracking = false;
    });
  }

  if (ctx.elements.editPanelServerMenu) {
    ctx.elements.editPanelServerMenu.addEventListener("keydown", (event) => {
      if (typeof fullEditStack.handleRoutingDomainInputKeydown === "function") {
        const handled = fullEditStack.handleRoutingDomainInputKeydown(event);
        if (handled) {
          return;
        }
      }
      if (event.key !== "Escape") {
        return;
      }
      if (!ctx.elements.editPanelServerDropdown?.classList.contains("is-open")) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const closeResult = closeSettingsPickerWithSnapshot("menu-escape", { showStatus: false });
      if (!closeResult.closed) {
        return;
      }
      ctx.elements.editPanelServerDropdownToggle?.focus();
    });
    ctx.elements.editPanelServerMenu.addEventListener("keydown", serverPicker.handleEditPanelServerMenuKeydown);
    ctx.elements.editPanelServerMenu.addEventListener("change", (event) => {
      handleSettingsPickerPanelChange(event.target);
    });
    ctx.elements.editPanelServerMenu.addEventListener("input", (event) => {
      handleSettingsPickerPanelInput(event.target);
    });

    let swipeTouchStartY = 0;
    let swipeTracking = false;
    const isDetachedSettingsPicker = () => Boolean(
      ctx.elements.editPanelServerPickerPanel?.classList.contains("is-settings-detached")
      || ctx.elements.editPanelServerPickerPanel?.classList.contains("is-profile-detached"),
    );

    ctx.elements.editPanelServerMenu.addEventListener("touchstart", (event) => {
      if (isDetachedSettingsPicker()) {
        swipeTracking = false;
        return;
      }
      if (ctx.elements.editPanelServerMenu.scrollTop <= 0) {
        swipeTouchStartY = event.touches[0].clientY;
        swipeTracking = true;
      } else {
        swipeTracking = false;
      }
    }, { passive: true });

    ctx.elements.editPanelServerMenu.addEventListener("touchmove", () => {
      if (!swipeTracking) {
        return;
      }
      if (ctx.elements.editPanelServerMenu.scrollTop > 0) {
        swipeTracking = false;
      }
    }, { passive: true });

    ctx.elements.editPanelServerMenu.addEventListener("touchend", (event) => {
      if (!swipeTracking) {
        return;
      }
      if (isDetachedSettingsPicker()) {
        swipeTracking = false;
        return;
      }
      const deltaY = event.changedTouches[0].clientY - swipeTouchStartY;
      if (deltaY > 60) {
        closeSettingsPickerWithSnapshot("menu-swipe-close", { showStatus: false });
        ctx.elements.editPanelServerDropdownToggle?.focus();
      }
      swipeTracking = false;
    });
  }

  if (ctx.elements.connectionPanel) {
    let panelSwipeStartY = 0;
    let panelSwipeTracking = false;

    ctx.elements.connectionPanel.addEventListener("touchstart", (event) => {
      if (!ctx.elements.serverDropdown?.classList.contains("is-open")) {
        panelSwipeStartY = event.touches[0].clientY;
        panelSwipeTracking = true;
      } else {
        panelSwipeTracking = false;
      }
    }, { passive: true });

    ctx.elements.connectionPanel.addEventListener("touchend", (event) => {
      if (!panelSwipeTracking) {
        return;
      }
      const deltaY = event.changedTouches[0].clientY - panelSwipeStartY;
      if (deltaY < -60) {
        serverPicker.toggleServerDropdown(true);
      }
      panelSwipeTracking = false;
    });
  }

  if (ctx.elements.editPanelConnectionPanel) {
    let panelSwipeStartY = 0;
    let panelSwipeTracking = false;

    ctx.elements.editPanelConnectionPanel.addEventListener("touchstart", (event) => {
      if (!ctx.elements.editPanelServerDropdown?.classList.contains("is-open")) {
        panelSwipeStartY = event.touches[0].clientY;
        panelSwipeTracking = true;
      } else {
        panelSwipeTracking = false;
      }
    }, { passive: true });

    ctx.elements.editPanelConnectionPanel.addEventListener("touchend", (event) => {
      if (!panelSwipeTracking) {
        return;
      }
      const deltaY = event.changedTouches[0].clientY - panelSwipeStartY;
      if (deltaY < -60 && settingsPickerState.stack.length > 0) {
        openSettingsPickerPanel();
      }
      panelSwipeTracking = false;
    });
  }

  // Legacy settings trigger via `.editActionsPicker` is disabled.
  // Opening is now driven by `.screen-settings/.screen-profile .EditActionItem`.

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") {
      return;
    }
    if (fullEditStack.handleEscape()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (inlineSettingsStack.handleEscape()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (ctx.elements.serverDropdown?.classList.contains("is-open")) {
      serverPicker.toggleServerDropdown(false);
    }
    if (ctx.elements.editPanelServerDropdown?.classList.contains("is-open")) {
      closeSettingsPickerWithSnapshot("global-escape", { showStatus: false });
    }
  });

  if (ctx.tabletSplitMq && typeof ctx.tabletSplitMq.addEventListener === "function") {
    ctx.tabletSplitMq.addEventListener("change", (event) => {
      if (!event.matches) {
        closeSettingsPickerWithSnapshot("layout-change", { showStatus: false });
        inlineSettingsStack.closeAll();
        resetFullPanelsToDefault();
      }
    });
  }

  window.addEventListener("load", () => {
    serverPicker.syncConnectionBackgroundClip();
  });
}
