import {
  CONNECTION_COPY,
  CONNECTION_STATE_CLASS,
  CONNECTION_UI_STATE,
} from "../core/constants.js";
import {
  createVpnApiAdapter,
  normalizeErrorCode,
} from "../api/api_vpn_adapter.js";

/**
 * Map UI state to public status string.
 * @param {string} uiState
 * @returns {string}
 */
function mapUiStateToStatus(uiState) {
  if (uiState === CONNECTION_UI_STATE.CONNECTING) {
    return "connecting";
  }
  if (uiState === CONNECTION_UI_STATE.CONNECTED) {
    return "connected";
  }
  if (uiState === CONNECTION_UI_STATE.ERROR) {
    return "error";
  }
  return "disconnected";
}

/**
 * Map external state string to UI state.
 * @param {string} rawState
 * @returns {string}
 */
function mapExternalStateToUiState(rawState) {
  const value = String(rawState || "").trim().toLowerCase();
  if (value === "connecting") {
    return CONNECTION_UI_STATE.CONNECTING;
  }
  if (value === "connected") {
    return CONNECTION_UI_STATE.CONNECTED;
  }
  if (value === "error" || value === "failed") {
    return CONNECTION_UI_STATE.ERROR;
  }
  return CONNECTION_UI_STATE.IDLE;
}

/**
 * Normalize API setStatus() input.
 * @param {unknown} input
 * @returns {{uiState: string, errorCode: string}}
 */
function normalizeApiStateInput(input) {
  if (!input) {
    return { uiState: CONNECTION_UI_STATE.IDLE, errorCode: "" };
  }
  if (typeof input === "string") {
    return {
      uiState: mapExternalStateToUiState(input),
      errorCode: "",
    };
  }
  const obj = typeof input === "object" ? input : {};
  const uiState = mapExternalStateToUiState(obj.uiState || obj.state || obj.status);
  const errorCode = uiState === CONNECTION_UI_STATE.ERROR
    ? normalizeErrorCode(obj.errorCode || obj.code)
    : "";
  return { uiState, errorCode };
}

/**
 * Normalize transition options for public API.
 * @param {object} options
 * @returns {{skipTextAnimation: boolean}}
 */
function normalizeApiTransitionOptions(options) {
  const source = options && typeof options === "object" ? options : {};
  return {
    skipTextAnimation: Boolean(source.immediate || source.skipTextAnimation),
  };
}

class ConnectionUiController {
  /**
   * @param {object} options
   */
  constructor(options) {
    this.ctx = options.ctx || null;
    this.btn = options.btn;
    this.titleEl = options.titleEl;
    this.line1El = options.line1El;
    this.line2El = options.line2El;
    this.liveRegionEl = options.liveRegionEl;
    this.api = options.api;
    this.reportAction = typeof options.reportAction === "function" ? options.reportAction : null;
    this.prefersReducedMotion = Boolean(options.prefersReducedMotion);
    this.hasGsap = Boolean(options.hasGsap);

    this.currentState = CONNECTION_UI_STATE.IDLE;
    this.lastStableState = CONNECTION_UI_STATE.IDLE;
    this.lastErrorCode = "";
    this.lastStatusKey = "";
    this.lastTextKey = "";
    this.stateListeners = new Set();

    this.isActionInFlight = false;
    this.syncTimer = 0;
    this.errorResetTimer = 0;

    this.pollTimer = 0;
    this.pollingStarted = false;
    this.pollMinMs = 1000;
    this.pollMaxMs = 1500;
    this.pollErrorDelayMs = this.pollMinMs;
    this.pollErrorMaxMs = 5000;
  }

  init() {
    this.bindEvents();
    this.setState(CONNECTION_UI_STATE.IDLE, { skipTextAnimation: true });
    this.syncFromStatus({ state: "disconnected" }, { immediate: true, force: true });
    this.startPolling();
    void this.refreshStatus(true);
  }

