// The studio window: the real state (useStudio) and updates, shown in the navigation-first shell.
import { useStudio } from "../ui/useStudio";
import { useUpdate } from "../ui/useUpdate";
import { Shell } from "./Shell";

export default function StudioApp() {
  const s = useStudio();
  const up = useUpdate();
  return <Shell s={s} up={up} />;
}
