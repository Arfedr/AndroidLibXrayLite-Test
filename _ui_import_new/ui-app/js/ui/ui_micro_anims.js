/**
 * Setup small CTA click animation.
 */
export function setupMicroAnims() {
  document.querySelectorAll(".upbuy-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      btn.classList.remove("animate");
      void btn.offsetWidth;
      btn.classList.add("animate");
    });
  });
}
