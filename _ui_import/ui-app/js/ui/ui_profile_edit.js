import {
  AVATAR_EMOJIS,
  AVATAR_PALETTE,
  HUMAN_LOGIN_RE,
  LEGACY_SYSTEM_LOGIN_RE,
  SYSTEM_LOGIN_RE,
} from "../core/constants.js";
import { setText, getInitials } from "../utils/utils_text.js";
import { setupSheetSwipeClose } from "../utils/utils_dom.js";
import { isActiveStatus, updateProfileStatusIcon } from "./ui_profile_badges.js";

/**
 * FNV-1a 32-bit hash.
 * @param {string} str
 * @returns {number}
 */
function fnv1a32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Resolve avatar deterministic seed.
 * @param {string} login
 * @returns {number}
 */
function avatarSeed(login) {
  return fnv1a32(`v1|${login}`);
}

/**
 * Check whether avatar should render emoji instead of initials.
 * @param {string} login
 * @returns {boolean}
 */
function shouldUseEmoji(login) {
  const raw = String(login || "").trim();
  if (!raw) {
    return false;
  }
  return SYSTEM_LOGIN_RE.test(raw) || HUMAN_LOGIN_RE.test(raw) || LEGACY_SYSTEM_LOGIN_RE.test(raw);
}

/**
 * Pick deterministic emoji by hash.
 * @param {number} hash
 * @returns {string}
 */
function pickEmoji(hash) {
  return AVATAR_EMOJIS[hash % AVATAR_EMOJIS.length];
}

/**
 * Pick deterministic gradient by hash.
 * @param {number} hash
 * @returns {{a: string, b: string, ring: string}}
 */
function pickGradient(hash) {
  let bi;
  const ai = (hash >>> 8) % AVATAR_PALETTE.length;
  bi = (hash >>> 16) % AVATAR_PALETTE.length;
  if (bi === ai) {
    bi = (bi + 1) % AVATAR_PALETTE.length;
  }
  const ri = (hash >>> 24) % AVATAR_PALETTE.length;
  return { a: AVATAR_PALETTE[ai], b: AVATAR_PALETTE[bi], ring: AVATAR_PALETTE[ri] };
}

/**
 * Apply avatar style and symbol to profile nodes.
 * @param {object} ctx
 * @param {string} login
 */
function applyAvatar(ctx, login) {
  const raw = login || "user";
  const hash = avatarSeed(raw);
  const grad = pickGradient(hash);

  if (ctx.elements.profileAvatar) {
    ctx.elements.profileAvatar.forEach((avatar) => {
      avatar.style.setProperty("--ava-a", grad.a);
      avatar.style.setProperty("--ava-b", grad.b);
      avatar.style.setProperty("--ava-ring", grad.ring);
    });
  }

  if (ctx.elements.profileInitials) {
    const content = shouldUseEmoji(raw) ? pickEmoji(hash) : getInitials(raw);
    ctx.elements.profileInitials.forEach((initials) => {
      initials.textContent = content;
    });
  }
}

/**
 * Update profile initials from name.
 * @param {object} ctx
 * @param {string} name
 */
function updateProfileAvatar(ctx, name) {
  if (!ctx.elements.profileInitials) {
    return;
  }
  const initials = getInitials(name);
  ctx.elements.profileInitials.forEach((el) => {
    el.textContent = initials;
  });
}

/**
 * Show profile edit status toast.
 * @param {object} ctx
 * @param {string} message
 * @param {string} tone
 */
export function showProfileEditStatus(ctx, message, tone) {
  const el = ctx.elements.profileEditStatus;
  if (!el) {
    return;
  }

  if (ctx.ui.profileEditStatusTimer) {
    clearTimeout(ctx.ui.profileEditStatusTimer);
  }

  el.textContent = message;
  if (tone) {
    el.dataset.tone = tone;
  } else {
    delete el.dataset.tone;
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      el.classList.add("is-visible");
    });
  });

  ctx.ui.profileEditStatusTimer = setTimeout(() => {
    if (!ctx.elements.profileEditStatus) {
      return;
    }
    ctx.elements.profileEditStatus.classList.remove("is-visible");
    setTimeout(() => {
      if (!ctx.elements.profileEditStatus) {
        return;
      }
      ctx.elements.profileEditStatus.textContent = "";
      delete ctx.elements.profileEditStatus.dataset.tone;
    }, 350);
  }, 4000);
}

