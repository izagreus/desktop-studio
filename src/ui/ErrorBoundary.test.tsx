// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let broken = new Set<string>();
function Part({ id }: { id: string }) {
  if (broken.has(id)) throw new Error(`${id} broke`);
  return <p>{id} ok</p>;
}

function mount(node: React.ReactNode) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  act(() => root.render(node));
  return { el, root };
}

afterEach(() => { broken = new Set(); vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = ""; });

describe("ErrorBoundary", () => {
  it("keeps the other widgets drawn when one throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broken.add("folder");
    const { el } = mount(<>{["clock", "folder", "mixer"].map((id) => <ErrorBoundary key={id} name={id}><Part id={id} /></ErrorBoundary>)}</>);
    expect(el.textContent).toContain("clock ok");
    expect(el.textContent).toContain("mixer ok");
    expect(el.querySelectorAll("[role=alert]")).toHaveLength(1);
  });

  it("draws again on Try again once the cause is gone", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broken.add("a");
    const { el } = mount(<ErrorBoundary name="a"><Part id="a" /></ErrorBoundary>);
    broken.delete("a");
    act(() => el.querySelector("button")!.click());
    expect(el.textContent).toBe("a ok");
  });

  it("retries by itself a few times, then stops instead of looping", () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    broken.add("a");
    const { el } = mount(<ErrorBoundary name="a"><Part id="a" /></ErrorBoundary>);
    for (let i = 0; i < 20; i++) act(() => { vi.advanceTimersByTime(200_000); });
    const renders = spy.mock.calls.filter((c) => String(c[0]).includes("a broke") || String(c[0] ?? "").includes("The above error")).length;
    expect(el.querySelector("[role=alert]")).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0); // nothing left scheduled: no endless retry
    expect(renders).toBeLessThan(40);
  });

  it("clears the failure when its settings change", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broken.add("w");
    const { el, root } = mount(<ErrorBoundary name="w" resetKey={1}><Part id="w" /></ErrorBoundary>);
    broken.delete("w");
    act(() => root.render(<ErrorBoundary name="w" resetKey={2}><Part id="w" /></ErrorBoundary>));
    expect(el.textContent).toBe("w ok");
  });
});
