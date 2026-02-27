import { ACTION_ENDPOINTS } from "../core/constants.js";
import { baseActionPayload as buildBaseActionPayload } from "../api/api_base.js";
import { fireAndForget } from "../api/api_telemetry.js";

/**
 * Create full/inline edit stack controllers.
 * Legacy logic is preserved and wrapped for ESM usage.
 * @param {object} ctx
 * @param {{showProfileEditStatus: Function}} deps
 * @returns {{FullEditStack: object, InlineSettingsStack: object, tryActivateFullPanelForAction: Function, resetFullPanelsToDefault: Function, setActiveActionButton: Function}}
 */
export function createEditStacks(ctx, deps = {}) {
    const elements = ctx.elements;
    const tabletSplitMq = ctx.tabletSplitMq;
    const prefersReducedMotion = ctx.prefersReducedMotion;
    const data = ctx.data;
    const notificationsApiUrl = ctx.notificationsApiUrl;
    const notificationsFeedUrl = ctx.notificationsFeedUrl;
    const baseActionPayload = () => buildBaseActionPayload(ctx);
    const showProfileEditStatus = (message, tone) => {
        if (typeof deps.showProfileEditStatus === "function") {
            deps.showProfileEditStatus(ctx, message, tone);
        }
    };
    function isTabletSplitLayoutActive() {
        return Boolean(tabletSplitMq?.matches);
    }

    function fullPanelByScreen(screenId) {
        if (screenId === "profile") {
            return elements.profileFullPanel;
        }
        if (screenId === "settings") {
            return elements.settingsFullPanel;
        }
        if (screenId === "connection") {
            return elements.connectionFullPanel;
        }
        return null;
    }

    function setActiveFullView(screenId, viewId) {
        const panel = fullPanelByScreen(screenId);
        if (!panel || !viewId) {
            return false;
        }
        const views = Array.from(panel.querySelectorAll(".fullEditView[data-full-view]"));
        if (!views.length) {
            return false;
        }
        let hasMatch = false;
        views.forEach((view) => {
            const isActive = view.dataset.fullView === viewId;
            view.classList.toggle("is-active", isActive);
            if (isActive) {
                hasMatch = true;
            }
        });
        return hasMatch;
    }

    function setActiveActionButton(sourceEl) {
        const group = sourceEl?.closest(".EditActions");
        if (!group) {
            return;
        }
        group.querySelectorAll(".EditActionItem").forEach((button) => {
            button.classList.toggle("is-active", button === sourceEl);
        });
    }

    function viewByAction(screenId, action) {
        const profileMap = {
            "toggle-edit-form": "profile-edit",
            "edit-work": "profile-edit",
            "invite-friend": "profile-invite",
            "payment-history": "profile-payments",
            "notifications": "profile-notifications",
            "support": "profile-support",
        };
        const settingsMap = {
            "usage-stats": "settings-usage",
            "interface-settings": "settings-interface",
            "support": "settings-support",
        };
        if (screenId === "profile") {
            return profileMap[action] || "";
        }
        if (screenId === "settings") {
            return settingsMap[action] || "";
        }
        return "";
    }

    function tryActivateFullPanelForAction(action, sourceEl) {
        if (!action || !sourceEl || !isTabletSplitLayoutActive()) {
            return false;
        }
        const screen = sourceEl.closest(".screen[data-screen]");
        const screenId = screen?.dataset.screen || "";
        const targetView = viewByAction(screenId, action);
        if (!targetView) {
            return false;
        }
        const activated = setActiveFullView(screenId, targetView);
        if (activated) {
            setActiveActionButton(sourceEl);
        }
        return activated;
    }

    function resetFullPanelsToDefault() {
        setActiveFullView("profile", "profile-default");
        setActiveFullView("settings", "settings-default");
        document.querySelectorAll(".EditActionItem.is-active").forEach((button) => {
            button.classList.remove("is-active");
        });
    }

    const FullEditStack = (() => {
        const overlay = elements.fullEditOverlay;
        const stackRoot = elements.fullEditStack;
        const mobileMq = typeof window.matchMedia === "function"
            ? window.matchMedia("(max-width: 980px)")
            : null;
        const sheetStack = [];
        const fallbackViewByAction = {
            "toggle-edit-form": "settings",
            "edit-work": "settings",
            "invite-friend": "subscription",
            "payment-history": "subscription",
            "usage-stats": "servers",
            "notifications": "news",
            "interface-settings": "interface",
            "support": "support",
        };
        const viewTitles = {
            settings: "Настройки",
            news: "Уведомления",
            interface: "Настройки интерфейса",
            servers: "Маршрутизация",
            subscription: "Подписка и аккаунт",
            support: "Поддержка",
            service: "Служебное",
        };
        const linearViews = ["settings", "servers", "subscription", "support"];
        const textStoragePrefix = "znet_full_edit_text_";
        const routingStorageKey = "znet_routing_settings_v1";
        const routingModes = {
            all_vpn: "all_vpn",
            only_selected: "only_selected",
            all_except_selected: "all_except_selected",
        };
        const routingModeValues = new Set(Object.values(routingModes));
        const routingPresetZones = [
            ".com",
            ".de",
            ".net",
            ".org",
            ".xyz",
            ".cn",
            ".ru",
            ".top",
            ".info",
            ".uk",
            ".shop",
            ".online",
            ".nl",
            ".ch",
            ".br",
            ".eu",
            ".store",
            ".fr",
            ".us",
            ".it",
        ];
        const serviceSettingsStorageKey = "znet_service_settings_v1";
        const serviceSettingKeys = {
            vpnDns: "vpn_dns",
            localSocksPort: "local_socks_port",
            apps: "apps",
            mtu: "mtu",
        };
        const serviceSettingSaveOrder = [
            serviceSettingKeys.vpnDns,
            serviceSettingKeys.localSocksPort,
            serviceSettingKeys.apps,
            serviceSettingKeys.mtu,
        ];
        const serviceSettingsDefaults = {
            [serviceSettingKeys.vpnDns]: "",
            [serviceSettingKeys.localSocksPort]: "10808",
            [serviceSettingKeys.apps]: [],
            [serviceSettingKeys.mtu]: "1500",
        };
        const serviceInstalledApps = [
            { id: "telegram", title: "Telegram" },
            { id: "whatsapp", title: "WhatsApp" },
            { id: "chrome", title: "Google Chrome" },
            { id: "yandex-browser", title: "Yandex Browser" },
            { id: "firefox", title: "Firefox" },
            { id: "discord", title: "Discord" },
            { id: "steam", title: "Steam" },
            { id: "spotify", title: "Spotify" },
            { id: "youtube", title: "YouTube" },
            { id: "netflix", title: "Netflix" },
            { id: "tiktok", title: "TikTok" },
            { id: "instagram", title: "Instagram" },
            { id: "vk", title: "VK" },
            { id: "x", title: "X (Twitter)" },
            { id: "zoom", title: "Zoom" },
            { id: "slack", title: "Slack" },
            { id: "teams", title: "Microsoft Teams" },
            { id: "github", title: "GitHub" },
            { id: "chatgpt", title: "ChatGPT" },
            { id: "outlook", title: "Outlook" },
        ];
        const serviceSettingKeySet = new Set(Object.values(serviceSettingKeys));
        const serviceAppIdSet = new Set(serviceInstalledApps.map((item) => item.id));
        const serviceAppTitleById = new Map(serviceInstalledApps.map((item) => [item.id, item.title]));
        const serviceLogsEndpoint = String(
            data.serviceLogsEndpoint || data.logsEndpoint || ACTION_ENDPOINTS["service-logs"] || "/api/app/profile/logs"
        ).trim();
        const overlayHashPrefix = "#overlay-";
        const overlayHistoryStateKey = "znetOverlayStack";
        const overlayHashRegistry = new Map();

        let lastFocusedElement = null;
        let animationTimer = null;
        let isAnimating = false;
        let navSyncFrame = 0;

        function isMobileMode() {
            return Boolean(mobileMq?.matches);
        }

        function clearAnimationTimer() {
            if (animationTimer) {
                window.clearTimeout(animationTimer);
                animationTimer = null;
            }
            isAnimating = false;
        }

        function markAnimating(duration) {
            clearAnimationTimer();
            if (!duration || duration <= 0) {
                return;
            }
            isAnimating = true;
            animationTimer = window.setTimeout(() => {
                isAnimating = false;
                animationTimer = null;
            }, duration);
        }

        function lockScroll() {
            document.documentElement.classList.add("no-scroll");
            document.body.classList.add("no-scroll");
        }

        function unlockScroll() {
            document.documentElement.classList.remove("no-scroll");
            document.body.classList.remove("no-scroll");
        }

        function normalizeViewId(rawValue) {
            return String(rawValue || "").trim().toLowerCase();
        }

        function normalizeOverlayHashToken(rawValue) {
            const cleaned = String(rawValue || "")
                .trim()
                .toLowerCase()
                .replace(/\s+/g, "-")
                .replace(/[^a-z0-9Р°-яё-]+/gi, "")
                .replace(/-+/g, "-")
                .replace(/^-+|-+$/g, "");
            return cleaned || "sheet";
        }

        function buildOverlayHash(headerText) {
            return `${overlayHashPrefix}${normalizeOverlayHashToken(headerText)}`;
        }

        function isOverlayHash(rawHash) {
            return String(rawHash || "").trim().toLowerCase().startsWith(overlayHashPrefix);
        }

        function getSheetHeaderText(sheetEl, fallbackTitle) {
            const fromHeader = sheetEl?.querySelector(".sheet-header h3")?.textContent;
            const resolved = String(fromHeader || fallbackTitle || "").trim();
            return resolved || viewTitles.settings;
        }

        function normalizeSheetPayload(rawPayload) {
            if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) {
                return null;
            }
            const payload = {};
            if ("sourceAction" in rawPayload) {
                payload.sourceAction = String(rawPayload.sourceAction || "");
            }
            if ("sourceTitle" in rawPayload) {
                payload.sourceTitle = String(rawPayload.sourceTitle || "");
            }
            return Object.keys(payload).length ? payload : null;
        }

        function buildHistorySnapshot() {
            return sheetStack.map((item) => ({
                viewId: item.viewId,
                payload: normalizeSheetPayload(item.payload),
                title: String(item.title || ""),
                hash: String(item.hash || ""),
            }));
        }

        function normalizeHistorySnapshot(rawSnapshot) {
            if (!Array.isArray(rawSnapshot) || !rawSnapshot.length) {
                return null;
            }
            const normalized = rawSnapshot
                .map((entry) => {
                    const viewId = normalizeViewId(entry?.viewId);
                    if (!viewId) {
                        return null;
                    }
                    const title = String(entry?.title || viewTitles[viewId] || viewTitles.settings).trim()
                        || viewTitles[viewId]
                        || viewTitles.settings;
                    let payload = normalizeSheetPayload(entry?.payload);
                    if (!payload || !payload.sourceTitle) {
                        payload = {
                            ...(payload || {}),
                            sourceTitle: title,
                        };
                    }
                    const hash = isOverlayHash(entry?.hash)
                        ? String(entry.hash || "").trim()
                        : buildOverlayHash(title);
                    return {
                        viewId,
                        payload,
                        title,
                        hash,
                    };
                })
                .filter(Boolean);
            return normalized.length ? normalized : null;
        }

        function readHistorySnapshot() {
            return normalizeHistorySnapshot(window.history.state?.[overlayHistoryStateKey]);
        }

        function pushHistorySnapshot() {
            const top = getTopSheet();
            if (!top) {
                return;
            }
            window.history.pushState({
                [overlayHistoryStateKey]: buildHistorySnapshot(),
            }, "", top.hash);
        }

        function stackSignature(stack) {
            return (Array.isArray(stack) ? stack : [])
                .map((entry) => `${entry.viewId}:${entry.hash}`)
                .join("|");
        }

        function resolveViewId(sourceEl) {
            const explicit = normalizeViewId(sourceEl?.dataset?.editView);
            if (explicit) {
                if (explicit === "about") {
                    return "service";
                }
                return explicit;
            }

            const action = normalizeViewId(sourceEl?.dataset?.action);
            if (fallbackViewByAction[action]) {
                return fallbackViewByAction[action];
            }

            const title = String(
                sourceEl?.querySelector(".actionTitle")?.textContent || ""
            ).trim().toLowerCase();
            if (!title) {
                return "settings";
            }
            if (title.includes("служеб") || title.includes("лог")) {
                return "service";
            }
            if (title.includes("сервер") || title.includes("маршрут") || title.includes("трафик")) {
                return "servers";
            }
            if (title.includes("подпис") || title.includes("плат") || title.includes("аккаунт")) {
                return "subscription";
            }
            if (title.includes("поддерж")) {
                return "support";
            }
            if (title.includes("уведом")) {
                return "news";
            }
            if (title.includes("настро")) {
                return "settings";
            }
            return "settings";
        }

        function isOpen() {
            return Boolean(overlay?.classList.contains("is-open"));
        }

        function getTopSheet() {
            return sheetStack[sheetStack.length - 1] || null;
        }

        function getFocusableInSheet(sheetEl) {
            if (!sheetEl) {
                return null;
            }
            const selector = [
                ".sheet-back",
                ".sheet-close",
                "button:not([disabled])",
                "a[href]",
                "input:not([disabled])",
                "select:not([disabled])",
                "textarea:not([disabled])",
                "[tabindex]:not([tabindex='-1'])",
            ].join(",");
            const target = sheetEl.querySelector(selector);
            return target instanceof HTMLElement ? target : null;
        }

        function focusActiveSheetHeader() {
            const top = getTopSheet();
            const target = getFocusableInSheet(top?.el || null);
            if (target) {
                target.focus({ preventScroll: true });
            }
        }

        function escapeHtml(value) {
            return String(value || "")
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&#39;");
        }

        function formatNewsDate(rawValue) {
            const candidate = String(rawValue || "").trim();
            if (!candidate) {
                return "";
            }
            const parsed = new Date(candidate);
            if (Number.isNaN(parsed.getTime())) {
                return "";
            }
            try {
                return new Intl.DateTimeFormat("ru-RU", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                }).format(parsed);
            } catch (_) {
                return parsed.toISOString().slice(0, 16).replace("T", " ");
            }
        }

        function normalizeNewsItem(rawItem, index = 0) {
            if (!rawItem || typeof rawItem !== "object") {
                return null;
            }
            const title = String(rawItem.title || rawItem.name || "").trim() || "Уведомление";
            const message = String(rawItem.message || rawItem.description || "").trim();
            const link = String(rawItem.link || rawItem.url || "").trim();
            const publishedAtRaw = String(rawItem.published_at || rawItem.publishedAt || "").trim();
            const publishedAtText = formatNewsDate(publishedAtRaw);
            return {
                id: String(rawItem.id || `news-${index}`),
                title,
                message,
                link,
                publishedAtText,
            };
        }

        function resolveNotificationsApiUrl(limit = 20) {
            const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 20;
            try {
                const url = new URL(notificationsApiUrl || "/api/notifications", window.location.origin);
                if (!url.searchParams.has("limit")) {
                    url.searchParams.set("limit", String(safeLimit));
                }
                return url.toString();
            } catch (_) {
                return `/api/notifications?limit=${safeLimit}`;
            }
        }

        async function fetchNewsItems(limit = 20) {
            const response = await fetch(resolveNotificationsApiUrl(limit), {
                method: "GET",
                headers: {
                    Accept: "application/json",
                },
            });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const payload = await response.json();
            const rawItems = Array.isArray(payload?.data?.items) ? payload.data.items : [];
            return rawItems
                .map((item, index) => normalizeNewsItem(item, index))
                .filter(Boolean);
        }

        function renderNewsItems(targetEl, items) {
            if (!(targetEl instanceof HTMLElement)) {
                return;
            }
            targetEl.innerHTML = "";

            if (!Array.isArray(items) || !items.length) {
                const empty = document.createElement("p");
                empty.className = "fullEditHint newsFeedEmpty";
                empty.textContent = "Тут скоро будет что-то интересное";
                targetEl.appendChild(empty);
                return;
            }

            const fragment = document.createDocumentFragment();
            items.forEach((item) => {
                const article = document.createElement("article");
                article.className = "newsFeedItem";

                const title = document.createElement("h4");
                title.className = "newsFeedTitle";
                title.textContent = item.title;
                article.appendChild(title);

                if (item.publishedAtText) {
                    const date = document.createElement("p");
                    date.className = "newsFeedMeta";
                    date.textContent = item.publishedAtText;
                    article.appendChild(date);
                }

                if (item.message) {
                    const message = document.createElement("p");
                    message.className = "newsFeedText";
                    message.textContent = item.message;
                    article.appendChild(message);
                }

                if (item.link) {
                    const link = document.createElement("a");
                    link.className = "newsFeedLink";
                    link.href = item.link;
                    link.target = "_blank";
                    link.rel = "noopener";
                    link.textContent = "Открыть";
                    article.appendChild(link);
                }

                fragment.appendChild(article);
            });

            targetEl.appendChild(fragment);
        }

        async function fillNewsFeed(sheetEl, options = {}) {
            const list = sheetEl?.querySelector("[data-news-list]");
            if (!(list instanceof HTMLElement)) {
                return;
            }
            const silent = Boolean(options.silent);
            const limit = Number(options.limit || 20);
            if (!silent) {
                list.innerHTML = `<p class="fullEditHint">Загрузка новостей...</p>`;
            }
            try {
                const items = await fetchNewsItems(limit);
                renderNewsItems(list, items);
            } catch (_) {
                renderNewsItems(list, []);
            }
        }

        function reportOverlayAction(action, payload = {}) {
            const endpoint = ACTION_ENDPOINTS[action];
            if (!endpoint) {
                return;
            }
            void fireAndForget(endpoint, {
                action,
                ...payload,
                ...baseActionPayload(),
            });
        }

        function storageKey(viewId) {
            return `${textStoragePrefix}${normalizeViewId(viewId) || "settings"}`;
        }

        function readSavedText(viewId) {
            try {
                return localStorage.getItem(storageKey(viewId)) || "";
            } catch (_) {
                return "";
            }
        }

        function writeSavedText(viewId, value) {
            try {
                localStorage.setItem(storageKey(viewId), String(value || ""));
            } catch (_) {
                // no-op
            }
        }

        function isTextControl(control) {
            return control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement;
        }

        function normalizeRoutingDomainToken(rawValue) {
            let token = String(rawValue || "").trim().toLowerCase();
            if (!token) {
                return "";
            }
            token = token.replace(/^['"`]+|['"`]+$/g, "");
            if (!token) {
                return "";
            }
            if (token.includes("://")) {
                try {
                    token = String(new URL(token).hostname || token);
                } catch (_) {
                    token = token.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
                }
            }
            token = token.split(/[/?#]/)[0] || token;
            token = token.replace(/:\d+$/g, "");
            token = token.replace(/^\*+\./, ".");
            token = token.replace(/\.+$/g, "");
            token = token.replace(/^[,;]+|[,;]+$/g, "");
            if (!token) {
                return "";
            }
            if (token.startsWith(".")) {
                if (!/^\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(token)) {
                    return "";
                }
                return token;
            }
            if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(token)) {
                return "";
            }
            if (!token.includes(".")) {
                return "";
            }
            const labels = token.split(".");
            if (labels.some((label) => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) {
                return "";
            }
            return token;
        }

        function parseRoutingDomainList(rawValue) {
            let source = rawValue;
            if (typeof source === "string") {
                const trimmed = source.trim();
                if (!trimmed) {
                    return [];
                }
                if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
                    try {
                        source = JSON.parse(trimmed);
                    } catch (_) {
                        source = trimmed;
                    }
                } else {
                    source = trimmed;
                }
            }

            const tokens = [];
            const pushTokensFrom = (value) => {
                String(value || "")
                    .split(/[\s,;]+/)
                    .map((item) => String(item || "").trim())
                    .filter(Boolean)
                    .forEach((item) => tokens.push(item));
            };

            if (Array.isArray(source)) {
                source.forEach((item) => pushTokensFrom(item));
            } else {
                pushTokensFrom(source);
            }

            const seen = new Set();
            const list = [];
            tokens.forEach((token) => {
                const normalized = normalizeRoutingDomainToken(token);
                if (!normalized || seen.has(normalized)) {
                    return;
                }
                seen.add(normalized);
                list.push(normalized);
            });
            return list;
        }

        function buildRoutingDomainsState(rawValue) {
            const domainList = parseRoutingDomainList(rawValue);
            return {
                domainList,
                domains: domainList.join("\n"),
                domainsJson: JSON.stringify(domainList),
            };
        }

        function routingPresetDomainList() {
            return parseRoutingDomainList(routingPresetZones);
        }

        function normalizeRoutingMode(rawValue) {
            const normalized = String(rawValue || "").trim().toLowerCase();
            if (routingModeValues.has(normalized)) {
                return normalized;
            }
            return routingModes.all_vpn;
        }

        function buildRoutingDomainItemMarkup(rawDomain) {
            const domain = normalizeRoutingDomainToken(rawDomain);
            if (!domain) {
                return "";
            }
            const safeDomain = escapeHtml(domain);
            return `
                <div class="planOption routingDomainItem" data-routing-domain-item data-routing-domain-value="${safeDomain}">
                  <span class="planMeta">
                    <span class="planTitle">${safeDomain}</span>
                  </span>
                  <button
                    class="inlineResetBtn routingDomainRemoveBtn"
                    data-action="remove-routing-domain"
                    data-routing-domain-value="${safeDomain}"
                    type="button"
                    aria-label="Remove ${safeDomain}"
                  >
                    <i class="ti ti-x"></i>
                  </button>
                </div>
            `;
        }

        function buildRoutingDomainListMarkup(rawDomains) {
            const domainList = parseRoutingDomainList(rawDomains);
            if (!domainList.length) {
                return `<p class="fullEditHint routingDomainEmpty" data-routing-domain-empty>\u0421\u043f\u0438\u0441\u043e\u043a \u043f\u0443\u0441\u0442.</p>`;
            }
            return domainList.map((domain) => buildRoutingDomainItemMarkup(domain)).join("");
        }

        function getRoutingDomainInput(sheetEl) {
            if (!(sheetEl instanceof HTMLElement) || !isRoutingViewId(sheetEl.dataset.sheet)) {
                return null;
            }
            const input = sheetEl.querySelector("[data-routing-domain-input]");
            return input instanceof HTMLInputElement ? input : null;
        }

        function getRoutingDomainListElement(sheetEl) {
            if (!(sheetEl instanceof HTMLElement) || !isRoutingViewId(sheetEl.dataset.sheet)) {
                return null;
            }
            const listEl = sheetEl.querySelector("[data-routing-domain-list]");
            return listEl instanceof HTMLElement ? listEl : null;
        }

        function readRoutingDomainListFromSheet(sheetEl) {
            const listEl = getRoutingDomainListElement(sheetEl);
            if (!(listEl instanceof HTMLElement)) {
                return [];
            }
            const fromDom = Array.from(listEl.querySelectorAll("[data-routing-domain-item]"))
                .map((item) => String(item.dataset.routingDomainValue || "").trim())
                .filter(Boolean);
            return parseRoutingDomainList(fromDom);
        }

        function setRoutingDomainListOnSheet(sheetEl, rawDomains) {
            const listEl = getRoutingDomainListElement(sheetEl);
            if (!(listEl instanceof HTMLElement)) {
                return [];
            }
            const domainList = parseRoutingDomainList(rawDomains);
            listEl.innerHTML = buildRoutingDomainListMarkup(domainList);
            return domainList;
        }

        function addRoutingDomainsFromInput(sheetEl, options = {}) {
            const input = getRoutingDomainInput(sheetEl);
            if (!(input instanceof HTMLInputElement)) {
                return null;
            }
            const typedDomains = parseRoutingDomainList(input.value || "");
            const current = readRoutingDomainListFromSheet(sheetEl);
            const merged = parseRoutingDomainList([...current, ...typedDomains]);
            const changed = merged.join("\n") !== current.join("\n");
            const finalList = changed ? setRoutingDomainListOnSheet(sheetEl, merged) : current;
            if (options.clearInput !== false) {
                input.value = "";
            }
            return {
                changed,
                domainList: finalList,
                domains: finalList.join("\n"),
                domainsJson: JSON.stringify(finalList),
            };
        }

        function removeRoutingDomainFromSheet(sheetEl, rawDomain) {
            const domain = normalizeRoutingDomainToken(rawDomain);
            if (!domain) {
                return null;
            }
            const current = readRoutingDomainListFromSheet(sheetEl);
            const next = current.filter((item) => item !== domain);
            const changed = next.length !== current.length;
            const finalList = changed ? setRoutingDomainListOnSheet(sheetEl, next) : current;
            return {
                changed,
                domainList: finalList,
                domains: finalList.join("\n"),
                domainsJson: JSON.stringify(finalList),
            };
        }

        function handleRoutingDomainInputKeydown(event) {
            if (!(event instanceof KeyboardEvent) || event.defaultPrevented || event.key !== "Enter" || event.isComposing) {
                return false;
            }
            const target = event.target;
            if (!(target instanceof HTMLInputElement) || !target.matches("[data-routing-domain-input]")) {
                return false;
            }
            const currentSheet = target.closest(".fullEditSheet");
            const result = addRoutingDomainsFromInput(currentSheet, { clearInput: true });
            if (!result) {
                return false;
            }
            event.preventDefault();
            event.stopPropagation();
            return true;
        }

        function routingDomainsCount(rawValue) {
            if (Array.isArray(rawValue?.domainList)) {
                return rawValue.domainList.length;
            }
            return parseRoutingDomainList(rawValue?.domains || rawValue).length;
        }

        function isRoutingViewId(viewId) {
            const normalized = normalizeViewId(viewId);
            return normalized === "servers" || normalized === "routing";
        }

        function routingModeActionByMode(rawMode) {
            const mode = normalizeRoutingMode(rawMode);
            if (mode === routingModes.only_selected) {
                return "routing-mode-only-selected";
            }
            if (mode === routingModes.all_except_selected) {
                return "routing-mode-all-except-selected";
            }
            return "routing-mode-all-vpn";
        }

        function resolveSettingsActionName(sourceEl, currentSheet, fallbackAction) {
            const explicit = normalizeViewId(sourceEl?.dataset?.settingsAction);
            if (explicit && ACTION_ENDPOINTS[explicit]) {
                return explicit;
            }
            if (
                sourceEl instanceof HTMLInputElement
                && sourceEl.matches("[data-settings-control='radio-switch']")
                && isRoutingViewId(currentSheet?.dataset?.sheet)
            ) {
                return routingModeActionByMode(sourceEl.value);
            }
            return fallbackAction;
        }

        function readRoutingSettings() {
            const fallbackFromSavedText = buildRoutingDomainsState(readSavedText("servers"));
            const fallbackState = fallbackFromSavedText.domainList.length
                ? fallbackFromSavedText
                : buildRoutingDomainsState(routingPresetDomainList());
            try {
                const rawValue = localStorage.getItem(routingStorageKey);
                if (!rawValue) {
                    return {
                        mode: routingModes.all_vpn,
                        domains: fallbackState.domains,
                        domainList: fallbackState.domainList,
                        domainsJson: fallbackState.domainsJson,
                    };
                }
                const parsed = JSON.parse(rawValue);
                const mode = normalizeRoutingMode(parsed?.mode);
                const hasStoredDomains = Array.isArray(parsed?.domainList) || typeof parsed?.domains === "string";
                const parsedState = buildRoutingDomainsState(
                    Array.isArray(parsed?.domainList) ? parsed.domainList : parsed?.domains
                );
                const resolvedState = hasStoredDomains ? parsedState : fallbackState;
                return {
                    mode,
                    domains: resolvedState.domains,
                    domainList: resolvedState.domainList,
                    domainsJson: resolvedState.domainsJson,
                };
            } catch (_) {
                return {
                    mode: routingModes.all_vpn,
                    domains: fallbackState.domains,
                    domainList: fallbackState.domainList,
                    domainsJson: fallbackState.domainsJson,
                };
            }
        }

        function writeRoutingSettings(mode, domains) {
            const nextMode = normalizeRoutingMode(mode);
            const nextState = buildRoutingDomainsState(domains);
            try {
                localStorage.setItem(routingStorageKey, JSON.stringify({
                    mode: nextMode,
                    domains: nextState.domains,
                    domainList: nextState.domainList,
                }));
            } catch (_) {
                // no-op
            }
            writeSavedText("servers", nextState.domains);
            return {
                mode: nextMode,
                domains: nextState.domains,
                domainList: nextState.domainList,
                domainsJson: nextState.domainsJson,
            };
        }

        function routingStateFromSheet(sheetEl) {
            if (!(sheetEl instanceof HTMLElement) || !isRoutingViewId(sheetEl.dataset.sheet)) {
                return null;
            }
            const input = getRoutingDomainInput(sheetEl);
            const checkedMode = sheetEl.querySelector(
                "[data-settings-group='routing-mode'] input[data-settings-control='radio-switch']:checked"
            );
            if (!(checkedMode instanceof HTMLInputElement)) {
                return null;
            }
            addRoutingDomainsFromInput(sheetEl, { clearInput: true });
            const domainList = readRoutingDomainListFromSheet(sheetEl);
            return {
                input,
                mode: normalizeRoutingMode(checkedMode.value),
                domainList,
                domains: domainList.join("\n"),
                domainsJson: JSON.stringify(domainList),
            };
        }

        function saveRoutingSettingsFromSheet(sheetEl, options = {}) {
            const stateFromSheet = routingStateFromSheet(sheetEl);
            if (!stateFromSheet) {
                return null;
            }
            const saved = writeRoutingSettings(stateFromSheet.mode, stateFromSheet.domainList);
            setRoutingDomainListOnSheet(sheetEl, saved.domainList);
            if (stateFromSheet.input instanceof HTMLInputElement) {
                stateFromSheet.input.value = "";
            }
            if (options.showStatus) {
                showProfileEditStatus(
                    String(options.statusMessage || "Настройки маршрутизации сохранены"),
                    String(options.statusTone || "success")
                );
            }
            return saved;
        }

        function applyRoutingPresetToSheet(sheetEl, options = {}) {
            if (!(sheetEl instanceof HTMLElement) || !isRoutingViewId(sheetEl.dataset.sheet)) {
                return null;
            }
            setRoutingDomainListOnSheet(sheetEl, routingPresetDomainList());
            const input = getRoutingDomainInput(sheetEl);
            if (input instanceof HTMLInputElement) {
                input.value = "";
            }
            return saveRoutingSettingsFromSheet(sheetEl, {
                showStatus: options.showStatus !== false,
                statusMessage: options.statusMessage || "Пресет зон применён",
                statusTone: options.statusTone || "success",
            });
        }

        function normalizeServiceSettingKey(rawValue) {
            const normalized = String(rawValue || "").trim().toLowerCase();
            return serviceSettingKeySet.has(normalized) ? normalized : "";
        }

        function isServiceViewId(viewId) {
            return normalizeViewId(viewId) === "service";
        }

        function isServiceSheet(sheetEl) {
            return sheetEl instanceof HTMLElement && isServiceViewId(sheetEl.dataset.sheet);
        }

        function cloneServiceDefaults() {
            return {
                ...serviceSettingsDefaults,
                [serviceSettingKeys.apps]: [...serviceSettingsDefaults[serviceSettingKeys.apps]],
            };
        }

        function normalizeServiceNumeric(rawValue) {
            return String(rawValue || "").replace(/\D+/g, "");
        }

        function normalizeServiceApps(rawValue) {
            let source = rawValue;
            if (typeof source === "string") {
                const trimmed = source.trim();
                if (!trimmed) {
                    return [];
                }
                try {
                    source = JSON.parse(trimmed);
                } catch (_) {
                    source = trimmed.split(/[,\n]+/);
                }
            }
            if (!Array.isArray(source)) {
                return [];
            }
            const unique = new Set();
            source.forEach((item) => {
                const id = String(item || "").trim().toLowerCase();
                if (!id || !serviceAppIdSet.has(id)) {
                    return;
                }
                unique.add(id);
            });
            return Array.from(unique);
        }

        function parseServiceAppsDraft(rawValue) {
            try {
                return normalizeServiceApps(rawValue);
            } catch (_) {
                return [];
            }
        }

        function isValidIpv4Token(token) {
            const parts = String(token || "").trim().split(".");
            if (parts.length !== 4) {
                return false;
            }
            return parts.every((part) => {
                if (!/^\d{1,3}$/.test(part)) {
                    return false;
                }
                const value = Number.parseInt(part, 10);
                return Number.isFinite(value) && value >= 0 && value <= 255;
            });
        }

        function parseIpv4List(rawValue) {
            const tokens = String(rawValue || "")
                .split(/[\s,\/]+/)
                .map((token) => String(token || "").trim())
                .filter(Boolean);
            if (!tokens.length) {
                return { ok: true, normalized: "", tokens: [] };
            }
            const unique = [];
            const seen = new Set();
            for (const token of tokens) {
                if (!isValidIpv4Token(token)) {
                    return { ok: false, normalized: "", tokens: [], invalidToken: token };
                }
                if (seen.has(token)) {
                    continue;
                }
                seen.add(token);
                unique.push(token);
            }
            return { ok: true, normalized: unique.join(", "), tokens: unique };
        }

        function normalizeServiceSettings(rawValue) {
            const defaults = cloneServiceDefaults();
            if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
                return defaults;
            }
            const normalized = cloneServiceDefaults();

            const dnsParsed = parseIpv4List(rawValue[serviceSettingKeys.vpnDns]);
            if (dnsParsed.ok) {
                normalized[serviceSettingKeys.vpnDns] = dnsParsed.normalized;
            }

            const socksDigits = normalizeServiceNumeric(rawValue[serviceSettingKeys.localSocksPort]);
            const socksPort = Number.parseInt(socksDigits, 10);
            if (Number.isFinite(socksPort) && socksPort >= 1024 && socksPort <= 65535) {
                normalized[serviceSettingKeys.localSocksPort] = String(socksPort);
            }

            const mtuDigits = normalizeServiceNumeric(rawValue[serviceSettingKeys.mtu]);
            const mtuValue = Number.parseInt(mtuDigits, 10);
            if (Number.isFinite(mtuValue) && mtuValue >= 1200 && mtuValue <= 1500) {
                normalized[serviceSettingKeys.mtu] = String(mtuValue);
            }

            normalized[serviceSettingKeys.apps] = normalizeServiceApps(rawValue[serviceSettingKeys.apps]);
            return normalized;
        }

        function readServiceSettings() {
            try {
                const rawValue = localStorage.getItem(serviceSettingsStorageKey);
                if (!rawValue) {
                    return cloneServiceDefaults();
                }
                return normalizeServiceSettings(JSON.parse(rawValue));
            } catch (_) {
                return cloneServiceDefaults();
            }
        }

        function writeServiceSettings(rawValue) {
            const normalized = normalizeServiceSettings(rawValue);
            try {
                localStorage.setItem(serviceSettingsStorageKey, JSON.stringify(normalized));
            } catch (_) {
                // no-op
            }
            return normalized;
        }

        function getServiceFieldInput(sheetEl, settingKey) {
            if (!isServiceSheet(sheetEl) || !settingKey || settingKey === serviceSettingKeys.apps) {
                return null;
            }
            return sheetEl.querySelector(`[data-service-input="${settingKey}"]`);
        }

        function formatServiceAppsCurrentValue(rawApps) {
            const appIds = normalizeServiceApps(rawApps);
            if (!appIds.length) {
                return "не выбрано";
            }
            const names = appIds
                .map((appId) => serviceAppTitleById.get(appId) || appId)
                .filter(Boolean);
            const preview = names.slice(0, 3).join(", ");
            const extra = names.length > 3 ? ` +${names.length - 3}` : "";
            return `${names.length}: ${preview}${extra}`;
        }

        function formatServiceAppsTriggerLabel(rawApps) {
            const appIds = normalizeServiceApps(rawApps);
            return appIds.length ? `Выбрано приложений: ${appIds.length}` : "Выбрать приложения";
        }

        function formatServiceCurrentValue(settingKey, value) {
            if (settingKey === serviceSettingKeys.apps) {
                return formatServiceAppsCurrentValue(value);
            }
            const text = String(value || "").trim();
            return text || "не задано";
        }

        function setServiceCurrentLine(sheetEl, settingKey, value) {
            if (!isServiceSheet(sheetEl)) {
                return;
            }
            const currentLine = sheetEl.querySelector(`[data-service-current="${settingKey}"]`);
            if (currentLine instanceof HTMLElement) {
                currentLine.textContent = formatServiceCurrentValue(settingKey, value);
            }
        }

        function syncServiceAppsPickerSelection(sheetEl, rawApps) {
            if (!isServiceSheet(sheetEl)) {
                return;
            }
            const selectedIds = normalizeServiceApps(rawApps);
            const selectedSet = new Set(selectedIds);
            sheetEl.querySelectorAll("[data-service-app-checkbox]").forEach((input) => {
                if (!(input instanceof HTMLInputElement)) {
                    return;
                }
                input.checked = selectedSet.has(String(input.value || "").trim().toLowerCase());
            });
        }

        function syncServiceAppsTriggerLabel(sheetEl, rawApps) {
            if (!isServiceSheet(sheetEl)) {
                return;
            }
            const label = sheetEl.querySelector("[data-service-apps-trigger-label]");
            if (label instanceof HTMLElement) {
                label.textContent = formatServiceAppsTriggerLabel(rawApps);
            }
        }

        function getServiceAppsDraft(sheetEl) {
            if (!isServiceSheet(sheetEl)) {
                return [];
            }
            const fromDataset = parseServiceAppsDraft(sheetEl.dataset.serviceAppsDraft);
            if (fromDataset.length || sheetEl.dataset.serviceAppsDraft === "[]") {
                return fromDataset;
            }
            const saved = readServiceSettings();
            return normalizeServiceApps(saved[serviceSettingKeys.apps]);
        }

        function setServiceAppsDraft(sheetEl, rawApps, options = {}) {
            const normalized = normalizeServiceApps(rawApps);
            if (!isServiceSheet(sheetEl)) {
                return normalized;
            }
            sheetEl.dataset.serviceAppsDraft = JSON.stringify(normalized);
            syncServiceAppsPickerSelection(sheetEl, normalized);
            syncServiceAppsTriggerLabel(sheetEl, normalized);
            if (options.syncCurrentLine) {
                setServiceCurrentLine(sheetEl, serviceSettingKeys.apps, normalized);
            }
            return normalized;
        }

        function filterServiceAppsRows(sheetEl, rawQuery) {
            if (!isServiceSheet(sheetEl)) {
                return;
            }
            const query = String(rawQuery || "").trim().toLowerCase();
            let visibleCount = 0;
            sheetEl.querySelectorAll("[data-service-app-row]").forEach((row) => {
                if (!(row instanceof HTMLElement)) {
                    return;
                }
                const title = String(row.dataset.appTitle || row.dataset.appId || "").toLowerCase();
                const visible = !query || title.includes(query);
                row.hidden = !visible;
                if (visible) {
                    visibleCount += 1;
                }
            });
            const emptyState = sheetEl.querySelector("[data-service-apps-empty]");
            if (emptyState instanceof HTMLElement) {
                emptyState.hidden = visibleCount > 0;
            }
        }

        function openServiceAppsPicker(sheetEl) {
            if (!isServiceSheet(sheetEl)) {
                return false;
            }
            const picker = sheetEl.querySelector("[data-service-apps-picker]");
            if (!(picker instanceof HTMLElement)) {
                return false;
            }
            picker.hidden = false;
            picker.setAttribute("aria-hidden", "false");
            picker.classList.add("is-open");
            const draft = getServiceAppsDraft(sheetEl);
            setServiceAppsDraft(sheetEl, draft);
            const searchInput = sheetEl.querySelector("[data-service-apps-search]");
            if (searchInput instanceof HTMLInputElement) {
                filterServiceAppsRows(sheetEl, searchInput.value);
                window.requestAnimationFrame(() => {
                    searchInput.focus({ preventScroll: true });
                });
            } else {
                filterServiceAppsRows(sheetEl, "");
            }
            return true;
        }

        function closeServiceAppsPicker(sheetEl, options = {}) {
            if (!isServiceSheet(sheetEl)) {
                return false;
            }
            const picker = sheetEl.querySelector("[data-service-apps-picker]");
            if (!(picker instanceof HTMLElement)) {
                return false;
            }
            picker.classList.remove("is-open");
            picker.setAttribute("aria-hidden", "true");
            picker.hidden = true;
            if (options.clearSearch) {
                const searchInput = sheetEl.querySelector("[data-service-apps-search]");
                if (searchInput instanceof HTMLInputElement) {
                    searchInput.value = "";
                    filterServiceAppsRows(sheetEl, "");
                }
            }
            return true;
        }

        function syncServiceAppsDraftFromCheckboxes(sheetEl) {
            if (!isServiceSheet(sheetEl)) {
                return [];
            }
            const checkedIds = Array.from(sheetEl.querySelectorAll("[data-service-app-checkbox]"))
                .filter((input) => input instanceof HTMLInputElement && input.checked)
                .map((input) => String(input.value || ""));
            return setServiceAppsDraft(sheetEl, checkedIds);
        }

        function sanitizeServiceNumericInput(target) {
            if (!(target instanceof HTMLInputElement)) {
                return false;
            }
            const settingKey = normalizeServiceSettingKey(target.dataset.serviceInput);
            if (
                settingKey !== serviceSettingKeys.localSocksPort
                && settingKey !== serviceSettingKeys.mtu
            ) {
                return false;
            }
            const digitsOnly = normalizeServiceNumeric(target.value);
            if (target.value !== digitsOnly) {
                target.value = digitsOnly;
            }
            return true;
        }

        function handleServiceInputEventTarget(target) {
            if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
                return false;
            }
            const currentSheet = target.closest(".fullEditSheet");
            if (!isServiceSheet(currentSheet)) {
                return false;
            }
            if (target instanceof HTMLInputElement && target.matches("[data-service-apps-search]")) {
                filterServiceAppsRows(currentSheet, target.value);
                return true;
            }
            return sanitizeServiceNumericInput(target);
        }

        function validateServiceSetting(settingKey, rawValue) {
            if (settingKey === serviceSettingKeys.vpnDns) {
                const parsed = parseIpv4List(rawValue);
                if (!parsed.ok) {
                    return {
                        ok: false,
                        message: "VPN DNS: введите IPv4 адреса через запятую, например 1.1.1.1, 8.8.8.8.",
                    };
                }
                return { ok: true, value: parsed.normalized };
            }
            if (settingKey === serviceSettingKeys.localSocksPort) {
                const digits = normalizeServiceNumeric(rawValue);
                const port = Number.parseInt(digits, 10);
                if (!Number.isFinite(port) || port < 1024 || port > 65535) {
                    return {
                        ok: false,
                        message: "Локальный SOCKS порт: введите число от 1024 до 65535.",
                    };
                }
                return { ok: true, value: String(port) };
            }
            if (settingKey === serviceSettingKeys.mtu) {
                const digits = normalizeServiceNumeric(rawValue);
                const mtuValue = Number.parseInt(digits, 10);
                if (!Number.isFinite(mtuValue) || mtuValue < 1200 || mtuValue > 1500) {
                    return {
                        ok: false,
                        message: "MTU: введите значение от 1200 до 1500.",
                    };
                }
                return { ok: true, value: String(mtuValue) };
            }
            if (settingKey === serviceSettingKeys.apps) {
                return { ok: true, value: normalizeServiceApps(rawValue) };
            }
            return { ok: false, message: "Неизвестный параметр служебных настроек." };
        }

        function readServiceDraftValue(sheetEl, settingKey) {
            if (!isServiceSheet(sheetEl)) {
                return null;
            }
            if (settingKey === serviceSettingKeys.apps) {
                return getServiceAppsDraft(sheetEl);
            }
            const input = getServiceFieldInput(sheetEl, settingKey);
            if (!isTextControl(input)) {
                return null;
            }
            return String(input.value || "");
        }

        function applyServiceSettingToDraftControls(sheetEl, settingKey, value) {
            if (!isServiceSheet(sheetEl)) {
                return;
            }
            if (settingKey === serviceSettingKeys.apps) {
                setServiceAppsDraft(sheetEl, value);
                return;
            }
            const input = getServiceFieldInput(sheetEl, settingKey);
            if (isTextControl(input)) {
                input.value = String(value || "");
            }
        }

        function saveServiceSettingFromSheet(sheetEl, settingKey, options = {}) {
            const normalizedKey = normalizeServiceSettingKey(settingKey);
            if (!isServiceSheet(sheetEl) || !normalizedKey) {
                return null;
            }
            const draftValue = readServiceDraftValue(sheetEl, normalizedKey);
            const validation = validateServiceSetting(normalizedKey, draftValue);
            if (!validation.ok) {
                if (options.showStatus !== false) {
                    showProfileEditStatus(validation.message || "Не удалось сохранить настройку.", "error");
                }
                return null;
            }

            const current = readServiceSettings();
            const saved = writeServiceSettings({
                ...current,
                [normalizedKey]: validation.value,
            });
            applyServiceSettingToDraftControls(sheetEl, normalizedKey, saved[normalizedKey]);
            setServiceCurrentLine(sheetEl, normalizedKey, saved[normalizedKey]);
            if (normalizedKey === serviceSettingKeys.apps) {
                closeServiceAppsPicker(sheetEl);
            }
            if (options.showStatus !== false) {
                showProfileEditStatus(
                    String(options.statusMessage || "Настройка сохранена"),
                    String(options.statusTone || "success")
                );
            }
            return {
                settingKey: normalizedKey,
                value: saved[normalizedKey],
                settings: saved,
            };
        }

        function resetServiceSettingInSheet(sheetEl, settingKey, options = {}) {
            const normalizedKey = normalizeServiceSettingKey(settingKey);
            if (!isServiceSheet(sheetEl) || !normalizedKey) {
                return null;
            }
            const defaults = cloneServiceDefaults();
            applyServiceSettingToDraftControls(sheetEl, normalizedKey, defaults[normalizedKey]);
            const result = saveServiceSettingFromSheet(sheetEl, normalizedKey, {
                showStatus: false,
            });
            if (result && options.showStatus !== false) {
                showProfileEditStatus(
                    String(options.statusMessage || "Настройка сброшена"),
                    String(options.statusTone || "success")
                );
            }
            return result;
        }

        function cancelServiceSettingInSheet(sheetEl, settingKey, options = {}) {
            const normalizedKey = normalizeServiceSettingKey(settingKey);
            if (!isServiceSheet(sheetEl) || !normalizedKey) {
                return null;
            }
            const current = readServiceSettings();
            applyServiceSettingToDraftControls(sheetEl, normalizedKey, current[normalizedKey]);
            setServiceCurrentLine(sheetEl, normalizedKey, current[normalizedKey]);
            if (normalizedKey === serviceSettingKeys.apps) {
                closeServiceAppsPicker(sheetEl, { clearSearch: true });
            }
            if (options.showStatus !== false) {
                showProfileEditStatus(
                    String(options.statusMessage || "РР·РјРµРЅРµРЅРёСЏ отменены"),
                    String(options.statusTone || "info")
                );
            }
            return {
                settingKey: normalizedKey,
                value: current[normalizedKey],
                settings: current,
            };
        }

        function serviceSettingEndpointFallback(settingKey, operation) {
            const key = normalizeServiceSettingKey(settingKey);
            const op = String(operation || "").trim().toLowerCase();
            if (!key || !op) {
                return "";
            }
            const prefixMap = {
                [serviceSettingKeys.vpnDns]: "service-vpn-dns",
                [serviceSettingKeys.localSocksPort]: "service-socks-port",
                [serviceSettingKeys.apps]: "service-apps",
                [serviceSettingKeys.mtu]: "service-mtu",
            };
            const prefix = prefixMap[key];
            return prefix ? `${prefix}-${op}` : `service-setting-${op}`;
        }

        function serializeServiceSettingValue(value) {
            if (Array.isArray(value)) {
                return value.join(",");
            }
            return String(value ?? "");
        }

        function handleServiceSheetAction(actionEl, reporter) {
            const action = normalizeViewId(actionEl?.dataset?.action);
            if (!action) {
                return false;
            }
            const currentSheet = actionEl?.closest(".fullEditSheet");
            if (!isServiceSheet(currentSheet)) {
                return false;
            }

            const emit = (actionName, payload = {}) => {
                if (typeof reporter === "function" && actionName) {
                    reporter(actionName, payload);
                }
            };

            if (action === "service-apps-open-picker") {
                const opened = openServiceAppsPicker(currentSheet);
                if (opened) {
                    emit(
                        resolveSettingsActionName(actionEl, currentSheet, "service-apps-open-picker"),
                        {
                            viewId: currentSheet.dataset.sheet || "",
                            settingKey: serviceSettingKeys.apps,
                            selectedCount: getServiceAppsDraft(currentSheet).length,
                        }
                    );
                }
                return true;
            }

            if (action === "service-apps-close-picker") {
                const closed = closeServiceAppsPicker(currentSheet);
                if (closed) {
                    emit(
                        resolveSettingsActionName(actionEl, currentSheet, "service-apps-close-picker"),
                        {
                            viewId: currentSheet.dataset.sheet || "",
                            settingKey: serviceSettingKeys.apps,
                            selectedCount: getServiceAppsDraft(currentSheet).length,
                        }
                    );
                }
                return true;
            }

            if (
                action !== "service-setting-save"
                && action !== "service-setting-reset"
                && action !== "service-setting-cancel"
            ) {
                return false;
            }

            const settingKey = normalizeServiceSettingKey(actionEl?.dataset?.serviceSetting);
            if (!settingKey) {
                return true;
            }

            let result = null;
            let operation = "";
            if (action === "service-setting-save") {
                operation = "save";
                result = saveServiceSettingFromSheet(currentSheet, settingKey);
            } else if (action === "service-setting-reset") {
                operation = "reset";
                result = resetServiceSettingInSheet(currentSheet, settingKey);
            } else {
                operation = "cancel";
                result = cancelServiceSettingInSheet(currentSheet, settingKey);
            }

            if (result) {
                emit(
                    resolveSettingsActionName(
                        actionEl,
                        currentSheet,
                        serviceSettingEndpointFallback(settingKey, operation)
                    ),
                    {
                        viewId: currentSheet.dataset.sheet || "",
                        settingKey,
                        value: serializeServiceSettingValue(result.value),
                        valueCount: Array.isArray(result.value) ? result.value.length : undefined,
                    }
                );
            }
            return true;
        }

        function saveSheetChangesOnBack(sheetEl, options = {}) {
            if (!(sheetEl instanceof HTMLElement)) {
                return { saved: false, blocked: false, viewId: "" };
            }
            const viewId = normalizeViewId(sheetEl.dataset.sheet) || "";
            const showStatus = options.showStatus !== false;
            const reporter = typeof options.reporter === "function" ? options.reporter : null;
            const emit = (actionName, payload = {}) => {
                if (reporter && actionName) {
                    reporter(actionName, payload);
                }
            };

            if (isServiceSheet(sheetEl)) {
                const nextSettings = readServiceSettings();
                for (const settingKey of serviceSettingSaveOrder) {
                    const draftValue = readServiceDraftValue(sheetEl, settingKey);
                    const validation = validateServiceSetting(settingKey, draftValue);
                    if (!validation.ok) {
                        if (showStatus) {
                            showProfileEditStatus(validation.message || "Не удалось сохранить настройку.", "error");
                        }
                        return { saved: false, blocked: true, viewId };
                    }
                    nextSettings[settingKey] = validation.value;
                }
                const savedSettings = writeServiceSettings(nextSettings);
                serviceSettingSaveOrder.forEach((settingKey) => {
                    const savedValue = savedSettings[settingKey];
                    applyServiceSettingToDraftControls(sheetEl, settingKey, savedValue);
                    setServiceCurrentLine(sheetEl, settingKey, savedValue);
                    emit(serviceSettingEndpointFallback(settingKey, "save"), {
                        viewId,
                        settingKey,
                        value: serializeServiceSettingValue(savedValue),
                        valueCount: Array.isArray(savedValue) ? savedValue.length : undefined,
                    });
                });
                closeServiceAppsPicker(sheetEl);
                if (showStatus) {
                    showProfileEditStatus("Настройки сохранены", "success");
                }
                return { saved: true, blocked: false, viewId };
            }

            const input = sheetEl.querySelector("[data-sheet-text-input]");
            if (!isTextControl(input)) {
                return { saved: false, blocked: false, viewId };
            }

            if (isRoutingViewId(viewId)) {
                const saved = saveRoutingSettingsFromSheet(sheetEl, {
                    showStatus,
                    statusMessage: options.statusMessage || "Настройки маршрутизации сохранены",
                    statusTone: options.statusTone || "success",
                });
                if (!saved) {
                    return { saved: false, blocked: false, viewId };
                }
                emit("routing-domains-save", {
                    viewId,
                    text: saved.domains || "",
                    textLength: String(saved.domains || "").length,
                    domains: saved.domainList || [],
                    domainsCount: routingDomainsCount(saved),
                    domainsJson: saved.domainsJson || JSON.stringify(saved.domainList || []),
                });
                return { saved: true, blocked: false, viewId };
            }

            const text = String(input.value || "");
            writeSavedText(viewId || "settings", text);
            if (showStatus) {
                showProfileEditStatus("Текст сохранен", "success");
            }
            emit("save-sheet-text", {
                viewId,
                text,
                textLength: text.length,
            });
            return { saved: true, blocked: false, viewId };
        }

        function hydrateServiceSheet(sheetEl) {
            if (!isServiceSheet(sheetEl)) {
                return;
            }
            const saved = readServiceSettings();
            applyServiceSettingToDraftControls(sheetEl, serviceSettingKeys.vpnDns, saved[serviceSettingKeys.vpnDns]);
            applyServiceSettingToDraftControls(sheetEl, serviceSettingKeys.localSocksPort, saved[serviceSettingKeys.localSocksPort]);
            applyServiceSettingToDraftControls(sheetEl, serviceSettingKeys.mtu, saved[serviceSettingKeys.mtu]);
            setServiceAppsDraft(sheetEl, saved[serviceSettingKeys.apps]);
            setServiceCurrentLine(sheetEl, serviceSettingKeys.vpnDns, saved[serviceSettingKeys.vpnDns]);
            setServiceCurrentLine(sheetEl, serviceSettingKeys.localSocksPort, saved[serviceSettingKeys.localSocksPort]);
            setServiceCurrentLine(sheetEl, serviceSettingKeys.mtu, saved[serviceSettingKeys.mtu]);
            setServiceCurrentLine(sheetEl, serviceSettingKeys.apps, saved[serviceSettingKeys.apps]);
            closeServiceAppsPicker(sheetEl, { clearSearch: true });
            filterServiceAppsRows(sheetEl, "");
        }

        function nextViewFor(viewId) {
            const current = normalizeViewId(viewId);
            const index = linearViews.indexOf(current);
            if (index === -1 || index === linearViews.length - 1) {
                return linearViews[0];
            }
            return linearViews[index + 1];
        }

        function buildGenericSheet(viewId, payload = {}) {
            const normalized = normalizeViewId(viewId) || "settings";
            const nextView = nextViewFor(normalized);
            const sourceTitle = String(payload?.sourceTitle || "").trim();
            const title = sourceTitle || (viewTitles[normalized] || viewTitles.settings);
            const nextViewTitle = viewTitles[nextView] || "Следующий экран";
            const sourceHint = sourceTitle
                ? `Открыто из: ${escapeHtml(sourceTitle)}`
                : "Демонстрационная заглушка для проверки stacked sheets.";
            const textValue = escapeHtml(readSavedText(normalized));
            const radioName = `sheet-radio-${escapeHtml(normalized)}`;

            return {
                title,
                bodyHTML: `
                    <div class="sheet-grid" data-settings-layout="constructor" data-settings-view="${escapeHtml(normalized)}">
                      <div class="sheet-block" data-settings-block="navigation">
                        <div class="sheet-subtitle">Навигация</div>
                        <p class="fullEditHint">${sourceHint}</p>
                        <button class="EditActionItem" data-action="push-sheet" data-push-view="${escapeHtml(nextView)}" data-push-title="${escapeHtml(nextViewTitle)}" data-settings-control="navigation-next" type="button">
                          <div class="actionIcon"><i class="ti ti-chevron-right"></i></div>
                          <div class="actionContent"><span class="actionTitle">${escapeHtml(nextViewTitle)}</span></div>
                          <i class="ti ti-chevron-right actionChevron"></i>
                        </button>
                      </div>
                      <div class="sheet-block" data-settings-block="toggle">
                        <div class="sheet-subtitle">Toggle (поворот вправо/влево)</div>
                        <div class="fullToggleList" data-settings-group="toggle">
                          <div class="fullToggleRow">
                            <span>Режим тестирования</span>
                            <button class="sheetSwitch" data-action="rotate-toggle" data-settings-control="toggle-switch" type="button" role="switch" aria-checked="false" aria-label="Режим тестирования"></button>
                          </div>
                        </div>
                      </div>
                      <div class="sheet-block" data-settings-block="text">
                        <div class="sheet-subtitle">Текст + сохранение</div>
                        <div class="formBody">
                          <div class="formGroup">
                            <label class="formLabel">Пользовательский параметр</label>
                            <div class="inputRow"><input type="text" class="formInput" data-sheet-text-input data-settings-control="text-input" value="${textValue}" placeholder="Введите текст" /></div>
                          </div>
                        </div>
                      </div>
                      <div class="sheet-block" data-settings-block="radio">
                        <div class="sheet-subtitle">Выбор одного варианта (radio)</div>
                        <div class="planGrid" data-settings-group="radio">
                          <label class="planOption" data-settings-item="radio-option" data-settings-value="a"><span class="planMeta"><span class="planTitle">Режим A</span><span class="planNote">Быстрый профиль</span></span><input type="radio" data-settings-control="radio-switch" name="${radioName}" value="a" checked /></label>
                          <label class="planOption" data-settings-item="radio-option" data-settings-value="b"><span class="planMeta"><span class="planTitle">Режим B</span><span class="planNote">Сбалансированный</span></span><input type="radio" data-settings-control="radio-switch" name="${radioName}" value="b" /></label>
                          <label class="planOption" data-settings-item="radio-option" data-settings-value="c"><span class="planMeta"><span class="planTitle">Режим C</span><span class="planNote">Максимальная совместимость</span></span><input type="radio" data-settings-control="radio-switch" name="${radioName}" value="c" /></label>
                        </div>
                      </div>
                      <div class="sheet-block" data-settings-block="checkbox">
                        <div class="sheet-subtitle">Множественный выбор (checkbox)</div>
                        <div class="fullToggleList" data-settings-group="checkbox">
                          <label class="fullToggleRow" data-settings-item="checkbox-option" data-settings-value="dns"><span>DNS через VPN</span><input type="checkbox" data-settings-control="checkbox-switch" checked /></label>
                          <label class="fullToggleRow" data-settings-item="checkbox-option" data-settings-value="compress"><span>Сжимать трафик</span><input type="checkbox" data-settings-control="checkbox-switch" /></label>
                          <label class="fullToggleRow" data-settings-item="checkbox-option" data-settings-value="diagnostics"><span>Диагностика соединения</span><input type="checkbox" data-settings-control="checkbox-switch" checked /></label>
                        </div>
                      </div>
                    </div>
                `,
            };
        }

        function buildRoutingSheet(payload = {}) {
            const sourceTitle = String(payload?.sourceTitle || "").trim();
            const title = sourceTitle || viewTitles.servers;
            const routing = readRoutingSettings();
            const radioName = `sheet-radio-routing-${Math.random().toString(36).slice(2, 9)}`;
            const routingListMarkup = buildRoutingDomainListMarkup(routing.domainList);

            return {
                title,
                bodyHTML: `
                    <div class="sheet-grid" data-settings-layout="routing" data-settings-view="servers">
                      <div class="sheet-block" data-settings-block="routing">
                        <div class="sheet-subtitle">Настройки маршрутизации</div>
                        <div class="planGrid" data-settings-group="routing-mode">
                          <label class="planOption" data-settings-item="routing-mode-option" data-settings-value="${routingModes.all_vpn}">
                            <span class="planMeta">
                              <span class="planTitle">Весь трафик через VPN</span>
                            </span>
                            <input type="radio" data-settings-control="radio-switch" data-settings-action="routing-mode-all-vpn" name="${escapeHtml(radioName)}" value="${routingModes.all_vpn}" ${routing.mode === routingModes.all_vpn ? "checked" : ""} />
                          </label>
                          <label class="planOption" data-settings-item="routing-mode-option" data-settings-value="${routingModes.only_selected}">
                            <span class="planMeta">
                              <span class="planTitle">Только выбранное через VPN</span>
                            </span>
                            <input type="radio" data-settings-control="radio-switch" data-settings-action="routing-mode-only-selected" name="${escapeHtml(radioName)}" value="${routingModes.only_selected}" ${routing.mode === routingModes.only_selected ? "checked" : ""} />
                          </label>
                          <label class="planOption" data-settings-item="routing-mode-option" data-settings-value="${routingModes.all_except_selected}">
                            <span class="planMeta">
                              <span class="planTitle">Всё через VPN, кроме выбранного</span>
                            </span>
                            <input type="radio" data-settings-control="radio-switch" data-settings-action="routing-mode-all-except-selected" name="${escapeHtml(radioName)}" value="${routingModes.all_except_selected}" ${routing.mode === routingModes.all_except_selected ? "checked" : ""} />
                          </label>
                        </div>
                      </div>
                      <div class="sheet-block" data-settings-block="routing-domains">
                        <div class="sheet-subtitle">Домены и зоны</div>
                        <p class="fullEditHint">Поддерживаются домены и зоны. Примеры ввода: <code>.ru .com</code>, <code>.ru</code>, <code>.ru rutube.com</code>.</p>
                        <div class="inputRow routingDomainInputRow">
                          <input
                            type="text"
                            class="formInput"
                            data-sheet-text-input
                            data-settings-control="text-input"
                            data-routing-domain-input
                            spellcheck="false"
                            placeholder=".ru .com rutube.com"
                          />
                          <button class="btn btn-white routingDomainAddBtn" data-action="add-routing-domains" type="button">Добавить</button>
                        </div>
                        <div class="sheet-subtitle routingDomainSubtitle">Внесенные зоны:</div>
                        <div class="planGrid routingDomainList" data-routing-domain-list>${routingListMarkup}</div>
                        <div class="formActions routingActions">
                          <button class="btn btn-white" data-action="apply-domain-preset" data-settings-control="routing-preset" data-settings-action="routing-domains-apply-preset" type="button">Применить пресет зон</button>
                        </div>
                      </div>
                    </div>
                `,
            };
        }

        function buildServiceSheet(payload = {}) {
            const sourceTitle = String(payload?.sourceTitle || "").trim();
            const title = sourceTitle || viewTitles.service;
            const serviceSettings = readServiceSettings();
            const selectedApps = normalizeServiceApps(serviceSettings[serviceSettingKeys.apps]);
            const appRowsHtml = serviceInstalledApps.map((app) => `
                              <label class="serviceAppRow" data-service-app-row data-app-id="${escapeHtml(app.id)}" data-app-title="${escapeHtml(app.title.toLowerCase())}">
                                <span class="serviceAppRowTitle">${escapeHtml(app.title)}</span>
                                <input type="checkbox" data-service-app-checkbox value="${escapeHtml(app.id)}" ${selectedApps.includes(app.id) ? "checked" : ""} />
                              </label>
                            `).join("");
            return {
                title,
                bodyHTML: `
                    <div class="sheet-grid" data-settings-layout="service-settings" data-settings-view="service">
                      <div class="sheet-block" data-settings-block="service-vpn-dns">
                        <div class="sheet-subtitle">VPN DNS</div>
                        <p class="fullEditHint">Текущее значение: <strong data-service-current="${serviceSettingKeys.vpnDns}">${escapeHtml(formatServiceCurrentValue(serviceSettingKeys.vpnDns, serviceSettings[serviceSettingKeys.vpnDns]))}</strong></p>
                        <div class="inputRow inputRow--with-reset">
                          <input
                            type="text"
                            class="formInput"
                            data-service-input="${serviceSettingKeys.vpnDns}"
                            placeholder="например: 1.1.1.1 / 1.1.1.1, 8.8.8.8"
                            value="${escapeHtml(serviceSettings[serviceSettingKeys.vpnDns])}"
                          />
                          <button
                            class="inlineResetBtn"
                            data-action="service-setting-reset"
                            data-service-setting="${serviceSettingKeys.vpnDns}"
                            data-settings-action="service-vpn-dns-reset"
                            type="button"
                            aria-label="Сбросить VPN DNS"
                          >
                            <i class="ti ti-x"></i>
                          </button>
                        </div>
                      </div>

                      <div class="sheet-block" data-settings-block="service-socks-port">
                        <div class="sheet-subtitle">Локальный SOCKS порт</div>
                        <p class="fullEditHint">Текущее значение: <strong data-service-current="${serviceSettingKeys.localSocksPort}">${escapeHtml(formatServiceCurrentValue(serviceSettingKeys.localSocksPort, serviceSettings[serviceSettingKeys.localSocksPort]))}</strong></p>
                        <div class="inputRow inputRow--with-reset">
                          <input
                            type="text"
                            class="formInput"
                            inputmode="numeric"
                            pattern="[0-9]*"
                            data-service-input="${serviceSettingKeys.localSocksPort}"
                            placeholder="например: 10808"
                            value="${escapeHtml(serviceSettings[serviceSettingKeys.localSocksPort])}"
                          />
                          <button
                            class="inlineResetBtn"
                            data-action="service-setting-reset"
                            data-service-setting="${serviceSettingKeys.localSocksPort}"
                            data-settings-action="service-socks-port-reset"
                            type="button"
                            aria-label="Сбросить локальный SOCKS порт"
                          >
                            <i class="ti ti-x"></i>
                          </button>
                        </div>
                        <p class="fullEditHint">Допустимый диапазон: 1024–65535.</p>
                      </div>

                      <div class="sheet-block" data-settings-block="service-apps">
                        <div class="sheet-subtitle">Приложения</div>
                        <p class="fullEditHint">Текущее значение: <strong data-service-current="${serviceSettingKeys.apps}">${escapeHtml(formatServiceCurrentValue(serviceSettingKeys.apps, selectedApps))}</strong></p>
                        <div class="serviceAppsTriggerRow">
                          <button class="btn btn-white serviceAppsTrigger" data-action="service-apps-open-picker" data-service-setting="${serviceSettingKeys.apps}" data-settings-action="service-apps-open-picker" type="button">
                            <span data-service-apps-trigger-label>${escapeHtml(formatServiceAppsTriggerLabel(selectedApps))}</span>
                          </button>
                          <button
                            class="inlineResetBtn inlineResetBtn--standalone"
                            data-action="service-setting-reset"
                            data-service-setting="${serviceSettingKeys.apps}"
                            data-settings-action="service-apps-reset"
                            type="button"
                            aria-label="Сбросить выбор приложений"
                          >
                            <i class="ti ti-x"></i>
                          </button>
                        </div>
                        <div class="serviceAppsPicker" data-service-apps-picker aria-hidden="true" hidden>
                          <div class="serviceAppsPickerBackdrop" data-action="service-apps-close-picker" data-settings-action="service-apps-close-picker"></div>
                          <div class="serviceAppsPickerPanel">
                            <div class="serviceAppsPickerHead">
                              <h4>Выбор приложений</h4>
                            </div>
                            <div class="formGroup">
                              <label class="formLabel">Поиск</label>
                              <div class="inputRow">
                                <input type="text" class="formInput" data-service-apps-search placeholder="Введите название приложения" />
                              </div>
                            </div>
                            <div class="serviceAppsList">
${appRowsHtml}
                              <p class="fullEditHint serviceAppsEmpty" data-service-apps-empty hidden>Ничего не найдено.</p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div class="sheet-block" data-settings-block="service-mtu">
                        <div class="sheet-subtitle">MTU</div>
                        <p class="fullEditHint">Текущее значение: <strong data-service-current="${serviceSettingKeys.mtu}">${escapeHtml(formatServiceCurrentValue(serviceSettingKeys.mtu, serviceSettings[serviceSettingKeys.mtu]))}</strong></p>
                        <div class="inputRow inputRow--with-reset">
                          <input
                            type="text"
                            class="formInput"
                            inputmode="numeric"
                            pattern="[0-9]*"
                            data-service-input="${serviceSettingKeys.mtu}"
                            placeholder="например: 1500"
                            value="${escapeHtml(serviceSettings[serviceSettingKeys.mtu])}"
                          />
                          <button
                            class="inlineResetBtn"
                            data-action="service-setting-reset"
                            data-service-setting="${serviceSettingKeys.mtu}"
                            data-settings-action="service-mtu-reset"
                            type="button"
                            aria-label="Сбросить MTU"
                          >
                            <i class="ti ti-x"></i>
                          </button>
                        </div>
                        <p class="fullEditHint">Рекомендуемый диапазон: 1200–1500.</p>
                      </div>
                    </div>
                `,
            };
        }

        function buildNewsSheet(payload = {}) {
            const sourceTitle = String(payload?.sourceTitle || "").trim();
            const title = sourceTitle || viewTitles.news;
            const hasFeedUrl = Boolean(String(notificationsFeedUrl || "").trim());
            const feedUrlHtml = hasFeedUrl
                ? `<a class="newsFeedRssLink" href="${escapeHtml(notificationsFeedUrl)}" target="_blank" rel="noopener">RSS</a>`
                : "";

            return {
                title,
                bodyHTML: `
                    <div class="sheet-grid" data-settings-layout="news" data-settings-view="news">
                      <div class="sheet-block" data-settings-block="news-feed">
                        <div class="newsFeedHead">
                          <div class="sheet-subtitle">Новости и уведомления</div>
                          <div class="newsFeedActions">
                            <button class="newsFeedRefreshBtn" data-action="refresh-news" type="button">
                              <i class="ti ti-refresh"></i>
                              <span>Обновить</span>
                            </button>
                            ${feedUrlHtml}
                          </div>
                        </div>
                        <div class="newsFeedList" data-news-list>
                          <p class="fullEditHint">Загрузка новостей...</p>
                        </div>
                      </div>
                    </div>
                `,
            };
        }

        function buildInterfaceSettingsSheet(payload = {}) {
            const sourceTitle = String(payload?.sourceTitle || "").trim();
            const title = sourceTitle || viewTitles.interface;

            return {
                title,
                bodyHTML: `
                    <div class="sheet-grid" data-settings-layout="interface" data-settings-view="interface">
                      <div class="sheet-block" data-settings-block="animations">
                        <div class="sheet-subtitle">Внешний вид</div>
                        <div class="planGrid" data-settings-group="toggle">
                          <label class="planOption">
                            <span class="planMeta">
                              <span class="planTitle">Анимации</span>
                              <span class="planNote">Плавные переходы и эффекты в интерфейсе</span>
                            </span>
                            <input type="checkbox" checked />
                          </label>
                        </div>
                      </div>
                    </div>
                `,
            };
        }

        function renderSheet(viewId, payload = {}) {
            const normalized = normalizeViewId(viewId);
            if (normalized === "news") {
                return buildNewsSheet(payload);
            }
            if (normalized === "interface") {
                return buildInterfaceSettingsSheet(payload);
            }
            if (normalized === "servers" || normalized === "routing") {
                return buildRoutingSheet(payload);
            }
            if (normalized === "service" || normalized === "about") {
                return buildServiceSheet(payload);
            }
            return buildGenericSheet(normalized, payload);
        }

        async function fetchServiceLogs() {
            const targetUrl = serviceLogsEndpoint || "/api/app/profile/logs";
            const payload = {
                action: "service-logs",
                ...baseActionPayload(),
            };
            try {
                const response = await fetch(targetUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }
                const contentType = String(response.headers.get("content-type") || "");
                if (contentType.includes("application/json")) {
                    const json = await response.json();
                    if (Array.isArray(json?.logs)) {
                        return json.logs.map((line) => String(line)).join("\n");
                    }
                    if (typeof json?.logs === "string") {
                        return json.logs;
                    }
                    if (Array.isArray(json)) {
                        return json.map((line) => String(line)).join("\n");
                    }
                    return JSON.stringify(json, null, 2);
                }
                return await response.text();
            } catch (error) {
                return [
                    `[${new Date().toISOString()}] [ERROR] Не удалось загрузить логи.`,
                    String(error?.message || error || ""),
                ].join("\n");
            }
        }

        async function fillServiceLogs(sheetEl) {
            const output = sheetEl?.querySelector("[data-log-output]");
            if (!(output instanceof HTMLElement)) {
                return;
            }
            output.textContent = "Загрузка логов...";
            const logs = await fetchServiceLogs();
            output.textContent = String(logs || "Логи отсутствуют");
            output.scrollTop = output.scrollHeight;
        }

        function createSheetElement(viewId, payload) {
            const normalized = normalizeViewId(viewId);
            const sheet = renderSheet(normalized, payload);
            const el = document.createElement("section");
            el.className = "fullEditSheet";
            el.dataset.sheet = normalized || "settings";
            el.dataset.settingsBuilder = "constructor";
            el.dataset.settingsView = normalized || "settings";
            el.innerHTML = `
                <header class="sheet-header">
                  <button class="btn btn-icon sheet-close sheet-back" data-action="back" type="button" aria-label="Назад">
                    <i class="ti ti-chevron-left"></i>
                  </button>
                  <h3>${escapeHtml(sheet.title)}</h3>
                </header>
                <div class="sheet-body">
                  ${sheet.bodyHTML}
                </div>
            `;
            if (normalized === "service") {
                hydrateServiceSheet(el);
            }
            return el;
        }

        function openOverlay() {
            if (!overlay || !stackRoot || !isMobileMode()) {
                return false;
            }
            if (!isOpen()) {
                lastFocusedElement = document.activeElement instanceof HTMLElement
                    ? document.activeElement
                    : null;
                overlay.classList.add("is-open");
                overlay.setAttribute("aria-hidden", "false");
                lockScroll();
            }
            return true;
        }

        function closeAll(options = {}) {
            if (!overlay || !stackRoot) {
                return;
            }
            const shouldRestoreFocus = options.restoreFocus !== false;
            clearAnimationTimer();
            sheetStack.splice(0, sheetStack.length);
            stackRoot.innerHTML = "";
            overlay.classList.remove("is-open");
            overlay.setAttribute("aria-hidden", "true");
            unlockScroll();

            if (shouldRestoreFocus && lastFocusedElement && typeof lastFocusedElement.focus === "function") {
                lastFocusedElement.focus({ preventScroll: true });
            }
            lastFocusedElement = null;
        }

        function push(viewId, payload, options = {}) {
            const normalized = normalizeViewId(viewId);
            const shouldAnimate = options.animate !== false && !prefersReducedMotion;
            if (!normalized || (isAnimating && shouldAnimate)) {
                return false;
            }
            if (!openOverlay()) {
                return false;
            }

            const previous = getTopSheet();
            if (previous?.el) {
                previous.el.classList.add("is-under");
                previous.el.setAttribute("aria-hidden", "true");
            }

            const normalizedPayload = normalizeSheetPayload(payload);
            const el = createSheetElement(normalized, normalizedPayload || {});
            el.setAttribute("aria-hidden", "false");
            stackRoot.appendChild(el);
            const title = getSheetHeaderText(el, normalizedPayload?.sourceTitle || viewTitles[normalized]);
            const hash = isOverlayHash(options.hash)
                ? String(options.hash || "").trim()
                : buildOverlayHash(title);
            sheetStack.push({
                viewId: normalized,
                payload: normalizedPayload,
                el,
                title,
                hash,
            });
            overlayHashRegistry.set(hash, {
                viewId: normalized,
                payload: normalizedPayload,
                title,
                hash,
            });

            if (shouldAnimate) {
                markAnimating(360);
                window.requestAnimationFrame(() => {
                    el.classList.add("is-active");
                    if (options.focus !== false) {
                        focusActiveSheetHeader();
                    }
                });
            } else {
                clearAnimationTimer();
                el.classList.add("is-active");
                if (options.focus !== false) {
                    focusActiveSheetHeader();
                }
            }
            if (normalized === "service") {
                void fillServiceLogs(el);
            } else if (normalized === "news") {
                void fillNewsFeed(el);
            }
            if (options.syncHistory !== false) {
                pushHistorySnapshot();
            }
            return true;
        }

        function pop() {
            if (!stackRoot || isAnimating) {
                return false;
            }
            if (sheetStack.length <= 1) {
                closeAll();
                return true;
            }

            const leaving = sheetStack.pop();
            const previous = getTopSheet();
            if (!leaving?.el) {
                return false;
            }

            if (previous?.el) {
                previous.el.classList.remove("is-under");
                previous.el.setAttribute("aria-hidden", "false");
            }

            const removeLeaving = () => {
                leaving.el.removeEventListener("transitionend", onTransitionEnd);
                if (leaving.el.parentNode === stackRoot) {
                    leaving.el.remove();
                }
                focusActiveSheetHeader();
            };

            const onTransitionEnd = (event) => {
                if (event.target !== leaving.el || event.propertyName !== "transform") {
                    return;
                }
                removeLeaving();
            };

            markAnimating(prefersReducedMotion ? 0 : 360);
            leaving.el.addEventListener("transitionend", onTransitionEnd);
            leaving.el.classList.add("is-leaving");
            leaving.el.classList.remove("is-active");
            window.setTimeout(removeLeaving, 420);
            return true;
        }

        function applySnapshot(snapshot) {
            const normalizedSnapshot = normalizeHistorySnapshot(snapshot);
            if (!normalizedSnapshot || !normalizedSnapshot.length) {
                if (isOpen()) {
                    closeAll({ restoreFocus: false });
                }
                return;
            }

            if (!isMobileMode()) {
                if (isOpen()) {
                    closeAll({ restoreFocus: false });
                }
                return;
            }

            if (stackSignature(normalizedSnapshot) === stackSignature(buildHistorySnapshot())) {
                return;
            }

            closeAll({ restoreFocus: false });
            if (!openOverlay()) {
                return;
            }

            normalizedSnapshot.forEach((entry, index) => {
                push(entry.viewId, entry.payload, {
                    syncHistory: false,
                    hash: entry.hash,
                    animate: false,
                    focus: index === normalizedSnapshot.length - 1,
                });
            });
        }

        function navigateHistoryBack() {
            if (!isOverlayHash(window.location.hash)) {
                return false;
            }
            window.history.back();
            return true;
        }

        function navigateHistoryCloseAll() {
            const depth = sheetStack.length;
            if (!isOverlayHash(window.location.hash) || depth < 1) {
                return false;
            }
            window.history.go(-Math.max(1, depth));
            return true;
        }

        function syncWithLocation() {
            if (!overlay || !stackRoot) {
                return;
            }

            if (!isMobileMode()) {
                if (isOpen()) {
                    closeAll({ restoreFocus: false });
                }
                return;
            }

            const currentHash = String(window.location.hash || "").trim();
            if (!isOverlayHash(currentHash)) {
                if (isOpen()) {
                    closeAll();
                }
                return;
            }

            const snapshotFromState = readHistorySnapshot();
            if (snapshotFromState?.length) {
                const topHash = snapshotFromState[snapshotFromState.length - 1]?.hash || "";
                if (!topHash || topHash === currentHash) {
                    applySnapshot(snapshotFromState);
                    return;
                }
            }

            const knownTarget = overlayHashRegistry.get(currentHash);
            if (knownTarget?.viewId) {
                applySnapshot([knownTarget]);
                return;
            }

            const fallbackTitleToken = currentHash.replace(/^#overlay-/i, "").replace(/-+/g, " ").trim();
            const fallbackTitle = fallbackTitleToken
                ? `${fallbackTitleToken.charAt(0).toUpperCase()}${fallbackTitleToken.slice(1)}`
                : viewTitles.settings;
            applySnapshot([{
                viewId: "settings",
                payload: { sourceTitle: fallbackTitle },
                title: fallbackTitle,
                hash: currentHash,
            }]);
        }

        function scheduleLocationSync() {
            if (navSyncFrame) {
                return;
            }
            navSyncFrame = window.requestAnimationFrame(() => {
                navSyncFrame = 0;
                syncWithLocation();
            });
        }

        function handleOverlayAction(actionEl) {
            if (!overlay || !actionEl || !overlay.contains(actionEl)) {
                return false;
            }

            const action = normalizeViewId(actionEl.dataset.action);
            if (handleServiceSheetAction(actionEl, reportOverlayAction)) {
                return true;
            }
            if (action === "close-overlay" || action === "close-all") {
                reportOverlayAction(action, {
                    viewId: getTopSheet()?.viewId || "",
                    stackDepth: sheetStack.length,
                });
                if (!navigateHistoryCloseAll()) {
                    closeAll();
                }
                return true;
            }
            if (action === "back") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                const saveState = saveSheetChangesOnBack(currentSheet, {
                    showStatus: true,
                    reporter: reportOverlayAction,
                });
                if (saveState.blocked) {
                    return true;
                }
                reportOverlayAction("back", {
                    viewId: getTopSheet()?.viewId || "",
                    stackDepth: sheetStack.length,
                });
                if (!navigateHistoryBack()) {
                    if (sheetStack.length > 1) {
                        pop();
                    } else {
                        closeAll();
                    }
                }
                return true;
            }
            if (action === "push-sheet") {
                const nextView = normalizeViewId(actionEl.dataset.pushView);
                if (nextView) {
                    const currentSheet = actionEl.closest(".fullEditSheet");
                    const pushTitle = String(
                        actionEl.dataset.pushTitle
                        || actionEl.querySelector(".actionTitle")?.textContent
                        || actionEl.textContent
                        || ""
                    ).trim();
                    reportOverlayAction("push-sheet", {
                        fromView: currentSheet?.dataset.sheet || "",
                        toView: nextView,
                        title: pushTitle,
                    });
                    push(nextView, { sourceTitle: pushTitle });
                }
                return true;
            }
            if (action === "rotate-toggle") {
                const isOn = actionEl.classList.toggle("is-on");
                actionEl.setAttribute("aria-checked", isOn ? "true" : "false");
                reportOverlayAction("switch-toggle", {
                    viewId: actionEl.closest(".fullEditSheet")?.dataset.sheet || "",
                    value: isOn,
                });
                return true;
            }
            if (action === "add-routing-domains") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                addRoutingDomainsFromInput(currentSheet, { clearInput: true });
                return true;
            }
            if (action === "remove-routing-domain") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                removeRoutingDomainFromSheet(currentSheet, actionEl.dataset.routingDomainValue);
                return true;
            }
            if (action === "save-sheet-text") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                const input = currentSheet?.querySelector("[data-sheet-text-input]");
                if (isTextControl(input)) {
                    const currentView = normalizeViewId(currentSheet?.dataset.sheet);
                    if (isRoutingViewId(currentView)) {
                        const saved = saveRoutingSettingsFromSheet(currentSheet, { showStatus: true });
                        if (saved) {
                            reportOverlayAction(resolveSettingsActionName(actionEl, currentSheet, "save-sheet-text"), {
                                viewId: currentView || "",
                                text: saved.domains || "",
                                textLength: String(saved.domains || "").length,
                                domains: saved.domainList || [],
                                domainsCount: routingDomainsCount(saved),
                                domainsJson: saved.domainsJson || JSON.stringify(saved.domainList || []),
                            });
                        }
                    } else {
                        writeSavedText(currentView || "settings", input.value || "");
                        showProfileEditStatus("Текст сохранен", "success");
                        reportOverlayAction(resolveSettingsActionName(actionEl, currentSheet, "save-sheet-text"), {
                            viewId: currentView || "",
                            text: input.value || "",
                            textLength: String(input.value || "").length,
                        });
                    }
                }
                return true;
            }
            if (action === "apply-domain-preset") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                const result = applyRoutingPresetToSheet(currentSheet, {
                    showStatus: true,
                });
                if (result) {
                    reportOverlayAction(resolveSettingsActionName(actionEl, currentSheet, "apply-domain-preset"), {
                        viewId: normalizeViewId(currentSheet?.dataset.sheet) || "",
                        domainsCount: routingDomainsCount(result),
                        domainsJson: result.domainsJson || JSON.stringify(result.domainList || []),
                    });
                }
                return true;
            }
            if (action === "reload-service-logs") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                if (currentSheet) {
                    reportOverlayAction("reload-service-logs", {
                        viewId: currentSheet.dataset.sheet || "",
                    });
                    void fillServiceLogs(currentSheet);
                }
                return true;
            }
            if (action === "refresh-news") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                if (currentSheet) {
                    void fillNewsFeed(currentSheet);
                }
                return true;
            }
            return false;
        }

        function openFromEditAction(sourceEl) {
            if (!sourceEl?.classList?.contains("EditActionItem") || !isMobileMode()) {
                return false;
            }
            const viewId = resolveViewId(sourceEl);
            if (!viewId) {
                return false;
            }
            const sourceTitle = sourceEl.querySelector(".actionTitle")?.textContent || "";
            reportOverlayAction("open-settings-sheet", {
                viewId,
                sourceAction: sourceEl.dataset.action || "",
                sourceTitle,
            });
            setActiveActionButton(sourceEl);
            return push(viewId, {
                sourceAction: sourceEl.dataset.action || "",
                sourceTitle,
            });
        }

        function handleEscape() {
            if (!isOpen()) {
                return false;
            }
            if (sheetStack.length > 1) {
                reportOverlayAction("back", {
                    viewId: getTopSheet()?.viewId || "",
                    stackDepth: sheetStack.length,
                    source: "escape",
                });
                if (!navigateHistoryBack()) {
                    pop();
                }
            } else {
                reportOverlayAction("close-all", {
                    viewId: getTopSheet()?.viewId || "",
                    stackDepth: sheetStack.length,
                    source: "escape",
                });
                if (!navigateHistoryCloseAll()) {
                    closeAll();
                }
            }
            return true;
        }

        function setup() {
            if (!overlay || !stackRoot) {
                return;
            }

            overlay.addEventListener("click", (event) => {
                const actionEl = event.target.closest("[data-action]");
                if (!actionEl || !overlay.contains(actionEl)) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                handleOverlayAction(actionEl);
            });

            overlay.addEventListener("change", (event) => {
                const target = event.target;
                if (!(target instanceof HTMLInputElement) || !overlay.contains(target)) {
                    return;
                }
                const currentSheet = target.closest(".fullEditSheet");
                if (target.matches("[data-service-app-checkbox]")) {
                    syncServiceAppsDraftFromCheckboxes(currentSheet);
                    return;
                }
                if (target.matches("[data-settings-control='radio-switch']")) {
                    reportOverlayAction(resolveSettingsActionName(target, currentSheet, "radio-switch"), {
                        viewId: currentSheet?.dataset.sheet || "",
                        name: target.name || "",
                        value: target.value || "",
                        checked: target.checked,
                    });
                    if (target.checked) {
                        saveRoutingSettingsFromSheet(currentSheet);
                    }
                    return;
                }
                if (target.matches("[data-settings-control='checkbox-switch']")) {
                    reportOverlayAction("checkbox-switch", {
                        viewId: currentSheet?.dataset.sheet || "",
                        value: target.closest("[data-settings-item='checkbox-option']")?.dataset.settingsValue || target.value || "",
                        checked: target.checked,
                    });
                }
            });

            overlay.addEventListener("input", (event) => {
                const target = event.target;
                if (!overlay.contains(target)) {
                    return;
                }
                handleServiceInputEventTarget(target);
            });

            overlay.addEventListener("keydown", (event) => {
                if (!overlay.contains(event.target)) {
                    return;
                }
                handleRoutingDomainInputKeydown(event);
            });

            document.addEventListener("focusin", (event) => {
                if (!isOpen()) {
                    return;
                }
                if (overlay.contains(event.target)) {
                    return;
                }
                focusActiveSheetHeader();
            });

            window.addEventListener("popstate", scheduleLocationSync);
            window.addEventListener("hashchange", scheduleLocationSync);

            if (mobileMq && typeof mobileMq.addEventListener === "function") {
                mobileMq.addEventListener("change", (event) => {
                    if (!event.matches && isOpen()) {
                        closeAll();
                        return;
                    }
                    if (event.matches) {
                        scheduleLocationSync();
                    }
                });
            }

            scheduleLocationSync();
        }

        function createSheetForHost(viewId, payload) {
            const normalized = normalizeViewId(viewId);
            if (!normalized) {
                return null;
            }
            const el = createSheetElement(normalized, payload || {});
            if (normalized === "service") {
                void fillServiceLogs(el);
            } else if (normalized === "news") {
                void fillNewsFeed(el, { silent: true });
            }
            return el;
        }

        function saveSheetText(viewId, value) {
            const normalized = normalizeViewId(viewId) || "settings";
            if (isRoutingViewId(normalized)) {
                const current = readRoutingSettings();
                writeRoutingSettings(current.mode, value);
                return;
            }
            writeSavedText(normalized, value);
        }

        return {
            openOverlay,
            closeAll,
            push,
            pop,
            isOpen,
            setup,
            handleEscape,
            openFromEditAction,
            resolveViewIdFromAction: resolveViewId,
            createSheetForHost,
            refreshServiceLogsForSheet: fillServiceLogs,
            refreshNewsForSheet: fillNewsFeed,
            saveSheetText,
            saveRoutingSettingsForSheet: saveRoutingSettingsFromSheet,
            saveSheetChangesForBack: saveSheetChangesOnBack,
            applyRoutingPresetForSheet: applyRoutingPresetToSheet,
            addRoutingDomainsForSheet: addRoutingDomainsFromInput,
            removeRoutingDomainForSheet: removeRoutingDomainFromSheet,
            handleRoutingDomainInputKeydown,
            __handleServiceSheetAction: handleServiceSheetAction,
            __resolveSettingsActionName: resolveSettingsActionName,
            __normalizeViewId: normalizeViewId,
            __isRoutingViewId: isRoutingViewId,
            __syncServiceAppsDraftFromCheckboxes: syncServiceAppsDraftFromCheckboxes,
            __handleServiceInputEventTarget: handleServiceInputEventTarget,
        };
    })();

    const handleServiceSheetAction = (...args) => FullEditStack.__handleServiceSheetAction(...args);
    const resolveSettingsActionName = (...args) => FullEditStack.__resolveSettingsActionName(...args);
    const normalizeViewId = (...args) => FullEditStack.__normalizeViewId(...args);
    const isRoutingViewId = (...args) => FullEditStack.__isRoutingViewId(...args);
    const syncServiceAppsDraftFromCheckboxes = (...args) => FullEditStack.__syncServiceAppsDraftFromCheckboxes(...args);
    const handleServiceInputEventTarget = (...args) => FullEditStack.__handleServiceInputEventTarget(...args);
    const InlineSettingsStack = (() => {
        const panel = elements.settingsFullPanel;
        const stackHost = elements.settingsInlineStack;
        const sheetStack = [];
        let animationTimer = null;
        let isAnimating = false;

        function isAvailable() {
            return Boolean(panel && stackHost && isTabletSplitLayoutActive());
        }

        function isOpen() {
            return Boolean(panel?.classList.contains("has-inline-stack") && sheetStack.length > 0);
        }

        function getTopSheet() {
            return sheetStack[sheetStack.length - 1] || null;
        }

        function clearAnimationTimer() {
            if (animationTimer) {
                window.clearTimeout(animationTimer);
                animationTimer = null;
            }
            isAnimating = false;
        }

        function markAnimating(duration) {
            clearAnimationTimer();
            if (!duration || duration <= 0) {
                return;
            }
            isAnimating = true;
            animationTimer = window.setTimeout(() => {
                isAnimating = false;
                animationTimer = null;
            }, duration);
        }

        function reportInlineAction(action, payload = {}) {
            const endpoint = ACTION_ENDPOINTS[action];
            if (!endpoint) {
                return;
            }
            void fireAndForget(endpoint, {
                action,
                scope: "inline-settings-panel",
                ...payload,
                ...baseActionPayload(),
            });
        }

        function focusActiveSheetHeader() {
            const topEl = getTopSheet()?.el || null;
            const target = topEl?.querySelector(
                ".sheet-back, .sheet-close, button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex='-1'])"
            );
            if (target instanceof HTMLElement) {
                target.focus({ preventScroll: true });
            }
        }

        function openPanelStack() {
            if (!panel || !stackHost) {
                return false;
            }
            panel.classList.add("has-inline-stack");
            stackHost.setAttribute("aria-hidden", "false");
            return true;
        }

        function clearActiveButtons() {
            const screen = panel?.closest(".screen[data-screen='settings']");
            if (!screen) {
                return;
            }
            screen.querySelectorAll(".EditActionItem.is-active").forEach((button) => {
                button.classList.remove("is-active");
            });
        }

        function closeAll() {
            if (!panel || !stackHost) {
                return;
            }
            clearAnimationTimer();
            sheetStack.splice(0, sheetStack.length);
            stackHost.innerHTML = "";
            panel.classList.remove("has-inline-stack");
            stackHost.setAttribute("aria-hidden", "true");
            clearActiveButtons();
        }

        function push(viewId, payload) {
            if (!isAvailable() || isAnimating) {
                return false;
            }
            if (!openPanelStack()) {
                return false;
            }

            const previous = getTopSheet();
            if (previous?.el) {
                previous.el.classList.add("is-under");
                previous.el.setAttribute("aria-hidden", "true");
            }

            const el = FullEditStack.createSheetForHost(viewId, payload || {});
            if (!el) {
                return false;
            }
            el.classList.add("fullEditSheet--inline");
            el.setAttribute("aria-hidden", "false");
            stackHost.appendChild(el);
            sheetStack.push({
                viewId: el.dataset.sheet || String(viewId || ""),
                payload: payload || null,
                el,
            });

            markAnimating(prefersReducedMotion ? 0 : 360);
            window.requestAnimationFrame(() => {
                el.classList.add("is-active");
                focusActiveSheetHeader();
            });
            return true;
        }

        function pop() {
            if (!stackHost || isAnimating) {
                return false;
            }
            if (sheetStack.length <= 1) {
                closeAll();
                return true;
            }

            const leaving = sheetStack.pop();
            const previous = getTopSheet();
            if (!leaving?.el) {
                return false;
            }

            if (previous?.el) {
                previous.el.classList.remove("is-under");
                previous.el.setAttribute("aria-hidden", "false");
            }

            const removeLeaving = () => {
                leaving.el.removeEventListener("transitionend", onTransitionEnd);
                if (leaving.el.parentNode === stackHost) {
                    leaving.el.remove();
                }
                focusActiveSheetHeader();
            };

            const onTransitionEnd = (event) => {
                if (event.target !== leaving.el || event.propertyName !== "transform") {
                    return;
                }
                removeLeaving();
            };

            markAnimating(prefersReducedMotion ? 0 : 360);
            leaving.el.addEventListener("transitionend", onTransitionEnd);
            leaving.el.classList.add("is-leaving");
            leaving.el.classList.remove("is-active");
            window.setTimeout(removeLeaving, 420);
            return true;
        }

        function handleSheetAction(actionEl) {
            if (!stackHost || !actionEl || !stackHost.contains(actionEl)) {
                return false;
            }

            const action = String(actionEl.dataset.action || "").trim().toLowerCase();
            if (!action) {
                return false;
            }
            if (handleServiceSheetAction(actionEl, reportInlineAction)) {
                return true;
            }
            if (action === "close-overlay" || action === "close-all") {
                reportInlineAction("close-all", {
                    viewId: getTopSheet()?.viewId || "",
                    stackDepth: sheetStack.length,
                });
                closeAll();
                return true;
            }
            if (action === "back") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                const saveState = FullEditStack.saveSheetChangesForBack(currentSheet, {
                    showStatus: true,
                    reporter: reportInlineAction,
                });
                if (saveState.blocked) {
                    return true;
                }
                reportInlineAction("back", {
                    viewId: getTopSheet()?.viewId || "",
                    stackDepth: sheetStack.length,
                });
                if (sheetStack.length > 1) {
                    pop();
                } else {
                    closeAll();
                }
                return true;
            }
            if (action === "push-sheet") {
                const nextView = String(actionEl.dataset.pushView || "").trim().toLowerCase();
                if (nextView) {
                    const currentSheet = actionEl.closest(".fullEditSheet");
                    const pushTitle = String(
                        actionEl.dataset.pushTitle
                        || actionEl.querySelector(".actionTitle")?.textContent
                        || actionEl.textContent
                        || ""
                    ).trim();
                    reportInlineAction("push-sheet", {
                        fromView: currentSheet?.dataset.sheet || "",
                        toView: nextView,
                        title: pushTitle,
                    });
                    push(nextView, { sourceTitle: pushTitle });
                }
                return true;
            }
            if (action === "rotate-toggle") {
                const isOn = actionEl.classList.toggle("is-on");
                actionEl.setAttribute("aria-checked", isOn ? "true" : "false");
                reportInlineAction("switch-toggle", {
                    viewId: actionEl.closest(".fullEditSheet")?.dataset.sheet || "",
                    value: isOn,
                });
                return true;
            }
            if (action === "add-routing-domains") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                FullEditStack.addRoutingDomainsForSheet(currentSheet, { clearInput: true });
                return true;
            }
            if (action === "remove-routing-domain") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                FullEditStack.removeRoutingDomainForSheet(currentSheet, actionEl.dataset.routingDomainValue);
                return true;
            }
            if (action === "save-sheet-text") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                const input = currentSheet?.querySelector("[data-sheet-text-input]");
                if (isTextControl(input)) {
                    const currentView = normalizeViewId(currentSheet?.dataset.sheet);
                    if (isRoutingViewId(currentView)) {
                        const saved = FullEditStack.saveRoutingSettingsForSheet(currentSheet, { showStatus: true });
                        if (saved) {
                            reportInlineAction(resolveSettingsActionName(actionEl, currentSheet, "save-sheet-text"), {
                                viewId: currentView || "",
                                text: saved.domains || "",
                                textLength: String(saved.domains || "").length,
                                domains: saved.domainList || [],
                                domainsCount: routingDomainsCount(saved),
                                domainsJson: saved.domainsJson || JSON.stringify(saved.domainList || []),
                            });
                        }
                    } else {
                        FullEditStack.saveSheetText(currentView || "settings", input.value || "");
                        showProfileEditStatus("Текст сохранен", "success");
                        reportInlineAction(resolveSettingsActionName(actionEl, currentSheet, "save-sheet-text"), {
                            viewId: currentView || "",
                            text: input.value || "",
                            textLength: String(input.value || "").length,
                        });
                    }
                }
                return true;
            }
            if (action === "apply-domain-preset") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                const result = FullEditStack.applyRoutingPresetForSheet(currentSheet, {
                    showStatus: true,
                });
                if (result) {
                    reportInlineAction(resolveSettingsActionName(actionEl, currentSheet, "apply-domain-preset"), {
                        viewId: normalizeViewId(currentSheet?.dataset.sheet) || "",
                        domainsCount: routingDomainsCount(result),
                        domainsJson: result.domainsJson || JSON.stringify(result.domainList || []),
                    });
                }
                return true;
            }
            if (action === "reload-service-logs") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                if (currentSheet) {
                    reportInlineAction("reload-service-logs", {
                        viewId: currentSheet.dataset.sheet || "",
                    });
                    void FullEditStack.refreshServiceLogsForSheet(currentSheet);
                }
                return true;
            }
            if (action === "refresh-news") {
                const currentSheet = actionEl.closest(".fullEditSheet");
                if (currentSheet) {
                    void FullEditStack.refreshNewsForSheet(currentSheet);
                }
                return true;
            }
            return false;
        }

        function openFromEditAction(sourceEl) {
            if (!isAvailable() || !sourceEl?.classList?.contains("EditActionItem")) {
                return false;
            }
            const screenId = sourceEl.closest(".screen[data-screen]")?.dataset.screen || "";
            if (screenId !== "settings") {
                return false;
            }
            const viewId = FullEditStack.resolveViewIdFromAction(sourceEl);
            if (!viewId) {
                return false;
            }
            const sourceTitle = sourceEl.querySelector(".actionTitle")?.textContent || "";
            reportInlineAction("open-settings-sheet", {
                viewId,
                sourceAction: sourceEl.dataset.action || "",
                sourceTitle,
            });
            setActiveActionButton(sourceEl);
            return push(viewId, {
                sourceAction: sourceEl.dataset.action || "",
                sourceTitle,
            });
        }

        function handleChange(target) {
            if (!(target instanceof HTMLInputElement) || !stackHost || !stackHost.contains(target)) {
                return false;
            }
            const currentSheet = target.closest(".fullEditSheet");
            if (target.matches("[data-service-app-checkbox]")) {
                syncServiceAppsDraftFromCheckboxes(currentSheet);
                return true;
            }
            if (target.matches("[data-settings-control='radio-switch']")) {
                reportInlineAction(resolveSettingsActionName(target, currentSheet, "radio-switch"), {
                    viewId: currentSheet?.dataset.sheet || "",
                    name: target.name || "",
                    value: target.value || "",
                    checked: target.checked,
                });
                if (target.checked) {
                    FullEditStack.saveRoutingSettingsForSheet(currentSheet);
                }
                return true;
            }
            if (target.matches("[data-settings-control='checkbox-switch']")) {
                reportInlineAction("checkbox-switch", {
                    viewId: currentSheet?.dataset.sheet || "",
                    value: target.closest("[data-settings-item='checkbox-option']")?.dataset.settingsValue || target.value || "",
                    checked: target.checked,
                });
                return true;
            }
            return false;
        }

        function handleEscape() {
            if (!isOpen()) {
                return false;
            }
            if (sheetStack.length > 1) {
                reportInlineAction("back", {
                    viewId: getTopSheet()?.viewId || "",
                    stackDepth: sheetStack.length,
                    source: "escape",
                });
                pop();
            } else {
                reportInlineAction("close-all", {
                    viewId: getTopSheet()?.viewId || "",
                    stackDepth: sheetStack.length,
                    source: "escape",
                });
                closeAll();
            }
            return true;
        }

        function setup() {
            if (!panel || !stackHost) {
                return;
            }

            stackHost.addEventListener("click", (event) => {
                const actionEl = event.target.closest("[data-action]");
                if (!actionEl || !stackHost.contains(actionEl)) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                handleSheetAction(actionEl);
            });

            stackHost.addEventListener("change", (event) => {
                handleChange(event.target);
            });

            stackHost.addEventListener("input", (event) => {
                handleServiceInputEventTarget(event.target);
            });

            stackHost.addEventListener("keydown", (event) => {
                if (!stackHost.contains(event.target)) {
                    return;
                }
                FullEditStack.handleRoutingDomainInputKeydown(event);
            });

            if (tabletSplitMq && typeof tabletSplitMq.addEventListener === "function") {
                tabletSplitMq.addEventListener("change", (event) => {
                    if (!event.matches) {
                        closeAll();
                    }
                });
            }
        }

        return {
            setup,
            closeAll,
            openFromEditAction,
            handleEscape,
            isOpen,
        };
    })();

    return {
        FullEditStack,
        InlineSettingsStack,
        tryActivateFullPanelForAction,
        resetFullPanelsToDefault,
        setActiveActionButton,
    };
}

