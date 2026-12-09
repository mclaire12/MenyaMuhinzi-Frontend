import { synthesizeSpeech } from "@/lib/basic-phone/simulator-api";

/**
 * Mock IVR audio. A timer stands in for the telecom media stream; when an approved
 * recording URL exists it is played instead. Speech uses the browser voice only as a
 * clearly labelled testing aid, never as production text-to-speech.
 */
export type PlaybackOptions = {
  duration: number;
  startAt: number;
  speed: number;
  url: string | null;
  onTick: (position: number) => void;
  onEnd: () => void;
  /** Called when a WAV URL fails and timed subtitle playback takes over. */
  onMediaFallback?: () => void;
  /** Real media duration once metadata is available. */
  onDuration?: (seconds: number) => void;
};

export class AudioPlayback {
  private position: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private element: HTMLAudioElement | null = null;
  private options: PlaybackOptions;
  private destroyed = false;

  constructor(options: PlaybackOptions) {
    this.options = options;
    this.position = Math.min(options.startAt, options.duration);
    if (options.url && typeof Audio !== "undefined") {
      // Stored keys ("media/audio/x.wav") are relative to the site root, not the current page.
      const url =
        /^(https?:)?\/\//i.test(options.url) || options.url.startsWith("/")
          ? options.url
          : `/${options.url}`;
      this.element = new Audio(url);
      this.element.currentTime = this.position;
      this.element.onloadedmetadata = () => {
        const mediaDuration = this.element?.duration;
        if (mediaDuration && Number.isFinite(mediaDuration) && mediaDuration > 0) {
          this.options = { ...this.options, duration: mediaDuration };
          options.onDuration?.(mediaDuration);
        }
      };
      this.element.ontimeupdate = () => {
        this.position = this.element?.currentTime ?? this.position;
        options.onTick(this.position);
      };
      this.element.onended = () => options.onEnd();
      // Missing demo WAV → fall back to timed subtitle playback.
      this.element.onerror = () => {
        if (this.destroyed) return;
        this.element = null;
        this.options.onMediaFallback?.();
        this.playTimer();
      };
    }
  }

  private playTimer() {
    if (this.timer || this.destroyed) return;
    this.timer = setInterval(() => {
      this.position = Math.min(this.options.duration, this.position + 0.25 * this.options.speed);
      this.options.onTick(this.position);
      if (this.position >= this.options.duration) {
        this.pause();
        this.options.onEnd();
      }
    }, 250);
  }

  get current() {
    return this.position;
  }

  get playing() {
    return this.element ? !this.element.paused : this.timer !== null;
  }

  play() {
    if (this.element) {
      void this.element.play().catch(() => {
        // A rejected play() after destroy() (or a file that already fell back) changes nothing.
        if (this.destroyed || !this.element) return;
        this.element = null;
        this.options.onMediaFallback?.();
        this.playTimer();
      });
      return;
    }
    this.playTimer();
  }

  pause() {
    if (this.element) {
      this.element.pause();
      return;
    }
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  seek(position: number) {
    this.position = Math.max(0, Math.min(this.options.duration, position));
    if (this.element) this.element.currentTime = this.position;
    this.options.onTick(this.position);
  }

  setSpeed(speed: number) {
    this.options = { ...this.options, speed };
  }

  destroy() {
    this.pause();
    this.destroyed = true;
    if (this.element) {
      this.element.ontimeupdate = null;
      this.element.onended = null;
      this.element.onerror = null;
      this.element.onloadedmetadata = null;
      this.element = null;
    }
  }
}

export const browserVoiceAvailable = () =>
  typeof window !== "undefined" && "speechSynthesis" in window;

export function speak(text: string, lang: "rw" | "en") {
  if (!browserVoiceAvailable()) return false;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang === "en" ? "en-US" : "rw-RW";
  utterance.rate = 0.95;
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking() {
  if (browserVoiceAvailable()) window.speechSynthesis.cancel();
}

export type SpeechHandle = {
  /** Stop speaking without running `onEnd` (e.g. the farmer pressed a key). */
  cancel: () => void;
  /** Stop speaking and continue as if the speech had finished. */
  skip: () => void;
};

const estimateMs = (text: string) => Math.max(1200, text.length * 65);

/**
 * Browser voice fallback: speaks `text` sentence by sentence and calls `onEnd` once the
 * whole prompt has been heard. Long utterances are split because some browsers stop after
 * ~15 s. A watchdog per sentence keeps the call moving if the browser never fires `end`.
 */
function browserSpeakThen(text: string, lang: "rw" | "en", onEnd: () => void): SpeechHandle {
  const chunks = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  let done = false;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (watchdog) clearTimeout(watchdog);
    watchdog = null;
  };
  const finish = () => {
    if (done) return;
    done = true;
    clear();
    onEnd();
  };
  const handle: SpeechHandle = {
    cancel: () => {
      done = true;
      clear();
      if (browserVoiceAvailable()) window.speechSynthesis.cancel();
    },
    skip: () => {
      const wasDone = done;
      done = true;
      clear();
      if (browserVoiceAvailable()) window.speechSynthesis.cancel();
      if (!wasDone) onEnd();
    },
  };
  if (!chunks.length) {
    watchdog = setTimeout(finish, 0);
    return handle;
  }
  if (!browserVoiceAvailable()) {
    watchdog = setTimeout(finish, estimateMs(text));
    return handle;
  }
  window.speechSynthesis.cancel();
  let index = 0;
  const next = () => {
    if (done) return;
    if (index >= chunks.length) {
      finish();
      return;
    }
    const chunk = chunks[index++]!;
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.lang = lang === "en" ? "en-US" : "rw-RW";
    utterance.rate = 0.95;
    utterance.onend = next;
    utterance.onerror = next;
    clear();
    watchdog = setTimeout(next, estimateMs(chunk) + 4000);
    window.speechSynthesis.speak(utterance);
  };
  next();
  return handle;
}

// ---- natural Kinyarwanda voice (Gemini, female) -----------------------------

const naturalCache = new Map<string, Promise<string>>();
let naturalOffUntil = 0;
let lastSource: "ai" | "browser" | null = null;

/** Which voice spoke last: the AI Kinyarwanda voice or the browser fallback. */
export const lastVoiceSource = () => lastSource;

function naturalUrl(text: string): Promise<string> {
  const key = text.trim();
  let pending = naturalCache.get(key);
  if (!pending) {
    pending = synthesizeSpeech(key).then(({ audioBase64, mimeType }) => {
      const bytes = Uint8Array.from(atob(audioBase64), (char) => char.charCodeAt(0));
      return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    });
    naturalCache.set(key, pending);
    pending.catch(() => naturalCache.delete(key));
  }
  return pending;
}

/** Starts generating the voice for `text` early so it plays without waiting. */
export function prefetchSpeech(text: string) {
  if (!text.trim() || Date.now() < naturalOffUntil) return;
  void naturalUrl(text).catch(() => undefined);
}

/**
 * Splits lesson text into the sentences the voice reads one by one. The web "Umva" player
 * and the basic-phone (IVR) call both use this, so a lesson is voiced with the same clips
 * (the service caches each sentence's voice) whichever way the farmer learns.
 */
export function lessonSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts : [text.trim()];
}