  bindEvents() {
    this.btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const sourceState = this.currentState === CONNECTION_UI_STATE.CONNECTED
        || this.lastStableState === CONNECTION_UI_STATE.CONNECTED
        ? CONNECTION_UI_STATE.CONNECTED
        : CONNECTION_UI_STATE.IDLE;
      void this.toggleConnection(sourceState, { source: "button" });
    });
    this.btn.addEventListener("pointerenter", (event) => this.handlePointerEnter(event));
    this.btn.addEventListener("pointermove", (event) => this.handlePointerMove(event));
    this.btn.addEventListener("pointerleave", (event) => this.handlePointerLeave(event));

    document.addEventListener("visibilitychange", () => {
      if (!this.pollingStarted) {
        return;
      }
      if (document.visibilityState === "hidden") {
        this.clearPollTimer();
        return;
      }
      this.pollErrorDelayMs = this.pollMinMs;
      void this.refreshStatus(true);
      this.schedulePoll(this.pollMinMs);
    });
  }

  startPolling() {
    if (this.pollingStarted) {
      return;
    }
    this.pollingStarted = true;
    if (document.visibilityState !== "hidden") {
      this.schedulePoll(this.pollMinMs);
    }
  }

  stopPolling() {
    this.pollingStarted = false;
    this.clearPollTimer();
  }

  schedulePoll(delayMs) {
    this.clearPollTimer();
    if (!this.pollingStarted || document.visibilityState === "hidden") {
      return;
    }
    this.pollTimer = window.setTimeout(() => {
      void this.refreshStatus();
    }, Math.max(0, Number(delayMs) || this.pollMinMs));
  }

  clearPollTimer() {
    if (!this.pollTimer) {
      return;
    }
    window.clearTimeout(this.pollTimer);
    this.pollTimer = 0;
  }

  async refreshStatus(immediate) {
    if (document.visibilityState === "hidden") {
      return;
    }
    try {
      const status = await this.api.getStatus();
      this.pollErrorDelayMs = this.pollMinMs;
      this.syncFromStatus(status, { immediate });
      this.schedulePoll(this.pollMinMs + Math.floor(Math.random() * (this.pollMaxMs - this.pollMinMs + 1)));
    } catch (_) {
      this.pollErrorDelayMs = Math.min(Math.round(this.pollErrorDelayMs * 1.6), this.pollErrorMaxMs);
      this.schedulePoll(this.pollErrorDelayMs);
    }
  }

  syncFromStatus(status, options = {}) {
    const stateValue = String(status?.state || "disconnected").toLowerCase();
    const errorCode = stateValue === "error" ? normalizeErrorCode(status?.error) : "";
    const statusKey = `${stateValue}|${errorCode}`;
    if (!options.force && statusKey === this.lastStatusKey) {
      return;
    }
    this.lastStatusKey = statusKey;

    const applySync = () => {
      if (this.isActionInFlight && this.currentState === CONNECTION_UI_STATE.CONNECTING && stateValue === "disconnected") {
        return;
      }
      if (stateValue === "connecting") {
        this.setState(CONNECTION_UI_STATE.CONNECTING);
        return;
      }
      if (stateValue === "connected") {
        this.setState(CONNECTION_UI_STATE.CONNECTED);
        return;
      }
      if (stateValue === "error") {
        this.setState(CONNECTION_UI_STATE.ERROR, { errorCode });
        return;
      }
      this.setState(CONNECTION_UI_STATE.IDLE);
    };

    if (options.immediate) {
      applySync();
      return;
    }
    if (this.syncTimer) {
      window.clearTimeout(this.syncTimer);
    }
    this.syncTimer = window.setTimeout(() => {
      this.syncTimer = 0;
      applySync();
    }, 120);
  }

  setState(nextState, payload = {}) {
    const safeState = CONNECTION_STATE_CLASS[nextState] ? nextState : CONNECTION_UI_STATE.IDLE;
    const errorCode = safeState === CONNECTION_UI_STATE.ERROR
      ? normalizeErrorCode(payload.errorCode || this.lastErrorCode)
      : "";
    if (safeState === this.currentState && (safeState !== CONNECTION_UI_STATE.ERROR || errorCode === this.lastErrorCode)) {
      return;
    }

    this.currentState = safeState;
    this.lastStableState = safeState;
    this.lastErrorCode = safeState === CONNECTION_UI_STATE.ERROR ? errorCode : "";
    if (this.titleEl) {
      this.titleEl.dataset.connectionState = safeState.toLowerCase();
    }

    Object.values(CONNECTION_STATE_CLASS).forEach((className) => {
      this.btn.classList.remove(className);
    });
    this.btn.classList.add(CONNECTION_STATE_CLASS[safeState]);
    if (safeState !== CONNECTION_UI_STATE.IDLE) {
      this.btn.classList.remove("is-hovered");
    }
    this.btn.style.setProperty("--press-progress", "0");

    this.btn.setAttribute("aria-busy", safeState === CONNECTION_UI_STATE.CONNECTING ? "true" : "false");
    this.btn.setAttribute("aria-pressed", safeState === CONNECTION_UI_STATE.CONNECTED ? "true" : "false");
    this.btn.setAttribute("aria-label", safeState === CONNECTION_UI_STATE.CONNECTED ? "Отключить VPN" : "Подключить VPN");

    if (safeState === CONNECTION_UI_STATE.ERROR) {
      const errorMessage = `ОШИБКА ${errorCode}`;
      if (this.liveRegionEl) {
        this.liveRegionEl.textContent = errorMessage;
      }
      this.scheduleErrorReset();
    } else {
      this.clearErrorReset();
      if (this.liveRegionEl) {
        this.liveRegionEl.textContent = "";
      }
    }

    this.updateTitleForState(safeState, {
      errorCode,
      immediate: payload.skipTextAnimation || this.prefersReducedMotion,
    });
    this.notifyStateChange();
  }

  getPublicState() {
    const status = mapUiStateToStatus(this.currentState);
    const errorCode = this.currentState === CONNECTION_UI_STATE.ERROR ? this.lastErrorCode : "";
    return {
      uiState: this.currentState,
      status,
      errorCode: errorCode || undefined,
      isBusy: this.isActionInFlight || this.currentState === CONNECTION_UI_STATE.CONNECTING,
      isPolling: this.pollingStarted,
    };
  }

  subscribeState(listener) {
    if (typeof listener !== "function") {
      return () => {};
    }
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  notifyStateChange() {
    const snapshot = this.getPublicState();
    this.stateListeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch (_) {
        // no-op
      }
    });
    if (typeof window.CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("znet:connection-state", {
        detail: snapshot,
      }));
    }
  }

  updateTitleForState(stateName, options = {}) {
    if (!this.titleEl || !this.line1El || !this.line2El) {
      return;
    }
    const nextCopy = stateName === CONNECTION_UI_STATE.ERROR
      ? { line1: "ОШИБКА", line2: normalizeErrorCode(options.errorCode) }
      : (CONNECTION_COPY[stateName] || CONNECTION_COPY[CONNECTION_UI_STATE.IDLE]);
    const textKey = `${nextCopy.line1}|${nextCopy.line2}`;
    if (textKey === this.lastTextKey) {
      return;
    }
    this.lastTextKey = textKey;

    const applyCopy = () => {
      this.line1El.textContent = nextCopy.line1;
      this.line2El.textContent = nextCopy.line2 || "\u00A0";
      this.line2El.dataset.empty = nextCopy.line2 ? "false" : "true";
    };

    if (options.immediate) {
      applyCopy();
      return;
    }

    if (this.hasGsap && !this.prefersReducedMotion && typeof window.gsap !== "undefined") {
      window.gsap.killTweensOf(this.titleEl);
      window.gsap.to(this.titleEl, {
        y: -7,
        opacity: 0,
        duration: 0.16,
        ease: "power2.out",
        onComplete: () => {
          applyCopy();
          window.gsap.fromTo(this.titleEl, {
            y: 8,
            opacity: 0,
          }, {
            y: 0,
            opacity: 1,
            duration: 0.28,
            ease: "power3.out",
            clearProps: "transform,opacity",
          });
        },
      });
      return;
    }

    if (typeof this.titleEl.animate === "function") {
      const fadeOut = this.titleEl.animate([
        { opacity: 1, transform: "translateY(0px)" },
        { opacity: 0, transform: "translateY(-6px)" },
      ], {
        duration: 150,
        easing: "cubic-bezier(.32,.08,.24,1)",
        fill: "forwards",
      });
      fadeOut.onfinish = () => {
        applyCopy();
        this.titleEl.animate([
          { opacity: 0, transform: "translateY(6px)" },
          { opacity: 1, transform: "translateY(0px)" },
        ], {
          duration: 220,
          easing: "cubic-bezier(.16,.84,.24,1)",
          fill: "forwards",
        });
      };
      return;
    }

    applyCopy();
  }

  scheduleErrorReset() {
    this.clearErrorReset();
    this.errorResetTimer = window.setTimeout(async () => {
      this.errorResetTimer = 0;
      try {
        const status = await this.api.getStatus();
        if (String(status?.state || "").toLowerCase() === "error") {
          this.setState(CONNECTION_UI_STATE.IDLE);
          this.lastStatusKey = "disconnected|";
          return;
        }
        this.syncFromStatus(status, { immediate: true, force: true });
      } catch (_) {
        this.setState(CONNECTION_UI_STATE.IDLE);
      }
    }, 3000);
  }

  clearErrorReset() {
    if (!this.errorResetTimer) {
      return;
    }
    window.clearTimeout(this.errorResetTimer);
    this.errorResetTimer = 0;
  }

  handlePointerEnter(event) {
    if (event.pointerType && event.pointerType !== "mouse") {
      return;
    }
    this.updateCursor(event);
    if (this.currentState === CONNECTION_UI_STATE.IDLE) {
      this.btn.classList.add("is-hovered");
    }
  }

  handlePointerMove(event) {
    if (event.pointerType && event.pointerType !== "mouse") {
      return;
    }
    this.updateCursor(event);
    if (this.currentState === CONNECTION_UI_STATE.IDLE) {
      this.btn.classList.add("is-hovered");
    }
  }

  handlePointerLeave(event) {
    if (event.pointerType && event.pointerType !== "mouse") {
      return;
    }
    this.updateCursor(event);
    this.btn.classList.remove("is-hovered");
  }

  async toggleConnection(sourceState, meta = {}) {
    const source = String(meta.source || "unknown");
    if (this.isInteractionBlocked()) {
      this.emitVpnAction({
        phase: "blocked",
        source,
        currentState: mapUiStateToStatus(this.currentState),
      });
      return;
    }
    const shouldConnect = sourceState !== CONNECTION_UI_STATE.CONNECTED;
    const intent = shouldConnect ? "connect" : "disconnect";
    this.isActionInFlight = true;
    this.emitVpnAction({
      phase: "request",
      source,
      intent,
      currentState: mapUiStateToStatus(this.currentState),
    });

    try {
      if (shouldConnect) {
        this.setState(CONNECTION_UI_STATE.CONNECTING);
        await this.api.connect({
          serverUrl: this.ctx?.state?.serverUrl || "",
        });
      } else {
        await this.api.disconnect();
      }
      const status = await this.api.getStatus();
      this.syncFromStatus(status, { immediate: true, force: true });
      this.emitVpnAction({
        phase: "result",
        source,
        intent,
        status: String(status?.state || "unknown"),
        errorCode: status?.error ? normalizeErrorCode(status.error) : "",
      });
    } catch (error) {
      const fallbackCode = error && typeof error === "object" && "code" in error
        ? error.code
        : "API";
      const normalizedCode = normalizeErrorCode(fallbackCode);
      this.setState(CONNECTION_UI_STATE.ERROR, { errorCode: normalizedCode });
      this.emitVpnAction({
        phase: "error",
        source,
        intent,
        errorCode: normalizedCode,
      });
    } finally {
      this.isActionInFlight = false;
    }
  }

  /**
   * Emit connection action telemetry.
   * @param {object} payload
   */
  emitVpnAction(payload) {
    if (!this.reportAction) {
      return;
    }
    this.reportAction("vpn-action", payload || {});
  }

  isInteractionBlocked() {
    return this.isActionInFlight
      || this.currentState === CONNECTION_UI_STATE.CONNECTING
      || this.currentState === CONNECTION_UI_STATE.ERROR;
  }

  updateCursor(event) {
    const rect = this.btn.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return;
    }
    const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, event.clientY - rect.top));
    this.btn.style.setProperty("--circle-cursor-x", `${x}px`);
    this.btn.style.setProperty("--circle-cursor-y", `${y}px`);
  }
}

