import { monitorSignature } from "./identity";
import { inferGridOrigin } from "./grid";
import type { DesktopState, Snapshot, Workspace } from "./types";

export interface SnapshotStore {
  list(): Promise<Snapshot[]>;
  get(id: string): Promise<Snapshot | undefined>;
  save(s: Snapshot): Promise<void>;
  /** Removes the saved snapshot record only. Never touches desktop files. */
  remove(id: string): Promise<void>;
}

let counter = 0;
export function newId(prefix: string): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

export function snapshotFromState(state: DesktopState, name: string, kind: Snapshot["kind"], workspace?: Workspace): Snapshot {
  const positions: Snapshot["positions"] = {};
  const names: Snapshot["names"] = {};
  for (const it of state.items) {
    positions[it.id] = { ...it.position };
    names[it.id] = it.name;
  }
  return {
    id: newId("snap"),
    name,
    createdAt: new Date().toISOString(),
    kind,
    monitorSignature: monitorSignature(state.monitors),
    spacing: { ...state.view.spacing },
    gridOrigin: inferGridOrigin(state),
    positions,
    names,
    view: { autoArrange: state.view.autoArrange, snapToGrid: state.view.snapToGrid, iconSize: state.view.iconSize },
    workspace: workspace ? structuredClone(workspace) : undefined,
  };
}

export class MemorySnapshotStore implements SnapshotStore {
  private items = new Map<string, Snapshot>();
  async list() {
    return [...this.items.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async get(id: string) {
    return this.items.get(id);
  }
  async save(s: Snapshot) {
    this.items.set(s.id, structuredClone(s));
  }
  async remove(id: string) {
    this.items.delete(id);
  }
}

/** Browser-dev store. Tauri builds use the Rust JSON store instead (src/platform/api.ts). */
export class LocalStorageSnapshotStore implements SnapshotStore {
  constructor(private key = "desktop-studio.snapshots") {}
  private read(): Snapshot[] {
    try {
      return JSON.parse(localStorage.getItem(this.key) ?? "[]");
    } catch {
      return [];
    }
  }
  private write(all: Snapshot[]) {
    try {
      localStorage.setItem(this.key, JSON.stringify(all));
    } catch {
      /* storage unavailable: snapshots live for this session only */
    }
  }
  async list() {
    return this.read().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async get(id: string) {
    return this.read().find((s) => s.id === id);
  }
  async save(s: Snapshot) {
    this.write([...this.read().filter((x) => x.id !== s.id), s]);
  }
  async remove(id: string) {
    this.write(this.read().filter((x) => x.id !== id));
  }
}
