import { APP_ICON_ASSETS, ICON_MAP } from "../core/constants.js";
import { copyText } from "../utils/utils_net.js";

/**
 * Create app dropdown + primary app actions controller.
 * @param {object} ctx
 * @param {{showStatus: Function, reportAction: Function, setDefaultLabel: Function}} deps
 * @returns {{appById: Function, renderDropdown: Function, setApp: Function, toggleDropdown: Function, handleAction: Function, updateDropdownLabel: Function}}
 */
export function createAppDropdownController(ctx, deps) {
  const showStatus = typeof deps?.showStatus === "function" ? deps.showStatus : () => {};
  const reportAction = typeof deps?.reportAction === "function" ? deps.reportAction : () => {};
  const setDefaultLabel = typeof deps?.setDefaultLabel === "function" ? deps.setDefaultLabel : () => {};

  const iconClass = (key) => ICON_MAP[key] || "svg-icon svg-icon--circle";

  const assetPath = (relativePath) => {
    if (!relativePath) {
      return "";
    }
    if (!ctx.assetsBaseUrl) {
      return relativePath;
    }
    return `${ctx.assetsBaseUrl}/${relativePath.replace(/^\/+/, "")}`;
  };

  const createAppIcon = (appId, className) => {
    const relative = APP_ICON_ASSETS[appId];
    const src = relative ? assetPath(relative) : "";
    if (src) {
      const img = document.createElement("img");
      img.className = className;
      img.src = src;
      img.alt = "";
      img.draggable = false;
      return img;
    }
    const span = document.createElement("span");
    span.className = `${iconClass(appId)} ${className}`;
    return span;
  };

  const appById = (id) => ctx.availableApps.find((app) => app.id === id);

  const updateDropdownLabel = (app) => {
    if (!ctx.elements.dropdownToggle) {
      return;
    }
    ctx.elements.dropdownToggle.innerHTML = "";
    const current = document.createElement("span");
    current.className = "dropdown-current";
    const icon = app ? createAppIcon(app.id, "dropdown-current-icon") : (() => {
      const span = document.createElement("span");
      span.className = "svg-icon svg-icon--apps dropdown-current-icon";
      return span;
    })();
    current.appendChild(icon);
    const label = document.createElement("span");
    label.className = "dropdown-current-label";
    label.textContent = app ? app.title : "Выберите приложение";
    current.appendChild(label);
    const chevron = document.createElement("img");
    chevron.src = `${ctx.state.assetsBaseUrl || "."}/resources/dropdown.svg`;
    chevron.className = "dropdown-chevron";
    chevron.draggable = false;
    ctx.elements.dropdownToggle.appendChild(current);
    ctx.elements.dropdownToggle.appendChild(chevron);
  };

  const renderDropdown = () => {
    if (!ctx.elements.dropdownMenu) {
      return;
    }
    ctx.elements.dropdownMenu.innerHTML = "";
    ctx.availableApps.forEach((app) => {
      const label = document.createElement("label");
      label.className = "dropdown-item";
      if (app.id === ctx.state.appId) {
        label.classList.add("is-selected");
      }
      label.setAttribute("role", "option");
      label.setAttribute("aria-selected", app.id === ctx.state.appId ? "true" : "false");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "app";
      input.value = app.id;
      input.checked = app.id === ctx.state.appId;
      const itemIcon = createAppIcon(app.id, "item-icon");
      const title = document.createElement("span");
      title.className = "item-title";
      title.textContent = app.title;
      label.appendChild(input);
      label.appendChild(itemIcon);
      label.appendChild(title);
      label.addEventListener("click", () => {
        setApp(app.id);
        toggleDropdown(false);
      });
      ctx.elements.dropdownMenu.appendChild(label);
    });
    updateDropdownLabel(appById(ctx.state.appId));
  };

  const setApp = (id) => {
    if (!id) {
      return;
    }
    ctx.state.appId = id;
    const app = appById(id);
    const nextDefaultLabel = app ? `Подключение через ${app.title}` : "Подключиться";
    setDefaultLabel(nextDefaultLabel);
    renderDropdown();
  };

  const toggleDropdown = (force) => {
    if (!ctx.elements.dropdown) {
      return;
    }
    const isOpen = typeof force === "boolean"
      ? force
      : !ctx.elements.dropdown.classList.contains("is-open");

    if (isOpen && ctx.elements.dropdownMenu) {
      const anchorRect = ctx.elements.dropdown.getBoundingClientRect();
      const spaceAbove = anchorRect.top - 16;
      const naturalMax = 340;
      if (spaceAbove < naturalMax) {
        ctx.elements.dropdownMenu.style.maxHeight = `${Math.max(spaceAbove, 120)}px`;
      } else {
        ctx.elements.dropdownMenu.style.maxHeight = "";
      }
    }

    ctx.elements.dropdown.classList.toggle("is-open", isOpen);
    if (ctx.elements.dropdownToggle) {
      ctx.elements.dropdownToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    }
  };

  const buildDeeplinkVariantsForScheme = (scheme) => {
    const raw = ctx.data.subscriptionUrl;
    const encoded = ctx.data.subscriptionUrlEncoded;
    if (!scheme) {
      return [];
    }
    const variants = [
      raw ? `${scheme}://import/${raw}` : null,
      encoded ? `${scheme}://import/${encoded}` : null,
      encoded ? `${scheme}://import?url=${encoded}` : null,
      raw ? `${scheme}://import?url=${raw}` : null,
    ].filter(Boolean);
    return [...new Set(variants)];
  };

  const handleCopy = () => {
    const raw = ctx.data.subscriptionUrl;
    if (!raw) {
      showStatus("Нет ссылки", "error");
      return;
    }
    copyText(raw)
      .then(() => {
        showStatus("Скопировано", "success");
      })
      .catch(() => {
        showStatus("Ошибка копирования", "error");
      });
  };

  const openRaw = () => {
    const raw = ctx.data.subscriptionUrl;
    if (!raw) {
      showStatus("Нет ссылки", "error");
      return;
    }
    const opened = window.open(raw, "_blank", "noopener");
    if (!opened) {
      window.location.href = raw;
    }
    showStatus("Открываем…", "success");
  };

  const openApp = () => {
    const app = appById(ctx.state.appId);
    const selectedScheme = (app && app.scheme) || ctx.data.scheme;
    const variants = buildDeeplinkVariantsForScheme(selectedScheme);
    if (!variants.length) {
      showStatus("Deeplink недоступен", "error");
      return;
    }
    let index = 0;
    const tryNext = () => {
      if (index >= variants.length) {
        showStatus("Не удалось открыть приложение", "error");
        return;
      }
      const url = variants[index];
      index += 1;
      showStatus(`Открываем… ${index}/${variants.length}`);
      window.location.href = url;
      setTimeout(tryNext, 900);
    };
    tryNext();
  };

  const handlers = {
    open_app: openApp,
    copy_subscription: handleCopy,
    open_raw: openRaw,
  };

  const handleAction = (action) => {
    const handler = handlers[action];
    if (!handler) {
      return false;
    }
    reportAction(action);
    handler();
    return true;
  };

  return {
    appById,
    renderDropdown,
    setApp,
    toggleDropdown,
    handleAction,
    updateDropdownLabel,
  };
}
