export type Sound = "click" | "open" | "close" | "lighton" | "lightoff" | "pop_clean";
export type PlaySound = (name: Sound) => void;

export function createSoundPlayer() {
  const root = document.documentElement;
  const sounds = new Map<Sound, HTMLAudioElement>();

  function playSound(name: Sound) {
    if (root.dataset.soundEnabled !== "true") return;
    let sound = sounds.get(name);
    if (!sound) {
      sound = new Audio(`${root.dataset.soundBase}/${name}.mp3`);
      sound.preload = "none";
      sounds.set(name, sound);
    }
    sound.currentTime = 0;
    void sound.play().catch(() => {});
  }
  return playSound;
}