/**
 * Check if profile form is open.
 * @param {object} ctx
 * @returns {boolean}
 */
function isEditFormOpen(ctx) {
  if (ctx.elements.profileEditSheet) {
    return ctx.elements.profileEditSheet.classList.contains("is-open");
  }
  if (!ctx.elements.profileEditForm) {
    return false;
  }
  return !ctx.elements.profileEditForm.classList.contains("is-hidden");
}

/**
 * Open profile edit form/sheet.
 * @param {object} ctx
 */
function openEditForm(ctx) {
  if (ctx.elements.profileEditSheet) {
    if (ctx.elements.profileEditSheet.classList.contains("is-open")) {
      return;
    }
    ctx.elements.profileEditSheet.classList.add("is-open");
    ctx.elements.profileEditSheet.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
    return;
  }

  if (!ctx.elements.profileEditForm) {
    return;
  }
  ctx.elements.profileEditForm.classList.remove("is-hidden");
  if (ctx.elements.formBackdrop) {
    ctx.elements.formBackdrop.classList.remove("is-hidden");
  }
}

/**
 * Close profile edit form/sheet.
 * @param {object} ctx
 */
function closeEditForm(ctx) {
  if (ctx.elements.profileEditSheet) {
    if (!ctx.elements.profileEditSheet.classList.contains("is-open")) {
      return;
    }
    ctx.elements.profileEditSheet.classList.remove("is-open");
    ctx.elements.profileEditSheet.setAttribute("aria-hidden", "true");
    document.body.classList.remove("no-scroll");
    return;
  }

  if (!ctx.elements.profileEditForm) {
    return;
  }
  ctx.elements.profileEditForm.classList.add("is-hidden");
  if (ctx.elements.formBackdrop) {
    ctx.elements.formBackdrop.classList.add("is-hidden");
  }
}

/**
 * Toggle edit form visibility.
 * @param {object} ctx
 * @param {boolean=} show
 */
function toggleEditForm(ctx, show) {
  const shouldOpen = typeof show === "boolean" ? show : !isEditFormOpen(ctx);
  if (shouldOpen) {
    openEditForm(ctx);
  } else {
    closeEditForm(ctx);
  }
}

/**
 * Set profile field by name across duplicated forms.
 * @param {string} field
 * @param {string} value
 */
function setProfileFieldValue(field, value) {
  document.querySelectorAll(`[data-field='${field}']`).forEach((input) => {
    if (input instanceof HTMLInputElement) {
      input.value = value;
    }
  });
}

/**
 * Fill profile form values.
 * @param {{login: string, email: string, password: string}} values
 */
function setProfileFormValues(values) {
  setProfileFieldValue("login", String(values?.login || ""));
  setProfileFieldValue("email", String(values?.email || ""));
  setProfileFieldValue("password", String(values?.password || ""));
}

/**
 * Lock all editable profile controls.
 */
function lockAllProfileInputs() {
  document.querySelectorAll(".formInput[data-field]").forEach((input) => {
    input.setAttribute("readonly", "");
  });
}

/**
 * Clear all edit toggles state.
 */
function clearAllProfileEditToggles() {
  document.querySelectorAll(".editToggleBtn.is-editing").forEach((button) => {
    button.classList.remove("is-editing");
  });
}

/**
 * Resolve input element for edit-toggle button.
 * @param {HTMLElement|null} editBtn
 * @returns {HTMLInputElement|null}
 */
function getProfileInputFromEditButton(editBtn) {
  const target = String(editBtn?.dataset.target || "").trim();
  if (!target) {
    return null;
  }
  const inRow = editBtn.closest(".inputRow")?.querySelector(`[data-field='${target}']`);
  if (inRow instanceof HTMLInputElement) {
    return inRow;
  }
  const inForm = editBtn.closest(".formBody")?.querySelector(`[data-field='${target}']`);
  if (inForm instanceof HTMLInputElement) {
    return inForm;
  }
  const fallback = document.querySelector(`[data-field='${target}']`);
  return fallback instanceof HTMLInputElement ? fallback : null;
}

/**
 * Resolve scoped profile inputs.
 * @param {HTMLElement|null} sourceEl
 * @returns {{login: HTMLInputElement|null, email: HTMLInputElement|null, password: HTMLInputElement|null}}
 */
