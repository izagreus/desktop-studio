// @vitest-environment jsdom
// Page state survives a page being unmounted (switching pages) and can be written from outside the page.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { PageStateProvider, usePageState, usePageStateWriter } from "./pageState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let api: { q: string; setQ: (v: string) => void; write: ReturnType<typeof usePageStateWriter> } | null = null;

function GroupsLike() {
  const [q, setQ] = usePageState("groups", "q", "");
  const write = usePageStateWriter();
  api = { q, setQ, write };
  return <span>{q}</span>;
}
function Shell({ show }: { show: boolean }) { return <PageStateProvider>{show ? <GroupsLike /> : <i />}</PageStateProvider>; }

describe("page state", () => {
  it("keeps a page's search after it was hidden and shown again", async () => {
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Shell show />));
    await act(async () => api!.setQ("steam"));
    await act(async () => root.render(<Shell show={false} />));
    api = null;
    await act(async () => root.render(<Shell show />));
    expect(api!.q).toBe("steam");
    // Written from outside (e.g. "Add widget" clears the Gallery filter), seen when the page shows next.
    await act(async () => api!.write("groups", "q", ""));
    await act(async () => root.render(<Shell show={false} />));
    await act(async () => root.render(<Shell show />));
    expect(api!.q).toBe("");
    await act(async () => root.unmount());
  });
});
