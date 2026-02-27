import { randomInt, sleep } from "../utils/utils_net.js";

/**
 * Normalize error code.
 * @param {unknown} rawCode
 * @returns {string}
 */
export function normalizeErrorCode(rawCode) {
  const normalized = String(rawCode || "").trim().toUpperCase();
  return normalized || "UNKNOWN";
}

/**
 * Normalize external VPN status into UI-friendly shape.
 * @param {unknown} rawStatus
 * @returns {{state: string, connected: boolean, connecting: boolean, error?: string, raw?: unknown}}
 */
export function normalizeVpnStatus(rawStatus) {
  const fallback = {
    state: "disconnected",
    connected: false,
    connecting: false,
    raw: rawStatus,
  };
  if (!rawStatus) {
    return fallback;
  }

  const statusObj = typeof rawStatus === "string"
    ? { state: rawStatus }
    : rawStatus;
  if (!statusObj || typeof statusObj !== "object") {
    return fallback;
  }

  const rawState = String(statusObj.state || statusObj.status || "").trim().toLowerCase();
  if (rawState === "connected") {
    return {
      state: "connected",
      connected: true,
      connecting: false,
      raw: rawStatus,
    };
  }
  if (rawState === "connecting") {
    return {
      state: "connecting",
      connected: false,
      connecting: true,
      raw: rawStatus,
    };
  }
  if (rawState === "error" || rawState === "failed") {
    return {
      state: "error",
      connected: false,
      connecting: false,
      error: normalizeErrorCode(statusObj.errorCode || statusObj.code),
      raw: rawStatus,
    };
  }
  return fallback;
}

/**
 * Create mock API used when native bridge is unavailable.
 * @returns {{getStatus: Function, connect: Function, disconnect: Function}}
 */
export function createMockVpnApi() {
  const mockState = {
    state: "disconnected",
    errorCode: undefined,
    requestToken: 0,
  };

  return {
    async getStatus() {
      return normalizeVpnStatus({
        state: mockState.state,
        errorCode: mockState.errorCode,
      });
    },
    async connect() {
      mockState.requestToken += 1;
      const token = mockState.requestToken;
      if (mockState.state === "connected" || mockState.state === "connecting") {
        return normalizeVpnStatus({ state: mockState.state, errorCode: mockState.errorCode });
      }
      mockState.state = "connecting";
      mockState.errorCode = undefined;
      await sleep(randomInt(1200, 2000));
      if (token !== mockState.requestToken) {
        return normalizeVpnStatus({ state: mockState.state, errorCode: mockState.errorCode });
      }
      if (Math.random() <= 0.8) {
        mockState.state = "connected";
        mockState.errorCode = undefined;
        return normalizeVpnStatus({ state: mockState.state });
      }
      mockState.state = "error";
      mockState.errorCode = Math.random() > 0.5 ? "TIMEOUT" : "AUTH";
      return normalizeVpnStatus({ state: mockState.state, errorCode: mockState.errorCode });
    },
    async disconnect() {
      mockState.requestToken += 1;
      await sleep(randomInt(80, 240));
      mockState.state = "disconnected";
      mockState.errorCode = undefined;
      return normalizeVpnStatus({ state: "disconnected" });
    },
  };
}

/**
 * Create bridge adapter around native Kotlin bridge.
 * @param {object} bridgeVpn
 * @returns {{getStatus: Function, connect: Function, disconnect: Function}}
 */
export function createBridgeVpnApi(bridgeVpn) {
  return {
    async getStatus() {
      const rawStatus = await bridgeVpn.getStatus();
      return normalizeVpnStatus(rawStatus);
    },
    async connect(params = {}) {
      await bridgeVpn.connect(params || {});
      return this.getStatus();
    },
    async disconnect() {
      await bridgeVpn.disconnect();
      return this.getStatus();
    },
  };
}

/**
 * Create VPN API adapter used by UI.
 * @param {object} ctx
 * @returns {{connect: Function, disconnect: Function, getStatus: Function}}
 */
export function createVpnApiAdapter(ctx) {
  const mockApi = createMockVpnApi();
  const resolveBridgeApi = () => {
    const bridgeVpn = window.ZNET_BRIDGE?.vpn;
    const hasBridge = Boolean(bridgeVpn)
      && typeof bridgeVpn.getStatus === "function"
      && typeof bridgeVpn.connect === "function"
      && typeof bridgeVpn.disconnect === "function";
    if (!hasBridge) return null;
    return createBridgeVpnApi(bridgeVpn);
  };

  return {
    async getStatus() {
      const api = resolveBridgeApi() || mockApi;
      return api.getStatus();
    },
    async connect(params = {}) {
      const api = resolveBridgeApi() || mockApi;
      return api.connect(params || {});
    },
    async disconnect() {
      const api = resolveBridgeApi() || mockApi;
      return api.disconnect();
    },
  };
}
