import { rmsOf, SpeechEndDetector } from "@/lib/basic-phone/speech-end";

export type VoiceErrorKind = "unsupported" | "denied" | "no_device" | "failed" | "too_short";

export class VoiceError extends Error {
  kind: VoiceErrorKind;
  constructor(kind: VoiceErrorKind) {
    super(kind);
    this.kind = kind;
  }
}

export type Recording = { url: string; blob: Blob; seconds: number; mimeType: string };
export type ActiveRecording = {
  stop: () => Promise<Recording>;
  cancel: () => void;
  startedAt: number;
};

export const MAX_RECORDING_SECONDS = 60;
const MIN_RECORDING_MS = 450;

function pcmToWavBuffer(samples: Float32Array, rate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) =>
    [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) =>
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true),
  );
  return buffer;
}

async function decodeToMono16k(blob: Blob): Promise<Float32Array> {
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioCtx();
  try {
    if (context.state === "suspended") await context.resume().catch(() => undefined);
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const rate = 16000;
    const offline = new OfflineAudioContext(
      1,
      Math.max(1, Math.ceil(decoded.duration * rate)),
      rate,
    );
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    return (await offline.startRendering()).getChannelData(0);
  } finally {
    void context.close();
  }
}

/** 16 kHz mono WAV blob — plays in every mobile browser preview and suits STT upload. */
export async function blobToWavBlob(blob: Blob): Promise<Blob> {
  const samples = await decodeToMono16k(blob);
  if (!samples.length) throw new VoiceError("failed");
  return new Blob([pcmToWavBuffer(samples, 16000)], { type: "audio/wav" });
}

/**
 * Browsers record WebM/Opus or MP4, which speech AI services do not all accept. Decode the
 * recording and re-encode it as 16 kHz mono 16-bit WAV, returned as base64.
 */
export async function recordingToWavBase64(
  recording: Recording,
): Promise<{ base64: string; mimeType: "audio/wav" }> {
  const wav = await blobToWavBlob(recording.blob);
  const bytes = new Uint8Array(await wav.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { base64: btoa(binary), mimeType: "audio/wav" };
}

/** WAV preview URL so farmers hear what was recorded (WebM preview is silent on many phones). */
export async function withPlayablePreview(
  blob: Blob,
  mimeType: string,
  seconds: number,
): Promise<Recording> {
  const wav = await blobToWavBlob(blob);
  return {
    blob,
    mimeType,
    url: URL.createObjectURL(wav),
    seconds,
  };
}

function mediaRecorderUsable() {
  return typeof MediaRecorder !== "undefined";
}

function canRequestMicrophone() {
  if (typeof window === "undefined" || !window.isSecureContext) return false;
  if (navigator.mediaDevices?.getUserMedia) return true;
  const legacy = navigator as Navigator & {
    getUserMedia?: typeof navigator.mediaDevices.getUserMedia;
    webkitGetUserMedia?: typeof navigator.mediaDevices.getUserMedia;
  };
  return !!(legacy.getUserMedia || legacy.webkitGetUserMedia);
}

export function recordingSupported() {
  return canRequestMicrophone() && mediaRecorderUsable();
}

function recorderMimeType(): string | undefined {
  if (!mediaRecorderUsable()) return undefined;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const apple = /iPhone|iPad|iPod/i.test(ua) || /Safari/i.test(ua) && !/Chrome|Chromium|CriOS/i.test(ua);
  const candidates = apple
    ? ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
    : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return undefined;
}

function createMediaRecorder(stream: MediaStream) {
  const mimeType = recorderMimeType();
  try {
    return mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  } catch {
    return new MediaRecorder(stream);
  }
}

const RECORD_SLICE_MS = 250;

function assertLiveAudioTrack(stream: MediaStream) {
  const track = stream.getAudioTracks()[0];
  if (!track) throw new VoiceError("no_device");
  track.enabled = true;
  if (track.readyState === "ended") throw new VoiceError("failed");
}

/** Flush MediaRecorder chunks reliably before building the playback blob. */
function finalizeRecorder(recorder: MediaRecorder, chunks: Blob[]): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (recorder.state === "inactive") {
      const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || "audio/webm" });
      if (blob.size) resolve(blob);
      else reject(new VoiceError("failed"));
      return;
    }
    recorder.onstop = () => {
      // Final dataavailable can land after onstop on Safari — wait one tick before sizing the blob.
      queueMicrotask(() => {
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || "audio/webm" });
        if (blob.size) resolve(blob);
        else reject(new VoiceError("failed"));
      });
    };
    recorder.onerror = () => reject(new VoiceError("failed"));
    try {
      if (recorder.state === "recording") recorder.requestData();
    } catch {
      // Some browsers omit requestData; stop() still emits a final chunk when timeslices are used.
    }
    recorder.stop();
  });
}

