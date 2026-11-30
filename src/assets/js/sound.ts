const cues = {
  open: { file: "panel-open", priority: 2, volume: 1, offset: 0 },
  close: { file: "panel-close", priority: 2, volume: 1, offset: 0 },
  lighton: { file: "scheme-light", priority: 3, volume: 0.45, offset: 0.13 },
  lightoff: { file: "scheme-dark", priority: 3, volume: 0.45, offset: 0.11 },
  confirm: { file: "feedback-confirm", priority: 1, volume: 1, offset: 0 },
  click: { file: "click", priority: 0, volume: 0.4, offset: 0 },
} as const;

export type Sound = keyof typeof cues;
export type PlaySound = (name: Sound) => void;

const names = Object.keys(cues) as Sound[];
const preference = "mochi.sound-muted";
const release = 0.008;
export const soundConfirmationWindow = 300;

function readMuted() {
  try {
    return localStorage.getItem(preference) === "1";
  } catch {
    return undefined;
  }
}

type Voice = {
  name: Sound;
  source: AudioBufferSourceNode;
  gain: GainNode;
  start: number;
  end: number;
};

function setupPlayer() {
  const root = document.documentElement;
  let muted = readMuted() ?? false;
  let hasUnsavedPreference = false;
  let webAudio = typeof window.AudioContext === "function";
  let context: AudioContext | undefined;
  let output: GainNode | undefined;
  let resuming = false;
  let voice: Voice | undefined;
  let quietUntil = 0;
  let activeMedia: { name: Sound; audio: HTMLAudioElement } | undefined;
  const downloads = new Map<Sound, Promise<ArrayBuffer | undefined>>();
  const buffers = new Map<Sound, AudioBuffer>();
  const media = new Map<Sound, HTMLAudioElement>();

  const enabled = () => root.dataset.soundEnabled === "true" && !muted;
  const url = (name: Sound) => `${root.dataset.soundBase}/${cues[name].file}.mp3`;

  function preload() {
    if (!enabled()) return;
    if (webAudio) {
      if (downloads.size) return;
      for (const name of names) {
        downloads.set(
          name,
          fetch(url(name))
            .then((response) => (response.ok ? response.arrayBuffer() : undefined))
            .catch(() => undefined),
        );
      }
      try {
        const audio = new AudioContext();
        output = audio.createGain();
        output.connect(audio.destination);
        context = audio;
        for (const [name, download] of downloads) {
          void download
            .then(async (bytes) => {
              if (bytes) buffers.set(name, await audio.decodeAudioData(bytes));
            })
            .catch(() => {});
        }
        return;
      } catch {
        webAudio = false;
      }
    }
    if (!media.size) {
      for (const name of names) {
        const audio = new Audio();
        audio.preload = "auto";
        audio.src = url(name);
        media.set(name, audio);
      }
    }
  }

  function prepare() {
    if (enabled() && !document.hidden && context && context.state !== "running" && !resuming) {
      resuming = true;
      void context
        .resume()
        .catch(() => {})
        .finally(() => {
          resuming = false;
        });
    }
  }

  function stop() {
    if (output && context) {
      output.gain.cancelScheduledValues(context.currentTime);
      output.gain.setValueAtTime(0, context.currentTime);
    }
    voice?.source.stop();
    voice = undefined;
    activeMedia?.audio.pause();
    activeMedia = undefined;
  }

  function setMuted(value: boolean) {
    muted = value;
    if (value) stop();
    else preload();
  }

  function syncMuted() {
    if (hasUnsavedPreference) return;
    const saved = readMuted();
    if (saved !== undefined && saved !== muted) setMuted(saved);
  }

  function playWeb(name: Sound) {
    const buffer = buffers.get(name);
    const cue = cues[name];
    if (!buffer || !output || context?.state !== "running" || cue.offset >= buffer.duration) return;
    const now = context.currentTime;
    if (voice && voice.end > now) {
      if (voice.name === name || cues[voice.name].priority > cue.priority) return;
      if (voice.start > now) voice.source.stop(now);
      else {
        quietUntil = Math.min(voice.end, now + release);
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(cues[voice.name].volume, now);
        voice.gain.gain.linearRampToValueAtTime(0, quietUntil);
        voice.source.stop(quietUntil);
      }
    }

    const source = context.createBufferSource();
    const gain = context.createGain();
    const start = Math.max(now, quietUntil);
    const end = start + buffer.duration - cue.offset;
    source.buffer = buffer;
    source.connect(gain).connect(output);
    output.gain.setValueAtTime(1, start);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(cue.volume, Math.min(start + 0.003, end));
    voice = { name, source, gain, start, end };
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (voice?.source === source) voice = undefined;
    };
    source.start(start, cue.offset);
  }

  function playMedia(name: Sound) {
    const audio = media.get(name);
    const cue = cues[name];
    if (!audio || audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
    if (activeMedia && !activeMedia.audio.paused) {
      if (activeMedia.name === name || cues[activeMedia.name].priority > cue.priority) return;
      activeMedia.audio.pause();
    }
    const attempt = { name, audio };
    activeMedia = attempt;
    audio.volume = cue.volume;
    audio.currentTime = cue.offset;
    const timeout = window.setTimeout(() => {
      if (activeMedia !== attempt) return;
      audio.pause();
      activeMedia = undefined;
    }, 80);
    void audio
      .play()
      .catch(() => {
        if (activeMedia === attempt) activeMedia = undefined;
      })
      .finally(() => window.clearTimeout(timeout));
  }

  for (const type of ["pointerup", "keydown", "click"]) {
    document.addEventListener(
      type,
      (event) => {
        if (event.isTrusted) prepare();
      },
      true,
    );
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  });
  window.addEventListener("pagehide", stop);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) syncMuted();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === preference || event.key === null) syncMuted();
  });
  preload();

  return {
    play: (name: Sound) => {
      if (!enabled() || document.hidden) return;
      if (webAudio) playWeb(name);
      else playMedia(name);
    },
    get muted() {
      return muted;
    },
    setMuted(value: boolean) {
      setMuted(value);
      try {
        if (value) localStorage.setItem(preference, "1");
        else localStorage.removeItem(preference);
        hasUnsavedPreference = false;
      } catch {
        hasUnsavedPreference = true;
      }
      if (!value) prepare();
    },
  };
}

let player: ReturnType<typeof setupPlayer> | undefined;
export function createSoundPlayer(): PlaySound {
  return (player ??= setupPlayer()).play;
}

export function soundConfirmation(event: Event) {
  const started = performance.now();
  return () => {
    if (event.isTrusted && performance.now() - started < soundConfirmationWindow)
      createSoundPlayer()("confirm");
  };
}

export function isSoundMuted() {
  return (player ??= setupPlayer()).muted;
}

export function setSoundMuted(muted: boolean) {
  (player ??= setupPlayer()).setMuted(muted);
}
