// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { Confirm } from "./Confirm";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Confirm", () => {
  const setup = () => {
    const el = document.createElement("div");
    document.body.append(el);
    const onYes = vi.fn();
    act(() => createRoot(el).render(<Confirm ask="Delete it?" yes="Delete" onYes={onYes}>{(open) => <button id="opt" onClick={open}>Delete group</button>}</Confirm>));
    const click = (b: Element | null | undefined) => act(() => { (b as HTMLButtonElement).click(); });
    return { el, onYes, click };
  };

  it("asks first, and does it only on yes", () => {
    const { el, onYes, click } = setup();
    click(el.querySelector("#opt"));
    expect(onYes).not.toHaveBeenCalled();
    expect(el.textContent).toContain("Delete it?");
    click([...el.querySelectorAll("button")].find((b) => b.textContent === "Delete"));
    expect(onYes).toHaveBeenCalledTimes(1);
    expect(el.querySelector("#opt")).not.toBeNull();
  });

  it("Cancel does nothing", () => {
    const { el, onYes, click } = setup();
    click(el.querySelector("#opt"));
    click([...el.querySelectorAll("button")].find((b) => b.textContent !== "Delete"));
    expect(onYes).not.toHaveBeenCalled();
    expect(el.querySelector("#opt")).not.toBeNull();
  });
});
