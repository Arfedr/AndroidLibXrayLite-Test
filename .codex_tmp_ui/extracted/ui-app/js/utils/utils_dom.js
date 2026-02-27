/**
 * Bind swipe-down close gesture for a sheet.
 * @param {HTMLElement|null} sheetEl
 * @param {Function} onClose
 * @param {object} options
 */
export function setupSheetSwipeClose(sheetEl, onClose, options = {}) {
  if (!(sheetEl instanceof HTMLElement) || typeof onClose !== "function") {
    return;
  }
  const panel = sheetEl.querySelector(".sheet-panel");
  if (!(panel instanceof HTMLElement) || panel.dataset.swipeCloseBound === "1") {
    return;
  }
  panel.dataset.swipeCloseBound = "1";

  const minDistance = Number.isFinite(options.minDistance)
    ? Math.max(24, Number(options.minDistance) || 0)
    : 64;
  let touchStartX = 0;
  let touchStartY = 0;
  let swipeTracking = false;
  let scrollAnchor = null;

  const isScrollableY = (el) => {
    if (!(el instanceof HTMLElement)) {
      return false;
    }
    if (el.scrollHeight <= el.clientHeight + 1) {
      return false;
    }
    const styles = getComputedStyle(el);
    return styles.overflowY === "auto" || styles.overflowY === "scroll";
  };

  const getScrollableAncestor = (node) => {
    let current = node instanceof HTMLElement ? node : null;
    while (current && current !== panel) {
      if (isScrollableY(current)) {
        return current;
      }
      current = current.parentElement;
    }
    return isScrollableY(panel) ? panel : null;
  };

  const resetSwipe = () => {
    swipeTracking = false;
    scrollAnchor = null;
  };

  panel.addEventListener("touchstart", (event) => {
    if (!sheetEl.classList.contains("is-open")) {
      return;
    }
    if (!event.touches || event.touches.length !== 1) {
      return;
    }
    touchStartX = event.touches[0].clientX;
    touchStartY = event.touches[0].clientY;
    scrollAnchor = getScrollableAncestor(event.target);
    swipeTracking = !scrollAnchor || scrollAnchor.scrollTop <= 0;
  }, { passive: true });

  panel.addEventListener("touchmove", (event) => {
    if (!swipeTracking || !event.touches || event.touches.length !== 1) {
      return;
    }
    const touch = event.touches[0];
    const deltaX = Math.abs(touch.clientX - touchStartX);
    const deltaY = touch.clientY - touchStartY;
    if (deltaY <= 0 || deltaY < deltaX) {
      resetSwipe();
      return;
    }
    if (scrollAnchor && scrollAnchor.scrollTop > 0) {
      resetSwipe();
    }
  }, { passive: true });

  panel.addEventListener("touchend", (event) => {
    if (!swipeTracking || !event.changedTouches || event.changedTouches.length === 0) {
      resetSwipe();
      return;
    }
    const touch = event.changedTouches[0];
    const deltaX = Math.abs(touch.clientX - touchStartX);
    const deltaY = touch.clientY - touchStartY;
    if (deltaY > minDistance && deltaY > deltaX * 1.1) {
      onClose();
    }
    resetSwipe();
  }, { passive: true });

  panel.addEventListener("touchcancel", resetSwipe, { passive: true });
}
