/**
 * Setup screen swiper navigation and hash synchronization.
 * Legacy behavior preserved.
 * @param {object} ctx
 * @param {{showStatus: Function, scheduleConnectionBackgroundClipSync: Function}} deps
 */
export function setupSwiperNav(ctx, deps = {}) {
        const showStatus = typeof deps?.showStatus === "function" ? deps.showStatus : () => {};
        const scheduleConnectionBackgroundClipSync = typeof deps?.scheduleConnectionBackgroundClipSync === "function"
            ? deps.scheduleConnectionBackgroundClipSync
            : () => {};
        const contentPanel = document.querySelector(".content-Panel");
        const track = document.getElementById("swiperTrack");
        if (!contentPanel || !track) {
            return;
        }

        const screens = Array.from(track.querySelectorAll(".screen[data-screen]"));
        const navButtons = Array.from(document.querySelectorAll(".navbar [data-nav]"));
        if (!screens.length || !navButtons.length) {
            return;
        }

        const screenIndexByName = new Map();
        screens.forEach((screen, index) => {
            const dataScreen = String(screen.dataset.screen || "").trim().toLowerCase();
            const screenId = String(screen.id || "").trim().toLowerCase();
            if (dataScreen) {
                screenIndexByName.set(dataScreen, index);
            }
            if (screenId) {
                screenIndexByName.set(screenId, index);
            }
            screen.setAttribute("aria-hidden", "false");
        });

        if (typeof window.Swiper === "function") {
            const fallbackIndex = screenIndexByName.has("connection")
                ? screenIndexByName.get("connection")
                : 0;
            let activeIndex = fallbackIndex;
            let primaryScreenId = screenIdByIndex(activeIndex);
            const connectionHash = "#connection";
            const connectionExitGuardStateKey = "znetConnectionExitGuard";
            const connectionExitHint = "Для выхода из приложения нажмите \"Назад\" еще раз.";
            const connectionExitArmTtlMs = 5000;
            const connectionExitResetEvents = ["pointerdown", "keydown", "touchstart"];
            let connectionExitArmed = false;
            let connectionExitArmTimer = 0;
            let pendingHashUpdate = null;
            let swiper = null;

            function isConnectionHash(rawHash = window.location.hash) {
                return String(rawHash || "").trim().toLowerCase() === connectionHash;
            }

            function isConnectionGuardState(stateValue) {
                return Boolean(
                    stateValue
                    && typeof stateValue === "object"
                    && stateValue[connectionExitGuardStateKey] === true
                );
            }

            function bindConnectionExitResetListeners() {
                connectionExitResetEvents.forEach((eventName) => {
                    document.addEventListener(eventName, clearConnectionExitArm, { capture: true });
                });
            }

            function unbindConnectionExitResetListeners() {
                connectionExitResetEvents.forEach((eventName) => {
                    document.removeEventListener(eventName, clearConnectionExitArm, { capture: true });
                });
            }

            function clearConnectionExitArm() {
                connectionExitArmed = false;
                if (connectionExitArmTimer) {
                    window.clearTimeout(connectionExitArmTimer);
                    connectionExitArmTimer = 0;
                }
                unbindConnectionExitResetListeners();
            }

            function armConnectionExit() {
                clearConnectionExitArm();
                connectionExitArmed = true;
                bindConnectionExitResetListeners();
                connectionExitArmTimer = window.setTimeout(() => {
                    clearConnectionExitArm();
                }, connectionExitArmTtlMs);
            }

            function ensureConnectionExitGuard() {
                if (!isConnectionHash()) {
                    return;
                }
                if (isConnectionGuardState(window.history.state)) {
                    return;
                }
                const currentState = window.history.state;
                const guardState = currentState && typeof currentState === "object"
                    ? {
                        ...currentState,
                        [connectionExitGuardStateKey]: true,
                    }
                    : { [connectionExitGuardStateKey]: true };
                window.history.pushState(guardState, "", connectionHash);
            }

            function clearConnectionHash() {
                const currentState = window.history.state;
                let nextState = currentState;
                if (currentState && typeof currentState === "object" && connectionExitGuardStateKey in currentState) {
                    nextState = { ...currentState };
                    delete nextState[connectionExitGuardStateKey];
                }
                const nextUrl = `${window.location.pathname}${window.location.search}`;
                window.history.replaceState(nextState, "", nextUrl);
            }

            function normalizeScreenName(rawValue) {
                const normalized = String(rawValue || "").replace(/^#/, "").trim().toLowerCase();
                if (normalized === "profile-edit") {
                    return "profile";
                }
                if (screenIndexByName.has(normalized)) {
                    return normalized;
                }
                return "connection";
            }

            function indexByName(screenName) {
                const normalized = normalizeScreenName(screenName);
                return screenIndexByName.has(normalized) ? screenIndexByName.get(normalized) : fallbackIndex;
            }

            function screenIdByIndex(index) {
                const screen = screens[index] || screens[fallbackIndex];
                return String(screen?.id || screen?.dataset.screen || "connection").trim().toLowerCase();
            }

            function clampIndex(index) {
                return Math.max(0, Math.min(screens.length - 1, index));
            }

            function updateHash(screenId) {
                const nextHash = `#${screenId}`;
                if (window.location.hash !== nextHash) {
                    window.history.replaceState(null, "", nextHash);
                }
            }

            function syncNav(index, options = {}) {
                const activeScreenId = screenIdByIndex(index);
                if (options.updatePrimary !== false) {
                    primaryScreenId = activeScreenId;
                }
                navButtons.forEach((button) => {
                    const tabId = String(button.dataset.nav || "").trim().toLowerCase();
                    const isActive = tabId === activeScreenId;
                    const isPrimary = tabId === primaryScreenId;
                    button.classList.toggle("navItem--primary", isPrimary);
                    button.classList.toggle("is-active", isActive);
                    button.setAttribute("aria-selected", isActive ? "true" : "false");
                });
                if (options.updateHash !== false) {
                    updateHash(activeScreenId);
                }
            }

            function goTo(screenName, options = {}) {
                const targetIndex = clampIndex(indexByName(screenName));
                const targetScreenId = screenIdByIndex(targetIndex);
                if (targetScreenId !== "connection") {
                    clearConnectionExitArm();
                }
                activeIndex = targetIndex;
                pendingHashUpdate = options.updateHash !== false;
                syncNav(targetIndex, { updateHash: options.updateHash !== false });
                const speed = options.instant
                    ? 0
                    : (Number.isFinite(options.speed) ? Math.max(0, options.speed) : 260);
                if (!swiper || targetIndex === swiper.activeIndex) {
                    pendingHashUpdate = null;
                    if (targetScreenId === "connection") {
                        ensureConnectionExitGuard();
                    }
                    return;
                }
                swiper.slideTo(targetIndex, speed);
                if (speed === 0) {
                    pendingHashUpdate = null;
                }
                if (targetScreenId === "connection" && speed === 0) {
                    ensureConnectionExitGuard();
                }
            }

            contentPanel.classList.add("is-swiper-enabled");
            swiper = new window.Swiper(contentPanel, {
                wrapperClass: "swiperTrack",
                slideClass: "screen",
                slidesPerView: 1,
                slidesPerGroup: 1,
                spaceBetween: 0,
                speed: 260,
                threshold: 8,
                resistanceRatio: 0.35,
                shortSwipes: true,
                longSwipes: true,
                longSwipesRatio: 0.2,
                longSwipesMs: 220,
                followFinger: true,
                touchStartPreventDefault: false,
                preventInteractionOnTransition: true,
            });

            swiper.on("slideChange", () => {
                const nextIndex = clampIndex(swiper.activeIndex);
                const shouldUpdateHash = pendingHashUpdate !== null ? pendingHashUpdate : true;
                pendingHashUpdate = null;
                activeIndex = nextIndex;
                syncNav(nextIndex, { updateHash: shouldUpdateHash, updatePrimary: true });
                const nextScreenId = screenIdByIndex(nextIndex);
                if (nextScreenId === "connection") {
                    ensureConnectionExitGuard();
                } else {
                    clearConnectionExitArm();
                }
            });

            navButtons.forEach((button) => {
                button.addEventListener("click", () => {
                    goTo(button.dataset.nav, { speed: 240, updateHash: true });
                });
            });

            document.querySelectorAll("[data-action='settings']").forEach((button) => {
                button.addEventListener("click", (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    goTo("settings", { speed: 240, updateHash: true });
                });
            });

            const faqBtn = document.querySelector(".faq-btn");
            if (faqBtn) {
                faqBtn.addEventListener("click", (event) => {
                    event.preventDefault();
                    goTo("settings", { speed: 240, updateHash: true });
                });
            }

            window.addEventListener("popstate", (event) => {
                if (!isConnectionHash()) {
                    clearConnectionExitArm();
                    return;
                }
                if (isConnectionGuardState(event.state)) {
                    return;
                }
                if (!connectionExitArmed) {
                    showStatus(connectionExitHint, "");
                    armConnectionExit();
                    ensureConnectionExitGuard();
                    return;
                }
                clearConnectionExitArm();
                clearConnectionHash();
            });

            window.addEventListener("hashchange", () => {
                if (!isConnectionHash()) {
                    clearConnectionExitArm();
                }
                if (String(window.location.hash || "").trim().toLowerCase().startsWith("#overlay-")) {
                    return;
                }
                goTo(window.location.hash, { speed: 240, updateHash: false });
            });

            window.addEventListener("resize", () => {
                swiper?.update();
                swiper?.slideTo(activeIndex, 0, false);
            });

            const initialHash = String(window.location.hash || "").trim().toLowerCase();
            const hasOverlayHash = initialHash.startsWith("#overlay-");
            const startScreen = hasOverlayHash ? "connection" : normalizeScreenName(window.location.hash);
            goTo(startScreen, { instant: true, updateHash: !hasOverlayHash });
            return;
        }

        const fallbackIndex = screenIndexByName.has("connection")
            ? screenIndexByName.get("connection")
            : 0;
        let activeIndex = fallbackIndex;
        let primaryScreenId = screenIdByIndex(activeIndex);
        let pinnedNavIndex = null;
        let scrollRafId = 0;
        let scrollEndTimer = 0;
        let swipeSnapRafId = 0;
        let isTouchSwiping = false;
        let touchStartIndex = fallbackIndex;
        let touchStartScrollLeft = 0;
        let touchSwipeMinLeft = 0;
        let touchSwipeMaxLeft = 0;
        const swipeSnapSettleDelayMs = 35;
        const swipeSnapDurationMs = 110;
        const swipeSwitchThreshold = 0.2;
        const connectionHash = "#connection";
        const connectionExitGuardStateKey = "znetConnectionExitGuard";
        const connectionExitHint = "Для выхода из приложения нажмите \"Назад\" еще раз.";
        const connectionExitArmTtlMs = 5000;
        const connectionExitResetEvents = ["pointerdown", "keydown", "touchstart"];
        let connectionExitArmed = false;
        let connectionExitArmTimer = 0;

        function isConnectionHash(rawHash = window.location.hash) {
            return String(rawHash || "").trim().toLowerCase() === connectionHash;
        }

        function isConnectionGuardState(stateValue) {
            return Boolean(
                stateValue
                && typeof stateValue === "object"
                && stateValue[connectionExitGuardStateKey] === true
            );
        }

        function bindConnectionExitResetListeners() {
            connectionExitResetEvents.forEach((eventName) => {
                document.addEventListener(eventName, clearConnectionExitArm, { capture: true });
            });
        }

        function unbindConnectionExitResetListeners() {
            connectionExitResetEvents.forEach((eventName) => {
                document.removeEventListener(eventName, clearConnectionExitArm, { capture: true });
            });
        }

        function clearConnectionExitArm() {
            connectionExitArmed = false;
            if (connectionExitArmTimer) {
                window.clearTimeout(connectionExitArmTimer);
                connectionExitArmTimer = 0;
            }
            unbindConnectionExitResetListeners();
        }

        function armConnectionExit() {
            clearConnectionExitArm();
            connectionExitArmed = true;
            bindConnectionExitResetListeners();
            connectionExitArmTimer = window.setTimeout(() => {
                clearConnectionExitArm();
            }, connectionExitArmTtlMs);
        }

        function ensureConnectionExitGuard() {
            if (!isConnectionHash()) {
                return;
            }
            if (isConnectionGuardState(window.history.state)) {
                return;
            }
            const currentState = window.history.state;
            const guardState = currentState && typeof currentState === "object"
                ? {
                    ...currentState,
                    [connectionExitGuardStateKey]: true,
                }
                : { [connectionExitGuardStateKey]: true };
            window.history.pushState(guardState, "", connectionHash);
        }

        function clearConnectionHash() {
            const currentState = window.history.state;
            let nextState = currentState;
            if (currentState && typeof currentState === "object" && connectionExitGuardStateKey in currentState) {
                nextState = { ...currentState };
                delete nextState[connectionExitGuardStateKey];
            }
            const nextUrl = `${window.location.pathname}${window.location.search}`;
            window.history.replaceState(nextState, "", nextUrl);
        }

        function normalizeScreenName(rawValue) {
            const normalized = String(rawValue || "").replace(/^#/, "").trim().toLowerCase();
            if (normalized === "profile-edit") {
                return "profile";
            }
            if (screenIndexByName.has(normalized)) {
                return normalized;
            }
            return "connection";
        }

        function indexByName(screenName) {
            const normalized = normalizeScreenName(screenName);
            return screenIndexByName.has(normalized) ? screenIndexByName.get(normalized) : fallbackIndex;
        }

        function screenIdByIndex(index) {
            const screen = screens[index] || screens[fallbackIndex];
            return String(screen?.id || screen?.dataset.screen || "connection").trim().toLowerCase();
        }

        function clampIndex(index) {
            return Math.max(0, Math.min(screens.length - 1, index));
        }

        function clampTouchStepIndex(index) {
            const minIndex = touchStartIndex - 1;
            const maxIndex = touchStartIndex + 1;
            return clampIndex(Math.min(maxIndex, Math.max(minIndex, index)));
        }

        function updateHash(screenId) {
            const nextHash = `#${screenId}`;
            if (window.location.hash !== nextHash) {
                window.history.replaceState(null, "", nextHash);
            }
        }

        function syncNav(index, options = {}) {
            const activeScreenId = screenIdByIndex(index);
            if (options.updatePrimary !== false) {
                primaryScreenId = activeScreenId;
            }
            navButtons.forEach((button) => {
                const tabId = String(button.dataset.nav || "").trim().toLowerCase();
                const isActive = tabId === activeScreenId;
                const isPrimary = tabId === primaryScreenId;
                button.classList.toggle("navItem--primary", isPrimary);
                button.classList.toggle("is-active", isActive);
                button.setAttribute("aria-selected", isActive ? "true" : "false");
            });
            if (options.updateHash !== false) {
                updateHash(activeScreenId);
            }
        }

        function goTo(screenName, options = {}) {
            const targetIndex = indexByName(screenName);
            const targetScreenId = screenIdByIndex(targetIndex);
            if (targetScreenId !== "connection") {
                clearConnectionExitArm();
            }
            isTouchSwiping = false;
            contentPanel.classList.remove("is-touch-swiping");
            stopSwipeSnapAnimation();
            const panelWidth = contentPanel.clientWidth || 1;
            const behavior = options.behavior || (options.instant ? "auto" : "smooth");
            const pinNavDuringScroll = options.pinNavDuringScroll !== false && behavior === "smooth";
            pinnedNavIndex = pinNavDuringScroll ? targetIndex : null;
            activeIndex = targetIndex;
            syncNav(targetIndex, { updateHash: options.updateHash !== false });
            contentPanel.scrollTo({
                left: targetIndex * panelWidth,
                behavior,
            });
            if (targetScreenId === "connection") {
                ensureConnectionExitGuard();
            }
        }

        function nearestIndexFromScroll() {
            const panelWidth = contentPanel.clientWidth || 1;
            const index = Math.round(contentPanel.scrollLeft / panelWidth);
            return clampIndex(index);
        }

        function liveIndexFromScroll() {
            const panelWidth = contentPanel.clientWidth || 1;
            const progress = contentPanel.scrollLeft / panelWidth;
            const switchThreshold = 0.32;
            const index = Math.floor(progress + (1 - switchThreshold));
            return clampIndex(index);
        }

        function onScrollFrame() {
            scrollRafId = 0;
            if (pinnedNavIndex !== null) {
                if (activeIndex !== pinnedNavIndex) {
                    activeIndex = pinnedNavIndex;
                    syncNav(pinnedNavIndex, { updateHash: false, updatePrimary: true });
                }
                return;
            }
            const index = liveIndexFromScroll();
            if (index !== activeIndex) {
                activeIndex = index;
                syncNav(activeIndex, { updateHash: false, updatePrimary: true });
            }
        }

        function stopSwipeSnapAnimation() {
            if (swipeSnapRafId) {
                window.cancelAnimationFrame(swipeSnapRafId);
                swipeSnapRafId = 0;
            }
        }

        function animateSwipeSnapTo(targetLeft, durationMs = swipeSnapDurationMs, onComplete) {
            stopSwipeSnapAnimation();
            const startLeft = contentPanel.scrollLeft;
            const delta = targetLeft - startLeft;
            if (Math.abs(delta) <= 1) {
                contentPanel.scrollLeft = targetLeft;
                if (typeof onComplete === "function") {
                    onComplete();
                }
                return;
            }
            const startTime = performance.now();

            function frame(now) {
                const elapsed = now - startTime;
                const progress = Math.min(1, elapsed / durationMs);
                const eased = 1 - ((1 - progress) ** 3);
                contentPanel.scrollLeft = startLeft + (delta * eased);
                if (progress < 1) {
                    swipeSnapRafId = window.requestAnimationFrame(frame);
                    return;
                }
                swipeSnapRafId = 0;
                contentPanel.scrollLeft = targetLeft;
                if (typeof onComplete === "function") {
                    onComplete();
                }
            }

            swipeSnapRafId = window.requestAnimationFrame(frame);
        }

        function snapToIndex(index, options = {}) {
            const safeIndex = clampIndex(index);
            const panelWidth = contentPanel.clientWidth || 1;
            const targetLeft = safeIndex * panelWidth;
            const delta = Math.abs(contentPanel.scrollLeft - targetLeft);
            activeIndex = safeIndex;
            syncNav(safeIndex, { updateHash: options.updateHash !== false });
            pinnedNavIndex = null;
            if (delta > 1) {
                const baseDuration = Number.isFinite(options.durationMs)
                    ? options.durationMs
                    : swipeSnapDurationMs;
                const distanceRatio = Math.min(1, delta / panelWidth);
                const adaptiveDuration = Math.round(baseDuration + (distanceRatio * 70));
                animateSwipeSnapTo(targetLeft, adaptiveDuration, options.onComplete);
                return;
            }
            contentPanel.scrollLeft = targetLeft;
            if (typeof options.onComplete === "function") {
                options.onComplete();
            }
        }

        function snapToNearest() {
            snapToIndex(nearestIndexFromScroll(), { updateHash: true });
        }

        function resolveTouchTargetIndex() {
            const panelWidth = contentPanel.clientWidth || 1;
            const scrollDelta = contentPanel.scrollLeft - touchStartScrollLeft;
            const movedEnough = Math.abs(scrollDelta) >= (panelWidth * swipeSwitchThreshold);
            if (movedEnough) {
                const direction = scrollDelta > 0 ? 1 : -1;
                return clampTouchStepIndex(touchStartIndex + direction);
            }
            return touchStartIndex;
        }

        function scheduleSwipeSnap() {
            if (scrollEndTimer) {
                window.clearTimeout(scrollEndTimer);
            }
            scrollEndTimer = window.setTimeout(() => {
                if (isTouchSwiping) {
                    return;
                }
                snapToNearest();
            }, swipeSnapSettleDelayMs);
        }

        contentPanel.addEventListener("scroll", () => {
            if (!scrollRafId) {
                scrollRafId = window.requestAnimationFrame(onScrollFrame);
            }
            if (isTouchSwiping) {
                const clampedLeft = Math.min(
                    touchSwipeMaxLeft,
                    Math.max(touchSwipeMinLeft, contentPanel.scrollLeft),
                );
                if (Math.abs(clampedLeft - contentPanel.scrollLeft) > 0.5) {
                    contentPanel.scrollLeft = clampedLeft;
                }
                return;
            }
            if (contentPanel.classList.contains("is-touch-swiping")) {
                return;
            }
            scheduleSwipeSnap();
        }, { passive: true });

        contentPanel.addEventListener("touchstart", () => {
            isTouchSwiping = true;
            contentPanel.classList.add("is-touch-swiping");
            touchStartScrollLeft = contentPanel.scrollLeft;
            touchStartIndex = nearestIndexFromScroll();
            const panelWidth = contentPanel.clientWidth || 1;
            touchSwipeMinLeft = Math.max(0, (touchStartIndex - 1) * panelWidth);
            touchSwipeMaxLeft = Math.min((screens.length - 1) * panelWidth, (touchStartIndex + 1) * panelWidth);
            stopSwipeSnapAnimation();
            if (scrollEndTimer) {
                window.clearTimeout(scrollEndTimer);
            }
        }, { passive: true });

        contentPanel.addEventListener("touchend", () => {
            isTouchSwiping = false;
            if (scrollEndTimer) {
                window.clearTimeout(scrollEndTimer);
            }
            const targetIndex = clampTouchStepIndex(resolveTouchTargetIndex());
            snapToIndex(targetIndex, {
                updateHash: true,
                durationMs: swipeSnapDurationMs,
                onComplete: () => {
                    contentPanel.classList.remove("is-touch-swiping");
                },
            });
        }, { passive: true });

        contentPanel.addEventListener("touchcancel", () => {
            isTouchSwiping = false;
            contentPanel.classList.remove("is-touch-swiping");
            scheduleSwipeSnap();
        }, { passive: true });

        navButtons.forEach((button) => {
            button.addEventListener("click", () => {
                goTo(button.dataset.nav, { behavior: "smooth", updateHash: true });
            });
        });

        document.querySelectorAll("[data-action='settings']").forEach((button) => {
            button.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                goTo("settings", { behavior: "smooth", updateHash: true });
            });
        });

        const faqBtn = document.querySelector(".faq-btn");
        if (faqBtn) {
            faqBtn.addEventListener("click", (event) => {
                event.preventDefault();
                goTo("settings", { behavior: "smooth", updateHash: true });
            });
        }

        window.addEventListener("popstate", (event) => {
            if (!isConnectionHash()) {
                clearConnectionExitArm();
                return;
            }
            if (isConnectionGuardState(event.state)) {
                return;
            }
            if (!connectionExitArmed) {
                showStatus(connectionExitHint, "");
                armConnectionExit();
                ensureConnectionExitGuard();
                return;
            }
            clearConnectionExitArm();
            clearConnectionHash();
        });

        window.addEventListener("hashchange", () => {
            if (!isConnectionHash()) {
                clearConnectionExitArm();
            }
            if (String(window.location.hash || "").trim().toLowerCase().startsWith("#overlay-")) {
                return;
            }
            goTo(window.location.hash, { behavior: "smooth", updateHash: false });
        });

        window.addEventListener("resize", () => {
            isTouchSwiping = false;
            contentPanel.classList.remove("is-touch-swiping");
            stopSwipeSnapAnimation();
            if (scrollEndTimer) {
                window.clearTimeout(scrollEndTimer);
            }
            contentPanel.scrollTo({
                left: activeIndex * (contentPanel.clientWidth || 1),
                behavior: "auto",
            });
            scheduleConnectionBackgroundClipSync();
        });

        const initialHash = String(window.location.hash || "").trim().toLowerCase();
        const hasOverlayHash = initialHash.startsWith("#overlay-");
        const startScreen = hasOverlayHash ? "connection" : normalizeScreenName(window.location.hash);
        goTo(startScreen, { instant: true, updateHash: !hasOverlayHash });
    }


