import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./ui/App";
import { EditView, LayerView } from "./ui/DesktopViews";
import { IslandView } from "./ui/IslandView";
import { SearchView } from "./ui/SearchView";
import "./ui/styles.css";

// One bundle, five windows: the studio, the desktop widget layer (?view=layer), the edit overlay (?view=edit), the island (?view=island), quick search (?view=search).
const view = new URLSearchParams(location.search).get("view");
const Root = view === "layer" ? LayerView : view === "edit" ? EditView : view === "island" ? IslandView : view === "search" ? SearchView : App;

// A small PC (few threads or little memory) drops blur effects: see html.lite in styles.css.
const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
if ((navigator.hardwareConcurrency || 8) <= 4 || mem <= 4) document.documentElement.classList.add("lite");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