function getScopedProfileInputs(sourceEl) {
  const scope = sourceEl?.closest(".formBody") || null;
  const pick = (field) => {
    if (scope) {
      const fromScope = scope.querySelector(`[data-field='${field}']`);
      if (fromScope instanceof HTMLInputElement) {
        return fromScope;
      }
    }
    const fallback = document.querySelector(`[data-field='${field}']`);
    return fallback instanceof HTMLInputElement ? fallback : null;
  };
  return {
    login: pick("login"),
    email: pick("email"),
    password: pick("password"),
  };
}

/**
 * Bind swipe dismiss for status toast.
 * @param {object} ctx
 */
function initStatusSwipe(ctx) {
  const el = ctx.elements.profileEditStatus;
  if (!el) {
    return;
  }

  let startY = 0;
  let currentY = 0;
  let swiping = false;

  el.addEventListener("touchstart", (event) => {
    if (!el.classList.contains("is-visible")) {
      return;
    }
    startY = event.touches[0].clientY;
    currentY = startY;
    swiping = true;
    el.style.transition = "none";
  }, { passive: true });

  el.addEventListener("touchmove", (event) => {
    if (!swiping) {
      return;
    }
    currentY = event.touches[0].clientY;
    const dy = Math.max(0, currentY - startY);
    el.style.transform = `translateX(-50%) translateY(${dy}px)`;
    el.style.opacity = `${1 - dy / 120}`;
  }, { passive: true });

  el.addEventListener("touchend", () => {
    if (!swiping) {
      return;
    }
    swiping = false;
    const dy = currentY - startY;
    el.style.transition = "";

    if (dy > 40) {
      if (ctx.ui.profileEditStatusTimer) {
        clearTimeout(ctx.ui.profileEditStatusTimer);
      }
      el.classList.remove("is-visible");
      setTimeout(() => {
        el.textContent = "";
        delete el.dataset.tone;
        el.style.transform = "";
        el.style.opacity = "";
      }, 350);
      return;
    }

    el.style.transform = "";
    el.style.opacity = "";
  });
}

/**
 * Setup profile edit interactions and rendering.
 * @param {object} ctx
 */
export function setupProfileEdit(ctx, deps = {}) {
  if (!ctx.elements.profileEditPanel) {
    return;
  }
  const reportAction = typeof deps?.reportAction === "function" ? deps.reportAction : () => {};

  const profile = ctx.data.profile || {};

  updateProfileAvatar(ctx, profile.login);
  applyAvatar(ctx, profile.login);
  setText(ctx.elements.profileEmail, profile.email);
  updateProfileStatusIcon(ctx, profile.status);

  setProfileFormValues({
    login: profile.login || "",
    email: profile.email || "",
    password: "",
  });

  document.addEventListener("click", (event) => {
    const editBtn = event.target.closest(".editToggleBtn[data-action='edit']");
    if (!editBtn) {
      return;
    }
    const input = getProfileInputFromEditButton(editBtn);
    if (!input) {
      return;
    }
    const isEditing = !input.hasAttribute("readonly");
    if (isEditing) {
      input.setAttribute("readonly", "");
      editBtn.classList.remove("is-editing");
      reportAction("edit", {
        field: String(editBtn.dataset.target || ""),
        enabled: false,
      });
    } else {
      input.removeAttribute("readonly");
      editBtn.classList.add("is-editing");
      input.focus();
      reportAction("edit", {
        field: String(editBtn.dataset.target || ""),
        enabled: true,
      });
    }
  });

  document.querySelectorAll("[data-action='save-profile']").forEach((saveBtn) => {
    saveBtn.addEventListener("click", () => {
      const scopedInputs = getScopedProfileInputs(saveBtn);
      const updatedData = {
        login: scopedInputs.login?.value || "",
        email: scopedInputs.email?.value || "",
        password: scopedInputs.password?.value || "",
      };

      if (updatedData.login) {
        setText(ctx.elements.profileLogin, updatedData.login);
        updateProfileAvatar(ctx, updatedData.login);
        applyAvatar(ctx, updatedData.login);
      }
      if (updatedData.email) {
        setText(ctx.elements.profileEmail, updatedData.email);
      }

      if (!ctx.data.profile) {
        ctx.data.profile = {};
      }
      if (updatedData.login) {
        ctx.data.profile.login = updatedData.login;
      }
      if (updatedData.email) {
        ctx.data.profile.email = updatedData.email;
      }

      setProfileFormValues({
        login: ctx.data.profile.login || profile.login || "",
        email: ctx.data.profile.email || profile.email || "",
        password: "",
      });
      reportAction("save-profile", {
        hasLogin: Boolean(updatedData.login),
        hasEmail: Boolean(updatedData.email),
        hasPassword: Boolean(updatedData.password),
      });
      lockAllProfileInputs();
      clearAllProfileEditToggles();
      toggleEditForm(ctx, false);
      showProfileEditStatus(ctx, "Изменения сохранены", "success");
    });
  });

  document.querySelectorAll("[data-action='cancel-edit']").forEach((cancelBtn) => {
    cancelBtn.addEventListener("click", () => {
      setProfileFormValues({
        login: ctx.data.profile?.login || profile.login || "",
        email: ctx.data.profile?.email || profile.email || "",
        password: "",
      });
      reportAction("cancel-edit", {});
      lockAllProfileInputs();
      clearAllProfileEditToggles();
      toggleEditForm(ctx, false);
      showProfileEditStatus(ctx, "Изменения отменены", "");
    });
  });

  if (ctx.elements.profileEditSheetCloseBtns && ctx.elements.profileEditSheetCloseBtns.length > 0) {
    ctx.elements.profileEditSheetCloseBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        toggleEditForm(ctx, false);
      });
    });
  }

  setupSheetSwipeClose(ctx.elements.profileEditSheet, () => toggleEditForm(ctx, false));

  if (ctx.elements.formBackdrop) {
    ctx.elements.formBackdrop.addEventListener("click", () => {
      toggleEditForm(ctx, false);
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") {
      return;
    }
    if (isEditFormOpen(ctx)) {
      toggleEditForm(ctx, false);
    }
  });

  initStatusSwipe(ctx);
}

