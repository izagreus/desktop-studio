import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./ui/App";
import { EditView, LayerView } from "./ui/DesktopViews";
import { IslandView } from "./ui/IslandView";
import { SearchView } from "./ui/SearchView";
import { NoteView } from "./ui/NoteView";
import { PinView } from "./ui/PinView";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { catchUnhandled } from "./platform/log";
import "./ui/styles.css";

// One bundle, seven windows: the studio, the desktop widget layer (?view=layer), the edit overlay (?view=edit), the island (?view=island), quick search (?view=search), the note box (?view=note), the widgets used with the mouse (?view=pin).
const view = new URLSearchParams(location.search).get("view");
catchUnhandled(view ?? "studio");
const Root = view === "layer" ? LayerView : view === "edit" ? EditView : view === "island" ? IslandView : view === "search" ? SearchView : view === "note" ? NoteView : view === "pin" ? PinView : App;

// A small PC (few threads or little memory) drops blur effects: see html.lite in styles.css.
const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
if ((navigator.hardwareConcurrency || 8) <= 4 || mem <= 4) document.documentElement.classList.add("lite");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary name={view ?? "studio"} kind="window">
      <Root />
    </ErrorBoundary>
  </React.StrictMode>,
);
