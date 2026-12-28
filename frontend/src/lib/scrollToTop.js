/**
 * Smoothly scrolls the window and any active main scroll container to the top.
 */
export function scrollToTop() {
  if (typeof window === "undefined") return;
  const run = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    document.documentElement?.scrollTo?.({ top: 0, behavior: "smooth" });
    document.body?.scrollTo?.({ top: 0, behavior: "smooth" });
    document.querySelectorAll("main, .main").forEach((el) => {
      if (el.scrollTop > 0) {
        el.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(run);
  } else {
    setTimeout(run, 0);
  }
}