/**
 * Handle profile-level actions triggered via [data-action].
 * @param {object} ctx
 * @param {string} action
 * @param {HTMLElement} sourceEl
 * @param {object} deps
 * @returns {boolean}
 */
export function handleProfileActions(ctx, action, sourceEl, deps) {
  const fullEdit = deps?.fullEdit;
  const reportAction = typeof deps?.reportAction === "function" ? deps.reportAction : () => {};

  const activatedFullPanel = typeof deps?.tryActivateFullPanelForAction === "function"
    ? deps.tryActivateFullPanelForAction(action, sourceEl)
    : false;

  const showInDevelopment = (message) => {
    if (!activatedFullPanel) {
      showProfileEditStatus(ctx, message, "info");
    }
  };

  const openNotificationsFeed = () => {
    if (!ctx.notificationsFeedUrl) {
      showInDevelopment("Лента уведомлений пока недоступна");
      return;
    }
    window.open(ctx.notificationsFeedUrl, "_blank", "noopener");
    if (!activatedFullPanel) {
      showProfileEditStatus(ctx, "Открыли RSS-ленту уведомлений", "success");
    }
  };

  const handlers = {
    "toggle-edit-form": () => {
      if (activatedFullPanel) {
        return;
      }
      toggleEditForm(ctx, true);
    },
    "close-edit-form": () => toggleEditForm(ctx, false),
    "invite-friend": () => showInDevelopment("Реферальная программа скоро будет доступна"),
    "payment-history": () => showInDevelopment("История платежей в разработке"),
    "usage-stats": () => showInDevelopment("Статистика использования в разработке"),
    notifications: () => {
      const isSettingsScreen = Boolean(sourceEl?.closest(".screen-settings"));
      if (isSettingsScreen) {
        showInDevelopment("Настройки уведомлений в разработке");
        return;
      }
      if (activatedFullPanel) {
        return;
      }
      openNotificationsFeed();
    },
    support: () => {
      if (activatedFullPanel) {
        return;
      }
      window.open("https://t.me/zvo_net_support_bot", "_blank", "noopener");
    },
    "tg-bot": () => {
      window.open("https://t.me/zvo_net_bot", "_blank", "noopener");
    },
    "edit-work": () => {
      if (activatedFullPanel) {
        return;
      }
      toggleEditForm(ctx, true);
    },
  };

  const handler = handlers[action];
  if (!handler) {
    return false;
  }
  reportAction(action);
  handler();
  return true;
}
