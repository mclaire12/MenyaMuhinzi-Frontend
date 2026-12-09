import { rmsOf, SpeechEndDetector } from "@/lib/basic-phone/speech-end";

export type VoiceErrorKind = "unsupported" | "denied" | "no_device" | "failed";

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

/**
 * Browsers record WebM/Opus, which speech AI services do not all accept. Decode the
 * recording and re-encode it as 16 kHz mono 16-bit WAV, returned as base64.
 */
export async function recordingToWavBase64(
  recording: Recording,
): Promise<{ base64: string; mimeType: "audio/wav" }> {
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioCtx();
  try {
    const decoded = await context.decodeAudioData(await recording.blob.arrayBuffer());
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
    const samples = (await offline.startRendering()).getChannelData(0);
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
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { base64: btoa(binary), mimeType: "audio/wav" };
  } finally {
    void context.close();
  }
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
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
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

async function openMicrophone(): Promise<MediaStream> {
  if (!canRequestMicrophone() || !mediaRecorderUsable()) throw new VoiceError("unsupported");
  try {
    return await getUserMediaStream();
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    throw new VoiceError(
      name === "NotAllowedError" || name === "SecurityError"
        ? "denied"
        : name === "NotFoundError"
          ? "no_device"
          : "failed",
    );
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
  const recorder = createMediaRecorder(stream);
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.start();
  const release = () => stream.getTracks().forEach((track) => track.stop());
  return {
    startedAt,
    stop: () =>
      new Promise<Recording>((resolve, reject) => {
        recorder.onstop = () => {
          release();
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          if (!blob.size) {
            reject(new VoiceError("failed"));
            return;
          }
          resolve({
            blob,
            url: URL.createObjectURL(blob),
            seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
            mimeType: blob.type,
          });
        };
        recorder.stop();
      }),
    cancel: () => {
      recorder.onstop = release;
      if (recorder.state !== "inactive") recorder.stop();
      else release();
    },
  };
}