/**
 * Create external connection facade API.
 * @param {ConnectionUiController} controller
 * @returns {object}
 */
function createConnectionButtonApi(controller) {
  const api = {
    version: "1.0.0",
    states: Object.freeze({
      IDLE: "idle",
      CONNECTING: "connecting",
      CONNECTED: "connected",
      ERROR: "error",
    }),
    getState() {
      return controller.getPublicState();
    },
    setIdle(options) {
      controller.isActionInFlight = false;
      controller.setState(CONNECTION_UI_STATE.IDLE, normalizeApiTransitionOptions(options));
      return controller.getPublicState();
    },
    setConnecting(options) {
      controller.isActionInFlight = false;
      controller.setState(CONNECTION_UI_STATE.CONNECTING, normalizeApiTransitionOptions(options));
      return controller.getPublicState();
    },
    setConnected(options) {
      controller.isActionInFlight = false;
      controller.setState(CONNECTION_UI_STATE.CONNECTED, normalizeApiTransitionOptions(options));
      return controller.getPublicState();
    },
    setError(errorCode, options) {
      const nextCode = normalizeErrorCode(errorCode);
      controller.isActionInFlight = false;
      controller.setState(CONNECTION_UI_STATE.ERROR, {
        errorCode: nextCode,
        ...normalizeApiTransitionOptions(options),
      });
      return controller.getPublicState();
    },
    setStatus(input, options) {
      const normalized = normalizeApiStateInput(input);
      controller.isActionInFlight = false;
      controller.setState(normalized.uiState, {
        errorCode: normalized.errorCode,
        ...normalizeApiTransitionOptions(options),
      });
      return controller.getPublicState();
    },
    syncStatus(status, options) {
      const syncOptions = options && typeof options === "object" ? options : {};
      controller.syncFromStatus(status, {
        immediate: syncOptions.immediate !== false,
        force: syncOptions.force !== false,
      });
      return controller.getPublicState();
    },
    async connect() {
      await controller.toggleConnection(CONNECTION_UI_STATE.IDLE, { source: "public-api" });
      return controller.getPublicState();
    },
    async disconnect() {
      await controller.toggleConnection(CONNECTION_UI_STATE.CONNECTED, { source: "public-api" });
      return controller.getPublicState();
    },
    async toggle() {
      const sourceState = controller.currentState === CONNECTION_UI_STATE.CONNECTED
        ? CONNECTION_UI_STATE.CONNECTED
        : CONNECTION_UI_STATE.IDLE;
      await controller.toggleConnection(sourceState, { source: "public-api" });
      return controller.getPublicState();
    },
    async refresh() {
      await controller.refreshStatus(true);
      return controller.getPublicState();
    },
    startPolling() {
      controller.startPolling();
      return controller.getPublicState();
    },
    stopPolling() {
      controller.stopPolling();
      return controller.getPublicState();
    },
    subscribe(listener) {
      return controller.subscribeState(listener);
    },
  };
  return Object.freeze(api);
}

/**
 * Setup connect button and publish public window APIs.
 * @param {object} ctx
 */
export function setupConnectBtn(ctx, deps = {}) {
  const btn = ctx.elements.connectBtn;
  if (!btn) {
    return;
  }

  const reportAction = typeof deps?.reportAction === "function" ? deps.reportAction : null;
  const api = createVpnApiAdapter(ctx);
  const controller = new ConnectionUiController({
    ctx,
    btn,
    titleEl: ctx.elements.connectionTitle,
    line1El: ctx.elements.connectionLine1,
    line2El: ctx.elements.connectionLine2,
    liveRegionEl: ctx.elements.connectionLive,
    api,
    reportAction,
    prefersReducedMotion: ctx.prefersReducedMotion,
    hasGsap: ctx.hasGsap,
  });

  controller.init();
  const connectionApi = createConnectionButtonApi(controller);

  window.ZNET_CONNECTION_API = connectionApi;
  window.ZNET_UI = window.ZNET_UI || {};
  window.ZNET_UI.connection = connectionApi;

  window.addEventListener("beforeunload", () => {
    controller.stopPolling();
  }, { once: true });
}
