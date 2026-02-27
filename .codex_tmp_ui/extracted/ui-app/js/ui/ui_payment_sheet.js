import { setupSheetSwipeClose } from "../utils/utils_dom.js";

/**
 * Build payment URL with selected plan.
 * @param {object} ctx
 * @param {string} planValue
 * @returns {string}
 */
function buildPaymentUrl(ctx, planValue) {
  const raw = String(planValue || "").trim().toLowerCase();
  const planCode = raw === "trial" || raw === "test" ? "trial" : (() => {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return String(parsed);
    }
    return null;
  })();
  if (!planCode) {
    return "/payment.html";
  }

  const params = new URLSearchParams();
  params.set("plan", planCode);
  params.set("source", "app");
  params.set("platform", ctx.runtimePlatform);
  if (ctx.runtimeUserId) {
    params.set("user_id", String(ctx.runtimeUserId));
  }
  if (ctx.data.subscriptionId) {
    params.set("subscription_id", String(ctx.data.subscriptionId));
  }
  return `/payment.html?${params.toString()}`;
}

/**
 * Check whether cached captcha token is still fresh.
 * @param {object} ctx
 * @returns {boolean}
 */
function isPaymentCaptchaTokenFresh(ctx) {
  const state = ctx.paymentCaptcha;
  return Boolean(state.token) && (Date.now() - state.issuedAt) < state.ttlMs;
}

/**
 * Wait for global turnstile script availability.
 * @param {number} timeoutMs
 * @returns {Promise<any>}
 */
function waitForTurnstile(timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const isReady = () => (
      typeof window.turnstile !== "undefined"
      && typeof window.turnstile.render === "function"
      && typeof window.turnstile.execute === "function"
    );
    if (isReady()) {
      resolve(window.turnstile);
      return;
    }

    const startedAt = Date.now();
    const intervalId = window.setInterval(() => {
      if (isReady()) {
        window.clearInterval(intervalId);
        resolve(window.turnstile);
        return;
      }
      if ((Date.now() - startedAt) >= timeoutMs) {
        window.clearInterval(intervalId);
        reject(new Error("turnstile unavailable"));
      }
    }, 60);
  });
}

/**
 * Request captcha token from turnstile.
 * @param {object} ctx
 * @param {object} options
 * @returns {Promise<string>}
 */
async function requestPaymentCaptchaToken(ctx, options = {}) {
  const force = Boolean(options.force);
  const captcha = ctx.paymentCaptcha;
  if (!captcha.siteKey) {
    return "";
  }
  if (!force && isPaymentCaptchaTokenFresh(ctx)) {
    return captcha.token;
  }
  if (captcha.pending) {
    return captcha.pending;
  }

  captcha.pending = (async () => {
    const turnstile = await waitForTurnstile();
    return new Promise((resolve, reject) => {
      const holder = document.createElement("div");
      holder.setAttribute("aria-hidden", "true");
      holder.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
      document.body.appendChild(holder);

      let widgetId = null;
      let settled = false;
      const cleanup = () => {
        if (widgetId !== null) {
          try {
            window.turnstile?.remove(widgetId);
          } catch (_) {
            // no-op
          }
        }
        holder.remove();
      };

      const finish = (token, error) => {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        if (error) {
          reject(error);
          return;
        }
        const normalized = String(token || "").trim();
        if (!normalized) {
          reject(new Error("empty captcha token"));
          return;
        }
        captcha.token = normalized;
        captcha.issuedAt = Date.now();
        resolve(normalized);
      };

      const timeoutId = window.setTimeout(() => {
        finish("", new Error("captcha timeout"));
      }, 9000);

      try {
        widgetId = turnstile.render(holder, {
          sitekey: captcha.siteKey,
          action: captcha.action,
          size: "invisible",
          callback: (token) => finish(token, null),
          "error-callback": () => finish("", new Error("captcha error")),
          "expired-callback": () => finish("", new Error("captcha expired")),
          "timeout-callback": () => finish("", new Error("captcha timeout")),
        });
        turnstile.execute(widgetId);
      } catch (error) {
        finish("", error);
      }
    });
  })();

  try {
    return await captcha.pending;
  } finally {
    captcha.pending = null;
  }
}

/**
 * Setup payment sheet interactions.
 * @param {object} ctx
 * @param {{reportAction: Function}} deps
 */