async function getUserMediaStream(): Promise<MediaStream> {
  const constraints: MediaStreamConstraints = {
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  };
  if (navigator.mediaDevices?.getUserMedia) {
    return navigator.mediaDevices.getUserMedia(constraints);
  }
  const legacy = navigator as Navigator & {
    getUserMedia?: (
      c: MediaStreamConstraints,
      ok: (s: MediaStream) => void,
      err: (e: unknown) => void,
    ) => void;
    webkitGetUserMedia?: (
      c: MediaStreamConstraints,
      ok: (s: MediaStream) => void,
      err: (e: unknown) => void,
    ) => void;
  };
  const fn = legacy.getUserMedia ?? legacy.webkitGetUserMedia;
  if (!fn) throw new VoiceError("unsupported");
  return new Promise((resolve, reject) => fn.call(navigator, constraints, resolve, reject));
}

function mapMediaError(error: unknown): VoiceError {
  const name = error instanceof DOMException ? error.name : "";
  return new VoiceError(
    name === "NotAllowedError" || name === "SecurityError"
      ? "denied"
      : name === "NotFoundError" || name === "DevicesNotFoundError"
        ? "no_device"
        : "failed",
  );
}

async function openMicrophone(): Promise<MediaStream> {
  if (!canRequestMicrophone() || !mediaRecorderUsable()) throw new VoiceError("unsupported");
  try {
    return await getUserMediaStream();
  } catch (first) {
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        return await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      throw first;
    } catch (second) {
      throw mapMediaError(second);
    }
  }
}

export type ListenState = "waiting" | "speaking" | "pause";
export type Listening = {
  /** The spoken answer, or null when the farmer said nothing before the no-speech limit. */
  result: Promise<Recording | null>;
  /** Stop listening and drop the audio (e.g. a key was pressed). */
  cancel: () => void;
};

/**
 * Listens like a phone call: records from the microphone, notices when the farmer starts
 * talking and finishes the answer by itself after a short silence — no Send button.
 */
export async function listenForSpeech(options: {
  endSilenceMs: number;
  maxSeconds: number;
  noSpeechSec: number;
  onState?: (state: ListenState, level: number) => void;
}): Promise<Listening> {
  const stream = await openMicrophone();
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioCtx();
  // Listening starts by itself after a prompt (no click), so the browser may create the
  // context paused; a paused analyser reads silence and the farmer is never "heard".
  if (context.state === "suspended") await context.resume().catch(() => undefined);
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const detector = new SpeechEndDetector({
    endSilenceMs: options.endSilenceMs,
    maxMs: options.maxSeconds * 1000,
    noSpeechMs: options.noSpeechSec * 1000,
  });
  const recorder = createMediaRecorder(stream);
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.start(250);

  let timer: ReturnType<typeof setInterval> | null = null;
  let settled = false;
  let resolveResult: (value: Recording | null) => void = () => undefined;
  const result = new Promise<Recording | null>((resolve) => {
    resolveResult = resolve;
  });
  const release = () => {
    if (timer) clearInterval(timer);
    timer = null;
    stream.getTracks().forEach((track) => track.stop());
    void context.close().catch(() => undefined);
  };
  const finish = (keep: boolean) => {
    if (settled) return;
    settled = true;
    if (timer) clearInterval(timer);
    timer = null;
    if (recorder.state === "inactive") {
      release();
      resolveResult(null);
      return;
    }
    recorder.onstop = () => {
      release();
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      resolveResult(
        keep && blob.size
          ? {
              blob,
              url: URL.createObjectURL(blob),
              seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
              mimeType: blob.type,
            }
          : null,
      );
    };
    recorder.stop();
  };

  const FRAME_MS = 50;
  timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const level = rmsOf(samples);
    const state = detector.push(level, FRAME_MS);
    if (state === "done") finish(true);
    else if (state === "no-speech") finish(false);
    else options.onState?.(state, level);
  }, FRAME_MS);

  return { result, cancel: () => finish(false) };
}

/** Microphone permission is requested here, only when the tester starts a recording. */
export async function startRecording(): Promise<ActiveRecording> {
  const stream = await openMicrophone();
  assertLiveAudioTrack(stream);
  const recorder = createMediaRecorder(stream);
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  recorder.ondataavailable = (event) => {
    if (event.data?.size) chunks.push(event.data);
  };
  // Timesliced recording: without this, many browsers emit no data until stop and sometimes ship an empty blob.
  recorder.start(RECORD_SLICE_MS);
  const release = () => stream.getTracks().forEach((track) => track.stop());
  return {
    startedAt,
    stop: () => {
      if (Date.now() - startedAt < MIN_RECORDING_MS) {
        release();
        recorder.state !== "inactive" && recorder.stop();
        return Promise.reject(new VoiceError("too_short"));
      }
      return finalizeRecorder(recorder, chunks)
        .then(async (blob) => {
          release();
          const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
          const mimeType = blob.type || recorder.mimeType || "audio/webm";
          try {
            return await withPlayablePreview(blob, mimeType, seconds);
          } catch {
            return {
              blob,
              url: URL.createObjectURL(blob),
              seconds,
              mimeType,
            };
          }
        })
        .catch((error) => {
          release();
          throw error instanceof VoiceError ? error : new VoiceError("failed");
        });
    },
    cancel: () => {
      recorder.onstop = release;
      if (recorder.state !== "inactive") recorder.stop();
      else release();
    },
  };
}
