// The PC's parts and their makers (Tauri). In the browser preview a made-up PC is shown instead.
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const call = async <T>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export type PartKind = "cpu" | "gpu" | "ram" | "board" | "pc" | "disk" | "os";
export interface Part { kind: PartKind; brand: string | null; name: string; detail: string | null }

export const SAMPLE_SPECS: Part[] = [
  { kind: "cpu", brand: "AMD", name: "AMD Ryzen 7 7800X3D 8-Core Processor", detail: "8 cores · 16 threads" },
  { kind: "gpu", brand: "NVIDIA", name: "NVIDIA GeForce RTX 4070", detail: "12 GB" },
  { kind: "ram", brand: "Corsair", name: "32 GB DDR5", detail: "2 × 16 GB · 6000 MT/s" },
  { kind: "board", brand: "ASUS", name: "ROG STRIX B650-A GAMING WIFI", detail: null },
  { kind: "disk", brand: "Samsung", name: "Samsung SSD 990 PRO 2TB", detail: "2 TB · NVMe" },
  { kind: "os", brand: "Microsoft", name: "Windows 11 Pro", detail: "24H2 · build 26100.2605" },
];

export const specs = {
  read: (): Promise<Part[]> => (isTauri() ? call<Part[]>("pc_specs") : Promise.resolve(SAMPLE_SPECS)),
  copy: (text: string) => (isTauri() ? call<void>("copy_text", { text }) : navigator.clipboard.writeText(text)),
};

/** The name as written on the box, with its maker in front once: "AMD Ryzen 5 5600X 6-Core Processor (6 cores · 12 threads)". */
export function partText(p: Part): string {
  const name = p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? `${p.brand} ${p.name}` : p.name;
  return p.detail ? `${name} (${p.detail})` : name;
}

const KIND_NAME: Record<PartKind, string> = { cpu: "CPU", gpu: "GPU", ram: "RAM", board: "Motherboard", pc: "PC", disk: "Drive", os: "Windows" };

/** Every part on its own line, ready to paste: "CPU: AMD Ryzen 5 5600X 6-Core Processor (6 cores · 12 threads)". */
export const allText = (parts: Part[]) => parts.map((p) => `${KIND_NAME[p.kind]}: ${partText(p)}`).join("\n");

/** Shorter for the widget: no maker in front (the chip shows it) and no "6-Core Processor" tail. */
export function shortName(p: Part): string {
  let n = p.name.replace(/\s+\d+-Core Processor$/i, "").replace(/\s+Processor$/i, "").replace(/\(R\)|\(TM\)|®|™/gi, "").replace(/\s*\(MS-\w+\)$/i, "").replace(/\s{2,}/g, " ").trim();
  if (p.brand && n.toLowerCase().startsWith(p.brand.toLowerCase() + " ")) n = n.slice(p.brand.length + 1);
  return n || p.name;
}
