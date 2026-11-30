import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./ui/App";
import { EditView, LayerView } from "./ui/DesktopViews";
import "./ui/styles.css";

// One bundle, three windows: the studio, the desktop widget layer (?view=layer), the edit overlay (?view=edit).
const view = new URLSearchParams(location.search).get("view");
const Root = view === "layer" ? LayerView : view === "edit" ? EditView : App;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