export function setupPaymentSheet(ctx, deps) {
  const reportAction = typeof deps?.reportAction === "function" ? deps.reportAction : () => {};

  const paymentSheet = ctx.elements.paymentSheet;
  const openPaymentBtns = document.querySelectorAll("[data-open-payment]");
  const closePaymentBtns = paymentSheet?.querySelectorAll("[data-close-payment]");
  const payCta = paymentSheet?.querySelector(".payCta");
  const planInputs = paymentSheet?.querySelectorAll('input[name="plan"]');

  if (!paymentSheet || openPaymentBtns.length === 0) {
    return;
  }

  const sheetHint = paymentSheet.querySelector(".sheet-hint");
  const defaultSheetHint = sheetHint?.textContent || "";
  let sheetHintTimer = 0;

  const updatePayCta = () => {
    if (!payCta || !planInputs || planInputs.length === 0) {
      return;
    }
    const checked = Array.from(planInputs).find((input) => input.checked);
    const option = checked?.closest(".planOption");
    const price = option?.querySelector(".planPrice")?.textContent?.trim();
    payCta.textContent = price ? `Оплатить ${price}` : "Оплатить";
    if (checked?.value) {
      payCta.href = buildPaymentUrl(ctx, checked.value);
    }
  };

  const showSheetError = (message) => {
    if (!sheetHint) {
      return;
    }
    sheetHint.textContent = message;
    if (sheetHintTimer) {
      window.clearTimeout(sheetHintTimer);
    }
    sheetHintTimer = window.setTimeout(() => {
      sheetHint.textContent = defaultSheetHint;
    }, 4500);
  };

  const primePaymentCaptcha = () => {
    if (!ctx.paymentCaptcha.siteKey) {
      return;
    }
    void requestPaymentCaptchaToken(ctx).catch(() => {});
  };

  const finalizeClose = () => {
    paymentSheet.classList.remove("is-open");
    paymentSheet.setAttribute("aria-hidden", "true");
    document.body.classList.remove("no-scroll");
  };

  const openSheet = () => {
    reportAction("open-payment-sheet");
    if (paymentSheet.classList.contains("is-open")) {
      return;
    }
    paymentSheet.classList.add("is-open");
    paymentSheet.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
    updatePayCta();
    primePaymentCaptcha();
  };

  const closeSheet = () => {
    if (!paymentSheet.classList.contains("is-open")) {
      return;
    }
    finalizeClose();
  };

  setupSheetSwipeClose(paymentSheet, closeSheet);

  openPaymentBtns.forEach((btn) => btn.addEventListener("click", openSheet));
  closePaymentBtns?.forEach((btn) => btn.addEventListener("click", closeSheet));

  payCta?.addEventListener("click", () => {
    const checked = planInputs ? Array.from(planInputs).find((input) => input.checked) : null;
    reportAction("pay-cta", {
      plan: checked?.value || null,
    });
  }, { passive: true });

  payCta?.addEventListener("click", async (event) => {
    if (!payCta.href) {
      return;
    }
    if (event.defaultPrevented) {
      return;
    }
    event.preventDefault();

    if (payCta.dataset.pending === "1") {
      return;
    }
    payCta.dataset.pending = "1";
    payCta.style.pointerEvents = "none";
    payCta.setAttribute("aria-disabled", "true");

    try {
      const targetUrl = new URL(payCta.href, window.location.origin);
      const captchaToken = await requestPaymentCaptchaToken(ctx);
      if (ctx.paymentCaptcha.siteKey && !captchaToken) {
        throw new Error("captcha token missing");
      }
      if (captchaToken) {
        targetUrl.searchParams.set("captcha_token", captchaToken);
      }
      window.location.href = targetUrl.toString();
    } catch (error) {
      console.warn("Payment captcha failed", error);
      showSheetError("Не удалось открыть оплату. Попробуйте еще раз.");
      payCta.style.pointerEvents = "";
      payCta.removeAttribute("aria-disabled");
      delete payCta.dataset.pending;
    }
  });

  planInputs?.forEach((input) => input.addEventListener("change", updatePayCta));

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") {
      return;
    }
    if (paymentSheet.classList.contains("is-open")) {
      closeSheet();
    }
  });
}
