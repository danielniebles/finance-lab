// The Advisor gets the shell's space while the phone keyboard is up.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useRef } from "react";
import { render, screen } from "@testing-library/react";
import { useKeyboardLayout } from "./use-keyboard-layout";

type FakeViewport = EventTarget & { width: number; height: number; scale: number; offsetTop: number };

let viewport: FakeViewport;
const original = window.visualViewport;
const root = document.documentElement;
const FIELD = "Message";
const KEYBOARD_MARK = "data-keyboard";

function resizeTo(size: Partial<Pick<FakeViewport, "width" | "height" | "scale" | "offsetTop">>) {
  Object.assign(viewport, size);
  viewport.dispatchEvent(new Event("resize"));
}

function Page() {
  const ref = useRef<HTMLDivElement>(null);
  useKeyboardLayout(ref);
  return (
    <>
      <div ref={ref}>
        <textarea aria-label={FIELD} />
      </div>
      <input aria-label="Elsewhere" />
    </>
  );
}

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { width: 390, height: 844, scale: 1, offsetTop: 0 });
  Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
});

afterEach(() => {
  Object.defineProperty(window, "visualViewport", { value: original, configurable: true });
});

describe("useKeyboardLayout", () => {
  it("marks the page while the keyboard is up, then clears it", () => {
    render(<Page />);
    screen.getByLabelText(FIELD).focus();

    resizeTo({ height: 480, offsetTop: 30 });
    expect(root).toHaveAttribute(KEYBOARD_MARK);
    expect(root.style.getPropertyValue("--vv-height")).toBe("480px");
    expect(root.style.getPropertyValue("--vv-top")).toBe("30px");

    resizeTo({ height: 844, offsetTop: 0 });
    expect(root).not.toHaveAttribute(KEYBOARD_MARK);
    expect(root.style.getPropertyValue("--vv-height")).toBe("");
  });

  it.each([
    ["a browser toolbar", { height: 760 }],
    ["pinch zoom", { width: 195, height: 422, scale: 2 }],
    ["a rotation", { width: 844, height: 390 }],
  ])("ignores %s", (_, size) => {
    render(<Page />);
    screen.getByLabelText(FIELD).focus();

    resizeTo(size);
    expect(root).not.toHaveAttribute(KEYBOARD_MARK);
  });

  it("ignores the keyboard of a field outside the page", () => {
    render(<Page />);
    screen.getByLabelText("Elsewhere").focus();

    resizeTo({ height: 480 });
    expect(root).not.toHaveAttribute(KEYBOARD_MARK);
  });

  it("clears the mark when the page goes away", () => {
    const { unmount } = render(<Page />);
    screen.getByLabelText(FIELD).focus();
    resizeTo({ height: 480 });

    unmount();
    expect(root).not.toHaveAttribute(KEYBOARD_MARK);
  });
});
