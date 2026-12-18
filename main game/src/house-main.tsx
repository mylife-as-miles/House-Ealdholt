import type { LegacyScreenHandle } from "./legacy/legacy-handle";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_MENU_AUDIO_PREFERENCES } from "../../shared/menu/audio";
import { AethelgardPreview } from "./legacy/aethelgard/AethelgardPreview";
import { desktopReleaseVillage } from "./legacy/release-village";
import { useMenuAudio } from "./useMenuAudio";
import { applyMenuTheme } from "./theme";
import "./styles.css";
import "./house.css";

const audioPreferences = import.meta.env.HOUSE_NO_TRACKS
  ? { ...DEFAULT_MENU_AUDIO_PREFERENCES, music: false }
  : DEFAULT_MENU_AUDIO_PREFERENCES;
const quality = { preset: "medium", renderScale: 100, frameLimit: 60 } as const;
function House() {
  const [paused, setPaused] = useState(false);
  const screen = React.useRef<LegacyScreenHandle>(null);
  React.useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
      const direction = ({ArrowLeft:"left", ArrowRight:"right", ArrowUp:"up", ArrowDown:"down"} as const)[event.key as "ArrowLeft"|"ArrowRight"|"ArrowUp"|"ArrowDown"];
      if (direction) screen.current?.move(direction);
      else if (event.key === "Escape") {
        if (!screen.current?.cancel()) document.querySelector<HTMLButtonElement>("[data-ealdholt-pause]")?.click();
      } else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) screen.current?.activate();
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, []);
  const audio = useMenuAudio(audioPreferences, paused);
  if (!desktopReleaseVillage) return <main className="house-missing"><h1>House Ealdholt</h1><p>The verified village assets are missing. Follow the setup instructions and build the project again.</p></main>;
  return <AethelgardPreview ref={screen} active reducedMotion={false} quality={quality} mode="inherited"
    modelBaseUrl={desktopReleaseVillage.urls.base} environmentAudioOutput={audio.effectsOutput}
    onAudioSuspensionChange={setPaused} onBack={() => {}} onPlay={() => {}} />;
}
applyMenuTheme();
createRoot(document.getElementById("root")!).render(<House />);
