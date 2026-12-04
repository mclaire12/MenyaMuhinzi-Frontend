/**
 * End-of-speech detection for spoken answers on the phone simulator (no Send button).
 *
 * Fed with the microphone loudness (RMS, 0..1) every few milliseconds, it learns the
 * background level, notices when the farmer starts talking, and decides the answer is
 * complete after a stretch of silence. Pure logic, so it can be tested without a microphone.
 */
export type SpeechEndOptions = {
  /** Silence after speech that ends the answer. */
  endSilenceMs: number;
  /** Longest answer accepted. */
  maxMs: number;
  /** Silence before any speech after which nothing was said. */
  noSpeechMs: number;
};

export type SpeechEndState = "waiting" | "speaking" | "pause" | "done" | "no-speech";

/** Loud enough for this long counts as speech (ignores clicks and short noises). */
const SPEECH_START_MS = 180;
/** Background level is learned from the first part of the listening window. */
const CALIBRATION_MS = 300;
const MIN_THRESHOLD = 0.012;
/** Normal speech is louder than this even with noise suppression and gain control on. */
const MAX_THRESHOLD = 0.05;

export class SpeechEndDetector {
  private elapsed = 0;
  private loudMs = 0;
  private silentMs = 0;
  private heard = false;
  private floor = 0;
  private floorSamples = 0;
  private finished: SpeechEndState | null = null;

  constructor(private readonly options: SpeechEndOptions) {}

  /** Speech has been heard (the answer has started). */
  get hasSpeech(): boolean {
    return this.heard;
  }

  private get threshold(): number {
    // Capped so a farmer who answers at once (while the background is still being learned)
    // is not taken for background noise.
    return Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, this.floor * 3));
  }

  /** Adds one loudness sample covering `ms` milliseconds and returns the new state. */
  push(rms: number, ms: number): SpeechEndState {
    if (this.finished) return this.finished;
    this.elapsed += ms;

    if (!this.heard && this.elapsed <= CALIBRATION_MS) {
      this.floorSamples += 1;
      this.floor += (rms - this.floor) / this.floorSamples;
    }

    const loud = rms >= (this.heard ? this.threshold * 0.8 : this.threshold);
    if (loud) {
      this.loudMs += ms;
      this.silentMs = 0;
      if (!this.heard && this.loudMs >= SPEECH_START_MS) this.heard = true;
    } else {
      this.silentMs += ms;
      if (!this.heard) this.loudMs = 0;
    }

    if (this.heard && this.silentMs >= this.options.endSilenceMs) return this.finish("done");
    if (this.elapsed >= this.options.maxMs) return this.finish(this.heard ? "done" : "no-speech");
    if (!this.heard && this.elapsed >= this.options.noSpeechMs) return this.finish("no-speech");
    if (!this.heard) return "waiting";
    return loud ? "speaking" : "pause";
  }

  private finish(state: "done" | "no-speech"): SpeechEndState {
    this.finished = state;
    return state;
  }
}

/** Root-mean-square loudness of one block of microphone samples (-1..1). */
export function rmsOf(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}
