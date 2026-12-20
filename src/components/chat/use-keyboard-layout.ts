import { useEffect, type RefObject } from "react";

/** Less than this is a browser toolbar showing or hiding, not a keyboard. */
const MIN_KEYBOARD_PX = 150;

/**
 * Marks <html> with `data-keyboard` while the on-screen keyboard is up for a
 * field inside `pageRef`, so the shell can give its space to the page
 * (`in-data-keyboard:`). `--vv-top` and `--vv-height` hold the visible area:
 * iOS may lay the keyboard over the page instead of resizing it (see
 * FormDialog), so the page is sized from them, not from the layout's height.
 */
export function useKeyboardLayout(pageRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    let width = 0;
    let fullHeight = 0;

    const clear = () => {
      root.removeAttribute("data-keyboard");
      root.style.removeProperty("--vv-top");
      root.style.removeProperty("--vv-height");
    };

    const update = () => {
      // Pinch zoom also shrinks the visual viewport; undo it before comparing.
      const height = vv.height * vv.scale;
      const currentWidth = Math.round(vv.width * vv.scale);
      if (currentWidth !== width) {
        width = currentWidth; // rotated: another full height
        fullHeight = 0;
      }
      fullHeight = Math.max(fullHeight, height);

      const isTyping = pageRef.current?.contains(document.activeElement) ?? false;
      if (!isTyping || fullHeight - height < MIN_KEYBOARD_PX) {
        clear();
        return;
      }
      root.style.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
      root.style.setProperty("--vv-height", `${Math.round(vv.height)}px`);
      root.setAttribute("data-keyboard", "");
    };

    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      clear();
    };
  }, [pageRef]);
}
