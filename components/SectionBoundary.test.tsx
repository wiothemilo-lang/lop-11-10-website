// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SectionBoundary } from "./SectionBoundary";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let shouldThrow = false;

function Probe() {
  if (shouldThrow) throw new Error("boom");
  return <p>Nội dung an toàn</p>;
}

describe("SectionBoundary", () => {
  let container: HTMLDivElement;
  let root: Root;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    shouldThrow = false;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    errorSpy.mockRestore();
  });

  it("renders children when nothing throws", () => {
    act(() => {
      root.render(
        <SectionBoundary name="Bài viết">
          <Probe />
        </SectionBoundary>,
      );
    });
    expect(container.textContent).toContain("Nội dung an toàn");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("shows a fallback with the section name when a child throws", () => {
    shouldThrow = true;
    act(() => {
      root.render(
        <SectionBoundary name="Bài viết">
          <Probe />
        </SectionBoundary>,
      );
    });
    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("Bài viết");
    expect(container.textContent).not.toContain("Nội dung an toàn");
    expect(container.querySelector(".section-error")).not.toBeNull();
  });

  it("retries and renders children again after the error is fixed", () => {
    shouldThrow = true;
    act(() => {
      root.render(
        <SectionBoundary name="Bài viết">
          <Probe />
        </SectionBoundary>,
      );
    });
    const button = container.querySelector("button");
    expect(button?.textContent).toBe("Thử lại");

    shouldThrow = false;
    act(() => {
      button?.click();
    });
    expect(container.textContent).toContain("Nội dung an toàn");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
