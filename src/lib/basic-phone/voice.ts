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

export function recordingSupported() {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== "undefined"
  );
}

/** Microphone permission is requested here, only when the tester starts a recording. */
export async function startRecording(): Promise<ActiveRecording> {
  if (!recordingSupported()) throw new VoiceError("unsupported");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
  const recorder = new MediaRecorder(stream);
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
