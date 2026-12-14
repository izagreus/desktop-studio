// The example states the Notch & Island page can show (Prototype B's "Simulate a live activity"). Local demo only.
export const DEMOS = [
  { id: "idle", label: "Idle", icon: "clock" },
  { id: "music", label: "Music playing", icon: "mixer" },
  { id: "media", label: "Media controls", icon: "mixer" },
  { id: "volume", label: "Volume", icon: "mixer" },
  { id: "mic", label: "Microphone in use", icon: "activity" },
  { id: "camera", label: "Camera in use", icon: "monitor" },
  { id: "lang", label: "Keyboard language", icon: "keyboard" },
  { id: "caps", label: "Caps Lock", icon: "keyboard" },
  { id: "timer", label: "Timer", icon: "clock" },
  { id: "weather", label: "Weather", icon: "weather" },
] as const;
export type Demo = (typeof DEMOS)[number]["id"];
