import React, { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";
import ReactDOM from "react-dom/client";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { catchUnhandled } from "./platform/log";
import { startWatchdog } from "./platform/watchdog";
import "./ui/styles.css";

// One bundle, seven windows: the studio, the desktop widget layer (?view=layer), the edit overlay (?view=edit), the island (?view=island), quick search (?view=search), the note box (?view=note), the widgets used with the mouse (?view=pin).
// Each window loads only its own code: the widget layer, island and the small windows never load the studio editor.
const named = <K extends string>(load: () => Promise<Record<K, ComponentType>>, key: K): LazyExoticComponent<ComponentType> =>
  lazy(() => load().then((m) => ({ default: m[key] })));
const VIEWS: Record<string, LazyExoticComponent<ComponentType>> = {
  layer: named(() => import("./ui/DesktopViews"), "LayerView"),
  edit: named(() => import("./ui/DesktopViews"), "EditView"),
  island: named(() => import("./ui/IslandView"), "IslandView"),
  search: named(() => import("./ui/SearchView"), "SearchView"),
  note: named(() => import("./ui/NoteView"), "NoteView"),
  pin: named(() => import("./ui/PinView"), "PinView"),
  studio: lazy(() => import("./app/StudioApp")),
};
const view = new URLSearchParams(location.search).get("view");
catchUnhandled(view ?? "studio");
// The windows people work in: a stall of 2 s or more is written to the log with the clicks just before it.
if (["studio", "layer", "pin"].includes(view ?? "studio")) startWatchdog(view ?? "studio");
const Root = VIEWS[view ?? "studio"] ?? VIEWS.studio;

// A small PC (few threads or little memory) drops blur effects: see html.lite in styles.css.
const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
if ((navigator.hardwareConcurrency || 8) <= 4 || mem <= 4) document.documentElement.classList.add("lite");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary name={view ?? "studio"} kind="window">
      <Suspense fallback={null}>
        <Root />
      </Suspense>
    </ErrorBoundary>
  </React.StrictMode>,
);
