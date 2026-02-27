import { SELECTED_SERVER_STORAGE_KEY } from "../core/constants.js";
import { readStorage, removeStorage, writeStorage } from "../utils/utils_storage.js";

/**
 * Create server picker controller.
 * Connection picker and edit panel picker are independent copies.
 * @param {object} ctx
 * @param {{reportAction: Function}} deps
 * @returns {object}
 */
export function createServerPickerController(ctx, deps) {
  const reportAction = typeof deps?.reportAction === "function" ? deps.reportAction : () => {};
  const detachedPickerModes = Object.freeze({
    settings: "settings",
    profile: "profile",
  });
  const detachedPickerClasses = ["is-settings-detached", "is-profile-detached"];
  const settingsDetachedTitle = String(
    ctx.elements.editPanelServerLabel?.textContent || "Settings",
  ).trim() || "Settings";
  const settingsDetachedAriaLabel = String(
    ctx.elements.editPanelServerDropdownToggle?.getAttribute("aria-label") || "Open settings",
  ).trim() || "Open settings";
  const getEditPanelPickerMode = () => String(
    ctx.elements.editPanelServerDropdown?.dataset?.pickerContent || "",
  ).trim().toLowerCase();
  const isEditPanelSettingsMode = () => {
    const mode = getEditPanelPickerMode();
    return mode === detachedPickerModes.settings || mode === detachedPickerModes.profile;
  };
  const resolveDetachedPickerClass = () => (
    getEditPanelPickerMode() === detachedPickerModes.profile
      ? "is-profile-detached"
      : "is-settings-detached"
  );
  const getDetachedPickerTitle = () => (
    getEditPanelPickerMode() === detachedPickerModes.profile
      ? "Profile"
      : settingsDetachedTitle
  );
  const getDetachedPickerAriaLabel = () => (
    getEditPanelPickerMode() === detachedPickerModes.profile
      ? "Open profile"
      : settingsDetachedAriaLabel
  );

  const applyEditPanelSettingsModeDefaults = () => {
    if (!isEditPanelSettingsMode()) {
      return;
    }
    if (ctx.elements.editPanelServerDropdownToggle) {
      ctx.elements.editPanelServerDropdownToggle.disabled = false;
      ctx.elements.editPanelServerDropdownToggle.setAttribute("aria-disabled", "false");
      ctx.elements.editPanelServerDropdownToggle.setAttribute("aria-haspopup", "dialog");
      ctx.elements.editPanelServerDropdownToggle.setAttribute("aria-label", getDetachedPickerAriaLabel());
    }
    if (ctx.elements.editPanelServerDropdown) {
      ctx.elements.editPanelServerDropdown.style.pointerEvents = "";
    }
    if (ctx.elements.editPanelServerLabel) {
      ctx.elements.editPanelServerLabel.textContent = getDetachedPickerTitle();
    }
    if (ctx.elements.editPanelServerSub) {
      ctx.elements.editPanelServerSub.textContent = "";
    }
  };
  const settingsPickerPortal = {
    detached: false,
    panelParent: null,
    panelNextSibling: null,
    backdropParent: null,
    backdropNextSibling: null,
  };
  const clearDetachedPickerClasses = (node) => {
    if (!(node instanceof HTMLElement)) {
      return;
    }
    detachedPickerClasses.forEach((className) => {
      node.classList.remove(className);
    });
  };
  const syncDetachedPickerPortalClass = () => {
    if (!settingsPickerPortal.detached) {
      return;
    }
    const activeClass = resolveDetachedPickerClass();
    const panel = ctx.elements.editPanelServerPickerPanel;
    const backdrop = ctx.elements.editPanelServerPickerBackdrop;
    clearDetachedPickerClasses(panel);
    clearDetachedPickerClasses(backdrop);
    panel?.classList.add(activeClass);
    backdrop?.classList.add(activeClass);
  };
  const setEditPanelPickerMode = (mode) => {
    const normalized = String(mode || "").trim().toLowerCase();
    const safeMode = normalized === detachedPickerModes.profile
      ? detachedPickerModes.profile
      : detachedPickerModes.settings;
    if (ctx.elements.editPanelServerDropdown) {
      ctx.elements.editPanelServerDropdown.dataset.pickerContent = safeMode;
    }
    syncDetachedPickerPortalClass();
  };
  let settingsPortalDetachTimer = 0;
  const clearSettingsPortalDetachTimer = () => {
    if (!settingsPortalDetachTimer) {
      return;
    }
    window.clearTimeout(settingsPortalDetachTimer);
    settingsPortalDetachTimer = 0;
  };
  const restoreNodeToOriginalParent = (node, parent, nextSibling) => {
    if (!(node instanceof HTMLElement) || !(parent instanceof HTMLElement)) {
      return;
    }
    if (nextSibling instanceof Node && nextSibling.parentNode === parent) {
      parent.insertBefore(node, nextSibling);
      return;
    }
    parent.appendChild(node);
  };
  const attachEditPanelSettingsPortal = () => {
    clearSettingsPortalDetachTimer();
    if (!isEditPanelSettingsMode() || settingsPickerPortal.detached || !(document.body instanceof HTMLElement)) {
      return;
    }
    const panel = ctx.elements.editPanelServerPickerPanel;
    const backdrop = ctx.elements.editPanelServerPickerBackdrop;
    if (panel?.parentNode instanceof HTMLElement) {
      settingsPickerPortal.panelParent = panel.parentNode;
      settingsPickerPortal.panelNextSibling = panel.nextSibling;
    }
    if (backdrop?.parentNode instanceof HTMLElement) {
      settingsPickerPortal.backdropParent = backdrop.parentNode;
      settingsPickerPortal.backdropNextSibling = backdrop.nextSibling;
    }
    if (panel && panel.parentNode !== document.body) {
      document.body.appendChild(panel);
    }
    if (backdrop && backdrop.parentNode !== document.body) {
      document.body.appendChild(backdrop);
    }
    const detachedClass = resolveDetachedPickerClass();
    clearDetachedPickerClasses(panel);
    clearDetachedPickerClasses(backdrop);
    panel?.classList.add(detachedClass);
    backdrop?.classList.add(detachedClass);
    settingsPickerPortal.detached = true;
  };
  const detachEditPanelSettingsPortal = () => {
    clearSettingsPortalDetachTimer();
    if (!settingsPickerPortal.detached) {
      return;
    }
    const panel = ctx.elements.editPanelServerPickerPanel;
    const backdrop = ctx.elements.editPanelServerPickerBackdrop;
    clearDetachedPickerClasses(panel);
    clearDetachedPickerClasses(backdrop);
    restoreNodeToOriginalParent(
      panel,
      settingsPickerPortal.panelParent,
      settingsPickerPortal.panelNextSibling,
    );
    restoreNodeToOriginalParent(
      backdrop,
      settingsPickerPortal.backdropParent,
      settingsPickerPortal.backdropNextSibling,
    );
    settingsPickerPortal.detached = false;
  };
  const clearEditPanelPickerGeometry = () => {
    ctx.elements.editPanelServerDropdown?.style.removeProperty("--picker-inset-left");
    ctx.elements.editPanelServerDropdown?.style.removeProperty("--picker-inset-right");
    ctx.elements.editPanelServerDropdown?.style.removeProperty("--picker-fixed-left");
    ctx.elements.editPanelServerDropdown?.style.removeProperty("--picker-fixed-right");
    ctx.elements.editPanelServerDropdown?.style.removeProperty("--picker-full-height");
    ctx.elements.editPanelServerDropdown?.style.removeProperty("--picker-close-shift");
    ctx.elements.editPanelServerPickerPanel?.style.removeProperty("--picker-fixed-left");
    ctx.elements.editPanelServerPickerPanel?.style.removeProperty("--picker-fixed-right");
    ctx.elements.editPanelServerPickerPanel?.style.removeProperty("--picker-full-height");
    ctx.elements.editPanelServerPickerPanel?.style.removeProperty("--picker-close-shift");
  };
  const getRectIfVisible = (node) => {
    if (!(node instanceof HTMLElement)) {
      return null;
    }
    const rect = node.getBoundingClientRect();
    if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height)) {
      return null;
    }
    if (rect.width <= 1 || rect.height <= 1) {
      return null;
    }
    return rect;
  };
  const getDetachedPickerAnchorRect = () => {
    const mode = getEditPanelPickerMode();
    const modeScreenId = mode === detachedPickerModes.profile ? "profile" : "settings";
    const modeHero = document.querySelector(`.screen[data-screen='${modeScreenId}'] .hero.panel`);
    const modeHeroRect = getRectIfVisible(modeHero);
    if (modeHeroRect) {
      return modeHeroRect;
    }
    const activeScreenId = String(
      document.querySelector(".navbar [data-nav].is-active")?.dataset?.nav || "",
    ).trim().toLowerCase();
    if (activeScreenId) {
      const activeHero = document.querySelector(`.screen[data-screen='${activeScreenId}'] .hero.panel`);
      const activeHeroRect = getRectIfVisible(activeHero);
      if (activeHeroRect) {
        return activeHeroRect;
      }
    }
    return null;
  };

  const getStoredServerUrl = () => readStorage(SELECTED_SERVER_STORAGE_KEY);

  const storeSelectedServerUrl = (url) => {
    if (url) {
      writeStorage(SELECTED_SERVER_STORAGE_KEY, String(url));
      return;
    }
    removeStorage(SELECTED_SERVER_STORAGE_KEY);
  };

  const decodeFragment = (value) => {
    if (!value) {
      return "";
    }
    try {
      return decodeURIComponent(value);
    } catch (_) {
      return value;
    }
  };

  const isRegionalIndicator = (codePoint) => Number.isFinite(codePoint) && codePoint >= 0x1f1e6 && codePoint <= 0x1f1ff;

  const isEmojiLike = (codePoint) => {
    if (!Number.isFinite(codePoint)) {
      return false;
    }
    return (
      (codePoint >= 0x1f300 && codePoint <= 0x1faff)
      || (codePoint >= 0x2600 && codePoint <= 0x26ff)
      || (codePoint >= 0x2700 && codePoint <= 0x27bf)
      || (codePoint >= 0x2300 && codePoint <= 0x23ff)
      || (codePoint >= 0x2b00 && codePoint <= 0x2bff)
    );
  };

  const extractFlagAndName = (fragment) => {
    const value = String(fragment || "").trim();
    if (!value) {
      return { flag: "", name: "", host: "" };
    }

    const chars = Array.from(value);
    let countryCode = "";
    const cleanChars = [];

    for (let i = 0; i < chars.length; i += 1) {
      const cp = chars[i].codePointAt(0);
      if (isRegionalIndicator(cp)) {
        const nextCp = chars[i + 1]?.codePointAt(0);
        if (isRegionalIndicator(nextCp) && !countryCode) {
          countryCode = String.fromCharCode(cp - 0x1f1e6 + 97)
            + String.fromCharCode(nextCp - 0x1f1e6 + 97);
          i += 1;
        }
        continue;
      }
      if (isEmojiLike(cp) || cp === 0xfe0f || cp === 0x200d) {
        continue;
      }
      cleanChars.push(chars[i]);
    }

    const cleaned = cleanChars.join("").trim();
    const parts = cleaned.split("|").map((s) => s.trim()).filter(Boolean);

    return {
      flag: countryCode,
      name: parts[0] || "",
      host: parts.slice(1).join(" ").trim(),
    };
  };

  const createFlagIcon = (countryCode) => {
    const img = document.createElement("img");
    img.src = countryCode
      ? `./resources/flags/${countryCode}.svg`
      : "./resources/connection.svg";
    img.alt = "";
    img.className = "item-icon item-flag";
    img.draggable = false;
    return img;
  };

  const getServerFallbackName = (vlessUrl) => {
    try {
      const parsed = new URL(vlessUrl);
      if (parsed.host) {
        return parsed.host;
      }
    } catch (_) {
      const fallbackMatch = String(vlessUrl || "").match(/@([^/?#]+)/);
      if (fallbackMatch?.[1]) {
        return fallbackMatch[1];
      }
    }
    return "Сервер";
  };

  const parseVlessServer = (line) => {
    const url = String(line || "").trim();
    if (!/^vless:\/\//i.test(url)) {
      return null;
    }
    const hashIndex = url.indexOf("#");
    const rawFragment = hashIndex >= 0 ? url.slice(hashIndex + 1) : "";
    const decodedFragment = decodeFragment(rawFragment);
    const fallbackName = getServerFallbackName(url);

    if (!decodedFragment) {
      return { url, flag: "", name: fallbackName, host: "" };
    }

    const parsed = extractFlagAndName(decodedFragment);
    return {
      url,
      flag: parsed.flag || "",
      name: parsed.name || fallbackName,
      host: parsed.host || "",
    };
  };

  const parseServersText = (rawText) => {
    const result = [];
    const seen = new Set();
    const lines = String(rawText || "").split(/\r?\n/);
    lines.forEach((line) => {
      const trimmed = String(line || "").trim();
      if (!trimmed || !/^vless:\/\//i.test(trimmed)) {
        return;
      }
      const parsed = parseVlessServer(trimmed);
      if (!parsed || seen.has(parsed.url)) {
        return;
      }
      seen.add(parsed.url);
      result.push(parsed);
    });
    return result;
  };

  const renderServerFullListPlaceholder = (message) => {
    if (!ctx.elements.serverFullList) {
      return;
    }
    ctx.elements.serverFullList.innerHTML = "";
    const note = document.createElement("p");
    note.className = "fullEditHint";
    note.textContent = message || "Серверы недоступны";
    ctx.elements.serverFullList.appendChild(note);
  };

  const renderServerFullList = () => {
    if (!ctx.elements.serverFullList) {
      return;
    }
    if (!ctx.state.servers.length) {
      renderServerFullListPlaceholder("Серверы недоступны");
      return;
    }
    ctx.elements.serverFullList.innerHTML = "";
    ctx.state.servers.forEach((server) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "fullServerItem";
      if (server.url === ctx.state.serverUrl) {
        button.classList.add("is-selected");
      }

      const icon = createFlagIcon(server.flag);
      const meta = document.createElement("span");
      meta.className = "fullServerMeta";
      const title = document.createElement("span");
      title.className = "item-title";
      title.textContent = server.name || "Сервер";
      const host = document.createElement("span");
      host.className = "fullServerHost";
      host.textContent = server.host || "Обычный VPN туннель";

      meta.appendChild(title);
      meta.appendChild(host);
      button.appendChild(icon);
      button.appendChild(meta);
      button.addEventListener("click", () => {
        selectServer(server.url);
      });
      ctx.elements.serverFullList.appendChild(button);
    });
  };

  const updateServerDropdownLabel = (server) => {
    if (ctx.elements.serverFlag) {
      const img = document.createElement("img");
      img.src = server?.flag
        ? `./resources/flags/${server.flag}.svg`
        : "./resources/connection.svg";
      img.alt = "";
      img.className = "item-flag";
      img.draggable = false;
      ctx.elements.serverFlag.textContent = "";
      ctx.elements.serverFlag.appendChild(img);
    }
    if (ctx.elements.serverLabel) {
      ctx.elements.serverLabel.textContent = server?.name || "Выберите сервер";
    }
    if (ctx.elements.serverSub) {
      ctx.elements.serverSub.textContent = "";
    }
  };

  const updateEditPanelServerDropdownLabel = (server) => {
    if (isEditPanelSettingsMode()) {
      applyEditPanelSettingsModeDefaults();
      return;
    }
    if (ctx.elements.editPanelServerFlag) {
      const img = document.createElement("img");
      img.src = server?.flag
        ? `./resources/flags/${server.flag}.svg`
        : "./resources/connection.svg";
      img.alt = "";
      img.className = "item-flag";
      img.draggable = false;
      ctx.elements.editPanelServerFlag.textContent = "";
      ctx.elements.editPanelServerFlag.appendChild(img);
    }
    if (ctx.elements.editPanelServerLabel) {
      ctx.elements.editPanelServerLabel.textContent = server?.name || "Выберите сервер";
    }
    if (ctx.elements.editPanelServerSub) {
      ctx.elements.editPanelServerSub.textContent = "";
    }
  };

  const setServerDropdownDisabled = (disabled) => {
    if (!ctx.elements.serverDropdownToggle) {
      return;
    }
    const safeDisabled = Boolean(disabled);
    ctx.elements.serverDropdownToggle.disabled = safeDisabled;
    ctx.elements.serverDropdownToggle.setAttribute("aria-disabled", safeDisabled ? "true" : "false");
    if (ctx.elements.serverDropdown) {
      ctx.elements.serverDropdown.style.pointerEvents = safeDisabled ? "none" : "";
    }
    if (safeDisabled) {
      toggleServerDropdown(false);
    }
  };

  const setEditPanelServerDropdownDisabled = (disabled) => {
    if (!ctx.elements.editPanelServerDropdownToggle) {
      return;
    }
    if (isEditPanelSettingsMode()) {
      applyEditPanelSettingsModeDefaults();
      return;
    }
    const safeDisabled = Boolean(disabled);
    ctx.elements.editPanelServerDropdownToggle.disabled = safeDisabled;
    ctx.elements.editPanelServerDropdownToggle.setAttribute("aria-disabled", safeDisabled ? "true" : "false");
    if (ctx.elements.editPanelServerDropdown) {
      ctx.elements.editPanelServerDropdown.style.pointerEvents = safeDisabled ? "none" : "";
    }
    if (safeDisabled) {
      toggleEditPanelServerDropdown(false);
    }
  };

  const getServerDropdownOptions = () => {
    if (!ctx.elements.serverMenu) {
      return [];
    }
    return Array.from(ctx.elements.serverMenu.querySelectorAll(".dropdown-item[role='option']"));
  };

  const getEditPanelServerDropdownOptions = () => {
    if (!ctx.elements.editPanelServerMenu) {
      return [];
    }
    return Array.from(ctx.elements.editPanelServerMenu.querySelectorAll(".dropdown-item[role='option']"));
  };

  const getSelectedServerOptionIndex = (options) => {
    const list = Array.isArray(options) ? options : getServerDropdownOptions();
    return list.findIndex((option) => option.getAttribute("aria-selected") === "true");
  };

  const getSelectedEditPanelServerOptionIndex = (options) => {
    const list = Array.isArray(options) ? options : getEditPanelServerDropdownOptions();
    return list.findIndex((option) => option.getAttribute("aria-selected") === "true");
  };

  const syncServerDropdownOptionFocus = (activeIndex) => {
    const options = getServerDropdownOptions();
    if (!options.length) {
      if (ctx.elements.serverMenu) {
        ctx.elements.serverMenu.removeAttribute("aria-activedescendant");
      }
      return -1;
    }

    const fallbackIndex = getSelectedServerOptionIndex(options);
    let nextIndex = Number.isInteger(activeIndex) ? activeIndex : fallbackIndex;
    if (nextIndex < 0) {
      nextIndex = 0;
    }
    if (nextIndex >= options.length) {
      nextIndex = options.length - 1;
    }

    options.forEach((option, index) => {
      option.tabIndex = index === nextIndex ? 0 : -1;
    });

    const activeOption = options[nextIndex];
    if (ctx.elements.serverMenu) {
      if (activeOption?.id) {
        ctx.elements.serverMenu.setAttribute("aria-activedescendant", activeOption.id);
      } else {
        ctx.elements.serverMenu.removeAttribute("aria-activedescendant");
      }
    }
    return nextIndex;
  };

  const syncEditPanelServerDropdownOptionFocus = (activeIndex) => {
    const options = getEditPanelServerDropdownOptions();
    if (!options.length) {
      if (ctx.elements.editPanelServerMenu) {
        ctx.elements.editPanelServerMenu.removeAttribute("aria-activedescendant");
      }
      return -1;
    }

    const fallbackIndex = getSelectedEditPanelServerOptionIndex(options);
    let nextIndex = Number.isInteger(activeIndex) ? activeIndex : fallbackIndex;
    if (nextIndex < 0) {
      nextIndex = 0;
    }
    if (nextIndex >= options.length) {
      nextIndex = options.length - 1;
    }

    options.forEach((option, index) => {
      option.tabIndex = index === nextIndex ? 0 : -1;
    });

    const activeOption = options[nextIndex];
    if (ctx.elements.editPanelServerMenu) {
      if (activeOption?.id) {
        ctx.elements.editPanelServerMenu.setAttribute("aria-activedescendant", activeOption.id);
      } else {
        ctx.elements.editPanelServerMenu.removeAttribute("aria-activedescendant");
      }
    }
    return nextIndex;
  };

  const focusServerDropdownOption = (activeIndex) => {
    const index = syncServerDropdownOptionFocus(activeIndex);
    if (index < 0) {
      return;
    }
    const options = getServerDropdownOptions();
    const option = options[index];
    if (!option) {
      return;
    }
    option.focus({ preventScroll: true });
    option.scrollIntoView({ block: "nearest" });
  };

  const focusEditPanelServerDropdownOption = (activeIndex) => {
    const index = syncEditPanelServerDropdownOptionFocus(activeIndex);
    if (index < 0) {
      return;
    }
    const options = getEditPanelServerDropdownOptions();
    const option = options[index];
    if (!option) {
      return;
    }
    option.focus({ preventScroll: true });
    option.scrollIntoView({ block: "nearest" });
  };

  const handleServerMenuKeydown = (event) => {
    if (!ctx.elements.serverDropdown?.classList.contains("is-open")) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      toggleServerDropdown(false);
      ctx.elements.serverDropdownToggle?.focus();
      return;
    }
    const options = getServerDropdownOptions();
    if (!options.length) {
      return;
    }

    const focusedIndex = options.findIndex((option) => option === document.activeElement);
    const selectedIndex = getSelectedServerOptionIndex(options);
    const currentIndex = focusedIndex >= 0 ? focusedIndex : (selectedIndex >= 0 ? selectedIndex : 0);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusServerDropdownOption((currentIndex + 1) % options.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      focusServerDropdownOption((currentIndex - 1 + options.length) % options.length);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focusServerDropdownOption(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      focusServerDropdownOption(options.length - 1);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const targetOption = options[currentIndex];
      const serverUrl = targetOption?.dataset.serverUrl || "";
      if (serverUrl) {
        selectServer(serverUrl);
        toggleServerDropdown(false);
        ctx.elements.serverDropdownToggle?.focus();
      }
    }
  };

  const handleEditPanelServerMenuKeydown = (event) => {
    if (!ctx.elements.editPanelServerDropdown?.classList.contains("is-open")) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      toggleEditPanelServerDropdown(false);
      ctx.elements.editPanelServerDropdownToggle?.focus();
      return;
    }
    const options = getEditPanelServerDropdownOptions();
    if (!options.length) {
      return;
    }

    const focusedIndex = options.findIndex((option) => option === document.activeElement);
    const selectedIndex = getSelectedEditPanelServerOptionIndex(options);
    const currentIndex = focusedIndex >= 0 ? focusedIndex : (selectedIndex >= 0 ? selectedIndex : 0);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusEditPanelServerDropdownOption((currentIndex + 1) % options.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      focusEditPanelServerDropdownOption((currentIndex - 1 + options.length) % options.length);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focusEditPanelServerDropdownOption(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      focusEditPanelServerDropdownOption(options.length - 1);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const targetOption = options[currentIndex];
      const serverUrl = targetOption?.dataset.serverUrl || "";
      if (serverUrl) {
        selectServer(serverUrl);
        toggleEditPanelServerDropdown(false);
        ctx.elements.editPanelServerDropdownToggle?.focus();
      }
    }
  };

  const renderServerDropdown = () => {
    if (!ctx.elements.serverMenu) {
      return;
    }
    ctx.elements.serverMenu.innerHTML = "";
    ctx.state.servers.forEach((server, index) => {
      const label = document.createElement("label");
      label.className = "dropdown-item";
      label.id = `server-option-${index}`;
      label.tabIndex = -1;
      label.dataset.serverUrl = server.url;
      if (server.url === ctx.state.serverUrl) {
        label.classList.add("is-selected");
      }
      label.setAttribute("role", "option");
      label.setAttribute("aria-selected", server.url === ctx.state.serverUrl ? "true" : "false");

      const input = document.createElement("input");
      input.type = "radio";
      input.name = "server";
      input.value = server.url;
      input.checked = server.url === ctx.state.serverUrl;

      const icon = createFlagIcon(server.flag);
      const meta = document.createElement("span");
      meta.className = "server-dropdown-meta";
      const title = document.createElement("span");
      title.className = "item-title";
      title.textContent = server.name || "Сервер";
      const host = document.createElement("span");
      host.className = "server-dropdown-host";
      host.textContent = server.host || "Обычный VPN туннель";
      const ping = document.createElement("span");
      ping.className = "server-dropdown-ping";
      const pingValue = Number(server?.pingMs ?? server?.ping ?? server?.latency);
      if (Number.isFinite(pingValue) && pingValue > 0) {
        ping.textContent = `${Math.round(pingValue)}ms`;
        ping.dataset.empty = "false";
      } else {
        ping.textContent = "—";
        ping.dataset.empty = "true";
      }

      meta.appendChild(title);
      meta.appendChild(host);
      label.appendChild(input);
      label.appendChild(icon);
      label.appendChild(meta);
      label.appendChild(ping);
      label.addEventListener("click", () => {
        selectServer(server.url);
        toggleServerDropdown(false);
        ctx.elements.serverDropdownToggle?.focus();
      });
      ctx.elements.serverMenu.appendChild(label);
    });
    syncServerDropdownOptionFocus();
  };

  const renderEditPanelServerDropdown = () => {
    if (!ctx.elements.editPanelServerMenu) {
      return;
    }
    if (isEditPanelSettingsMode()) {
      return;
    }
    ctx.elements.editPanelServerMenu.innerHTML = "";
    ctx.state.servers.forEach((server, index) => {
      const label = document.createElement("label");
      label.className = "dropdown-item";
      label.id = `edit-panel-server-option-${index}`;
      label.tabIndex = -1;
      label.dataset.serverUrl = server.url;
      if (server.url === ctx.state.serverUrl) {
        label.classList.add("is-selected");
      }
      label.setAttribute("role", "option");
      label.setAttribute("aria-selected", server.url === ctx.state.serverUrl ? "true" : "false");

      const input = document.createElement("input");
      input.type = "radio";
      input.name = "edit-panel-server";
      input.value = server.url;
      input.checked = server.url === ctx.state.serverUrl;

      const icon = createFlagIcon(server.flag);
      const meta = document.createElement("span");
      meta.className = "server-dropdown-meta";
      const title = document.createElement("span");
      title.className = "item-title";
      title.textContent = server.name || "Сервер";
      const host = document.createElement("span");
      host.className = "server-dropdown-host";
      host.textContent = server.host || "Обычный VPN туннель";
      const ping = document.createElement("span");
      ping.className = "server-dropdown-ping";
      const pingValue = Number(server?.pingMs ?? server?.ping ?? server?.latency);
      if (Number.isFinite(pingValue) && pingValue > 0) {
        ping.textContent = `${Math.round(pingValue)}ms`;
        ping.dataset.empty = "false";
      } else {
        ping.textContent = "—";
        ping.dataset.empty = "true";
      }

      meta.appendChild(title);
      meta.appendChild(host);
      label.appendChild(input);
      label.appendChild(icon);
      label.appendChild(meta);
      label.appendChild(ping);
      label.addEventListener("click", () => {
        selectServer(server.url);
        toggleEditPanelServerDropdown(false);
        ctx.elements.editPanelServerDropdownToggle?.focus();
      });
      ctx.elements.editPanelServerMenu.appendChild(label);
    });
    syncEditPanelServerDropdownOptionFocus();
  };

  const selectServer = (serverUrl, options = {}) => {
    const server = ctx.state.servers.find((item) => item.url === serverUrl);
    if (!server) {
      return;
    }
    const changed = ctx.state.serverUrl !== server.url;
    ctx.state.serverUrl = server.url;
    updateServerDropdownLabel(server);
    updateEditPanelServerDropdownLabel(server);
    renderServerDropdown();
    renderEditPanelServerDropdown();
    renderServerFullList();
    storeSelectedServerUrl(server.url);
    if (!options.skipNativeSync) {
      try {
        const bridgeApps = window.ZNET_BRIDGE?.apps;
        if (bridgeApps && typeof bridgeApps.select === "function") {
          void bridgeApps.select(server.url).catch(() => {});
        }
      } catch (_) {
        // no-op
      }
    }
    if (!options.skipTelemetry && changed) {
      reportAction("select-server", {
        serverUrl: server.url,
        serverName: server.name,
        serverFlag: server.flag,
      });
    }
  };

  const renderServerUnavailable = () => {
    ctx.state.servers = [];
    ctx.state.serverUrl = null;

    if (ctx.elements.serverMenu) {
      ctx.elements.serverMenu.innerHTML = "";
      ctx.elements.serverMenu.removeAttribute("aria-activedescendant");
    }
    if (ctx.elements.editPanelServerMenu && !isEditPanelSettingsMode()) {
      ctx.elements.editPanelServerMenu.innerHTML = "";
      ctx.elements.editPanelServerMenu.removeAttribute("aria-activedescendant");
    }

    renderServerFullListPlaceholder("Серверы недоступны");
    updateServerDropdownLabel({ flag: "", name: "Серверы недоступны" });
    updateEditPanelServerDropdownLabel({ flag: "", name: "Серверы недоступны" });
    setServerDropdownDisabled(true);
    setEditPanelServerDropdownDisabled(true);
    storeSelectedServerUrl("");
  };

  const syncPanelBackgroundClip = (panel) => {
    if (!panel) {
      return;
    }
    const bgFrame = panel.querySelector(".accountGrid-bgFrame");
    if (!bgFrame) {
      return;
    }

    let bottomOffset = 0;
    const controls = panel.querySelector(".connectionControls");
    if (controls) {
      const style = window.getComputedStyle(controls);
      const isVisible = style.display !== "none" && style.visibility !== "hidden";
      if (isVisible) {
        const panelRect = panel.getBoundingClientRect();
        const controlsRect = controls.getBoundingClientRect();
        if (Number.isFinite(panelRect.bottom) && Number.isFinite(controlsRect.top)) {
          bottomOffset = Math.max(0, panelRect.bottom - controlsRect.top);
        }
      }
    }
    panel.style.setProperty("--connection-bg-bottom-offset", `${Math.round(bottomOffset)}px`);
  };

  const syncConnectionBackgroundClip = () => {
    syncPanelBackgroundClip(ctx.elements.connectionPanel);
    syncPanelBackgroundClip(ctx.elements.editPanelConnectionPanel);
  };

  const scheduleConnectionBackgroundClipSync = () => {
    window.requestAnimationFrame(() => {
      syncConnectionBackgroundClip();
    });
  };

  const initServerDropdown = async () => {
    const hasConnectionPicker = Boolean(ctx.elements.serverDropdown && ctx.elements.serverDropdownToggle && ctx.elements.serverMenu);
    const hasEditPanelPicker = Boolean(
      ctx.elements.editPanelServerDropdown
      && ctx.elements.editPanelServerDropdownToggle
      && ctx.elements.editPanelServerMenu,
    );
    if (!hasConnectionPicker && !hasEditPanelPicker) {
      return;
    }
    applyEditPanelSettingsModeDefaults();

    renderServerFullListPlaceholder("Загрузка серверов...");
    updateServerDropdownLabel({ flag: "", name: "Загрузка серверов..." });
    updateEditPanelServerDropdownLabel({ flag: "", name: "Загрузка серверов..." });
    setServerDropdownDisabled(true);
    setEditPanelServerDropdownDisabled(true);

    const hardcodedText = String(ctx.hardcodedServersTxt || "").trim();
    if (hardcodedText) {
      const parsedHardcodedServers = parseServersText(hardcodedText);
      if (parsedHardcodedServers.length) {
        ctx.state.servers = parsedHardcodedServers;
        setServerDropdownDisabled(false);
        setEditPanelServerDropdownDisabled(false);
        const storedUrl = getStoredServerUrl();
        const preferredServer = ctx.state.servers.find((item) => item.url === storedUrl) || ctx.state.servers[0];
        selectServer(preferredServer.url, { skipTelemetry: true });
        return;
      }
    }

    if (!ctx.serversUrl) {
      renderServerUnavailable();
      return;
    }

    try {
      const response = await fetch(ctx.serversUrl, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Servers list request failed: ${response.status}`);
      }
      const payload = await response.text();
      const parsedServers = parseServersText(payload);
      if (!parsedServers.length) {
        renderServerUnavailable();
        return;
      }

      ctx.state.servers = parsedServers;
      setServerDropdownDisabled(false);
      setEditPanelServerDropdownDisabled(false);
      const storedUrl = getStoredServerUrl();
      const preferredServer = ctx.state.servers.find((item) => item.url === storedUrl) || ctx.state.servers[0];
      selectServer(preferredServer.url, { skipTelemetry: true });
    } catch (error) {
      console.warn("Failed to load server list", error);
      renderServerUnavailable();
    }
  };

  const toggleServerDropdown = (force) => {
    if (!ctx.elements.serverDropdown || !ctx.elements.serverDropdownToggle) {
      return;
    }
    const isOpen = typeof force === "boolean"
      ? force
      : !ctx.elements.serverDropdown.classList.contains("is-open");
    if (isOpen && (ctx.elements.serverDropdownToggle.disabled || !ctx.state.servers.length)) {
      return;
    }

    if (isOpen && ctx.elements.editPanelServerDropdown?.classList.contains("is-open")) {
      toggleEditPanelServerDropdown(false);
    }

    if (isOpen && ctx.elements.serverMenu) {
      const heroPanel = ctx.elements.serverDropdown.closest(".hero.panel");
      const heroRect = heroPanel?.getBoundingClientRect();
      const dropdownRect = ctx.elements.serverDropdown.getBoundingClientRect();
      if (heroRect) {
        const leftOffset = dropdownRect.left - heroRect.left;
        const rightOffset = heroRect.right - dropdownRect.right;
        const fullHeight = dropdownRect.top - heroRect.top;
        ctx.elements.serverDropdown.style.setProperty("--picker-inset-left", `-${leftOffset}px`);
        ctx.elements.serverDropdown.style.setProperty("--picker-inset-right", `-${rightOffset}px`);
        ctx.elements.serverDropdown.style.setProperty("--picker-full-height", `${fullHeight}px`);
        ctx.elements.connectionPanel?.style.setProperty("--connection-bg-shift", `${fullHeight}px`);
      }
      ctx.elements.connectionPanel?.classList.add("is-picker-open");
      syncServerDropdownOptionFocus();
    } else if (!isOpen) {
      ctx.elements.serverDropdown.style.removeProperty("--picker-inset-left");
      ctx.elements.serverDropdown.style.removeProperty("--picker-inset-right");
      ctx.elements.serverDropdown.style.removeProperty("--picker-full-height");
      ctx.elements.connectionPanel?.classList.remove("is-picker-open");
      ctx.elements.connectionPanel?.style.removeProperty("--connection-bg-shift");
      syncServerDropdownOptionFocus();
      ctx.elements.serverMenu?.removeAttribute("aria-activedescendant");
    }

    ctx.elements.serverDropdown.classList.toggle("is-open", isOpen);
    ctx.elements.serverDropdownToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    if (ctx.elements.serverPickerPanel) {
      ctx.elements.serverPickerPanel.setAttribute("aria-hidden", isOpen ? "false" : "true");
    }
    if (ctx.elements.serverPickerBackdrop) {
      ctx.elements.serverPickerBackdrop.setAttribute("aria-hidden", isOpen ? "false" : "true");
    }
    scheduleConnectionBackgroundClipSync();
  };

  const toggleEditPanelServerDropdown = (force) => {
    if (!ctx.elements.editPanelServerDropdown || !ctx.elements.editPanelServerDropdownToggle) {
      return;
    }
    const settingsMode = isEditPanelSettingsMode();
    const isOpen = typeof force === "boolean"
      ? force
      : !ctx.elements.editPanelServerDropdown.classList.contains("is-open");
    if (isOpen && !settingsMode && (ctx.elements.editPanelServerDropdownToggle.disabled || !ctx.state.servers.length)) {
      return;
    }

    if (isOpen && ctx.elements.serverDropdown?.classList.contains("is-open")) {
      toggleServerDropdown(false);
    }

    if (isOpen && ctx.elements.editPanelServerMenu) {
      if (settingsMode) {
        attachEditPanelSettingsPortal();
      }
      const heroPanel = ctx.elements.editPanelServerDropdown.closest(".hero.panel");
      const heroRect = getRectIfVisible(heroPanel);
      const dropdownRect = ctx.elements.editPanelServerDropdown.getBoundingClientRect();
      const detachedAnchorRect = settingsMode
        ? (getDetachedPickerAnchorRect() || heroRect || dropdownRect)
        : heroRect;
      const fullHeight = settingsMode
        ? Math.max(0, dropdownRect.top)
        : (heroRect ? Math.max(0, dropdownRect.top - heroRect.top) : Math.max(0, dropdownRect.top));
      if (heroRect) {
        const leftOffset = dropdownRect.left - heroRect.left;
        const rightOffset = heroRect.right - dropdownRect.right;
        ctx.elements.editPanelServerDropdown.style.setProperty("--picker-inset-left", `-${leftOffset}px`);
        ctx.elements.editPanelServerDropdown.style.setProperty("--picker-inset-right", `-${rightOffset}px`);
      }
      if (settingsMode) {
        const viewportWidth = Math.max(
          Number(window.innerWidth) || 0,
          Number(document.documentElement?.clientWidth) || 0,
        );
        const viewportHeight = Math.max(
          Number(window.innerHeight) || 0,
          Number(document.documentElement?.clientHeight) || 0,
        );
        let anchorLeft = Number.isFinite(detachedAnchorRect?.left)
          ? detachedAnchorRect.left
          : dropdownRect.left;
        let anchorRight = Number.isFinite(detachedAnchorRect?.right)
          ? detachedAnchorRect.right
          : dropdownRect.right;
        anchorLeft = Math.max(0, Math.min(viewportWidth, Math.round(anchorLeft)));
        anchorRight = Math.max(0, Math.min(viewportWidth, Math.round(anchorRight)));
        if ((anchorRight - anchorLeft) < 32) {
          anchorLeft = 0;
          anchorRight = viewportWidth;
        }
        const fixedLeft = anchorLeft;
        const fixedRight = Math.max(0, viewportWidth - anchorRight);
        ctx.elements.editPanelServerDropdown.style.setProperty("--picker-fixed-left", `${fixedLeft}px`);
        ctx.elements.editPanelServerDropdown.style.setProperty("--picker-fixed-right", `${fixedRight}px`);
        ctx.elements.editPanelServerDropdown.style.setProperty("--picker-close-shift", `${viewportHeight}px`);
        ctx.elements.editPanelServerPickerPanel?.style.setProperty("--picker-fixed-left", `${fixedLeft}px`);
        ctx.elements.editPanelServerPickerPanel?.style.setProperty("--picker-fixed-right", `${fixedRight}px`);
        ctx.elements.editPanelServerPickerPanel?.style.setProperty("--picker-close-shift", `${viewportHeight}px`);
      }
      ctx.elements.editPanelServerDropdown.style.setProperty("--picker-full-height", `${fullHeight}px`);
      ctx.elements.editPanelServerPickerPanel?.style.setProperty("--picker-full-height", `${fullHeight}px`);
      if (!settingsMode) {
        ctx.elements.editPanelConnectionPanel?.style.setProperty("--connection-bg-shift", `${fullHeight}px`);
        ctx.elements.editPanelConnectionPanel?.classList.add("is-picker-open");
      } else {
        ctx.elements.editPanelConnectionPanel?.classList.remove("is-picker-open");
        ctx.elements.editPanelConnectionPanel?.style.removeProperty("--connection-bg-shift");
      }
      if (!settingsMode) {
        syncEditPanelServerDropdownOptionFocus();
      } else {
        ctx.elements.editPanelServerMenu?.removeAttribute("aria-activedescendant");
      }
    } else if (!isOpen) {
      if (!settingsMode) {
        clearEditPanelPickerGeometry();
      }
      ctx.elements.editPanelConnectionPanel?.classList.remove("is-picker-open");
      ctx.elements.editPanelConnectionPanel?.style.removeProperty("--connection-bg-shift");
      if (!settingsMode) {
        syncEditPanelServerDropdownOptionFocus();
      }
      ctx.elements.editPanelServerMenu?.removeAttribute("aria-activedescendant");
    }

    ctx.elements.editPanelServerDropdown.classList.toggle("is-open", isOpen);
    ctx.elements.editPanelServerDropdownToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    if (ctx.elements.editPanelServerPickerPanel) {
      ctx.elements.editPanelServerPickerPanel.setAttribute("aria-hidden", isOpen ? "false" : "true");
    }
    if (ctx.elements.editPanelServerPickerBackdrop) {
      ctx.elements.editPanelServerPickerBackdrop.setAttribute("aria-hidden", isOpen ? "false" : "true");
    }
    if (settingsMode) {
      if (isOpen) {
        clearSettingsPortalDetachTimer();
      } else {
        clearSettingsPortalDetachTimer();
        const detachDelay = ctx.prefersReducedMotion ? 0 : 520;
        settingsPortalDetachTimer = window.setTimeout(() => {
          settingsPortalDetachTimer = 0;
          const stillOpen = Boolean(ctx.elements.editPanelServerDropdown?.classList.contains("is-open"));
          const panelHidden = ctx.elements.editPanelServerPickerPanel?.getAttribute("aria-hidden") === "true";
          if (!stillOpen && panelHidden) {
            clearEditPanelPickerGeometry();
            detachEditPanelSettingsPortal();
          }
        }, detachDelay);
      }
    } else {
      detachEditPanelSettingsPortal();
    }
    scheduleConnectionBackgroundClipSync();
  };

  return {
    parseServersText,
    initServerDropdown,
    toggleServerDropdown,
    toggleEditPanelServerDropdown,
    getServerDropdownOptions,
    getSelectedServerOptionIndex,
    focusServerDropdownOption,
    handleServerMenuKeydown,
    getEditPanelServerDropdownOptions,
    getSelectedEditPanelServerOptionIndex,
    focusEditPanelServerDropdownOption,
    handleEditPanelServerMenuKeydown,
    setEditPanelPickerMode,
    getEditPanelPickerMode,
    applyEditPanelSettingsModeDefaults,
    syncConnectionBackgroundClip,
    scheduleConnectionBackgroundClipSync,
  };
}
