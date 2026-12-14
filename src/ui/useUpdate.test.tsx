// @vitest-environment jsdom
// "Update now" runs one installer: a second press while it installs does nothing, and the button is disabled.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  // Recent Node versions hide jsdom's localStorage, so a small stand-in is used.
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } });
});
let fail: (e: Error) => void = () => {};
const install = vi.fn(() => new Promise<void>((_, no) => { fail = no; }));
vi.mock("../platform/api", () => ({ updateApi: { supported: async () => true, download: async () => ({ current: "1", ready: "2" }), install: () => install() } }));

import { useUpdate, type Updates } from "./useUpdate";
import { Toasts } from "../shared/ui/overlays";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let up: Updates | null = null;
function Probe() {
  up = useUpdate();
  return <Toasts items={[{ id: "u", text: "x", action: { label: "Update now", run: up.install, disabled: up.phase === "installing" } }]} />;
}

describe("update install", () => {
  it("starts the installer once, however often Update now is pressed", async () => {
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(<Probe />));
    await act(async () => { up!.install(); up!.install(); });
    await act(async () => up!.install());
    expect(install).toHaveBeenCalledTimes(1);
    expect(up!.phase).toBe("installing");
    expect(el.querySelector("button")!.disabled).toBe(true);
    // A failed install can be tried again.
    await act(async () => { fail(new Error("busy")); });
    expect(up!.phase).toBe("ready");
    await act(async () => up!.install());
    expect(install).toHaveBeenCalledTimes(2);
    root.unmount();
  });
});