/**
 * Reads `text` sentence by sentence with the AI Kinyarwanda voice, exactly like the web
 * "Umva" player, and calls `onEnd` after the last sentence. Short sentences are voiced
 * quickly and reliably; a long block in one request is slow and often falls back to the
 * browser voice, which does not speak Kinyarwanda well.
 */
export function speakSentencesThen(
  text: string,
  lang: "rw" | "en",
  onEnd: () => void,
  /** Text that will be read next (e.g. the next lesson part): its first sentence is prepared early. */
  upcoming?: string,
): SpeechHandle {
  const sentences = lessonSentences(text).filter(Boolean);
  let index = 0;
  let done = false;
  let current: SpeechHandle | null = null;
  const finish = () => {
    if (done) return;
    done = true;
    onEnd();
  };
  const next = () => {
    if (done) return;
    const sentence = sentences[index];
    if (!sentence) {
      finish();
      return;
    }
    index += 1;
    const following = sentences[index] ?? (upcoming ? lessonSentences(upcoming)[0] : undefined);
    if (following) prefetchSpeech(following);
    current = speakThen(sentence, lang, next);
  };
  next();
  return {
    cancel: () => {
      done = true;
      current?.cancel();
    },
    skip: () => {
      const wasDone = done;
      done = true;
      current?.cancel();
      if (!wasDone) onEnd();
    },
  };
}

/**
 * Speaks `text` with the AI female Kinyarwanda voice and calls `onEnd` when it has been
 * heard. Falls back to the browser voice when the AI voice is unavailable (no key, error),
 * and stops retrying the AI voice for a minute after a failure.
 */
export function speakThen(text: string, lang: "rw" | "en", onEnd: () => void): SpeechHandle {
  let done = false;
  let audio: HTMLAudioElement | null = null;
  let fallback: SpeechHandle | null = null;
  const finish = () => {
    if (done) return;
    done = true;
    onEnd();
  };
  const fallBackToBrowser = () => {
    if (done || fallback) return;
    lastSource = "browser";
    fallback = browserSpeakThen(text, lang, finish);
  };
  const stopAll = () => {
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
    fallback?.cancel();
    if (browserVoiceAvailable()) window.speechSynthesis.cancel();
  };
  const handle: SpeechHandle = {
    cancel: () => {
      done = true;
      stopAll();
    },
    skip: () => {
      const wasDone = done;
      done = true;
      stopAll();
      if (!wasDone) onEnd();
    },
  };
  if (!text.trim()) {
    setTimeout(finish, 0);
    return handle;
  }
  if (Date.now() < naturalOffUntil || typeof Audio === "undefined") {
    fallBackToBrowser();
    return handle;
  }
  naturalUrl(text)
    .then((url) => {
      if (done) return;
      lastSource = "ai";
      audio = new Audio(url);
      audio.onended = finish;
      audio.onerror = fallBackToBrowser;
      void audio.play().catch(fallBackToBrowser);
    })
    .catch(() => {
      naturalOffUntil = Date.now() + 60_000;
      fallBackToBrowser();
    });
  return handle;
}
