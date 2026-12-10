import { Mic, Square, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { MAX_RECORDING_SECONDS, recordingSupported, startRecording, VoiceError, type ActiveRecording, type Recording } from "@/lib/basic-phone/voice";

const voiceErrors: Record<VoiceError["kind"], string> = {
  unsupported: "Iyi mudasobwa ntishobora gufata amajwi. Andika ikibazo hasi.",
  denied: "Wanze ko mikoro ikoreshwa. Yemerere mu igenamiterere rya mudasobwa, cyangwa wandike hasi.",
  no_device: "Nta mikoro ibonetse. Andika ikibazo hasi.",
  failed: "Gufata amajwi byanze. Ongera ugerageze cyangwa wandike.",
  too_short: "Vuga birebireho ( nibura amasegonda 1 ), hanyuma uhagarike.",
};

type Props = {
  title: string;
  prompt: string;
  samples?: string[];
  busy: boolean;
  submitLabel: string;
  onSubmit: (text: string, recording: Recording | null) => void;
  /** Called when the tester starts recording, types or picks a sample (pauses silence timers). */
  onActivity?: (() => void) | undefined;
  placeholder?: string | undefined;
  /**
   * Send the recording itself (the service transcribes it). With this set, stopping a
   * recording sends it straight away, like speaking on a phone call; typing stays optional.
   */
  onSendVoice?: ((recording: Recording) => void) | undefined;
  /** When false, stopping a recording only saves it; the farmer taps Ohereza (smartphone Umva tab). */
  autoSendOnStop?: boolean;
  variant?: "simulator" | "farmer";
};

/** Records the farmer's voice with the browser microphone; the tester types what was said (mock transcription). */
export function VoicePanel({
  title,
  prompt,
  samples = [],
  busy,
  submitLabel,
  onSubmit,
  onActivity,
  placeholder,
  onSendVoice,
  autoSendOnStop = true,
  variant = "simulator",
}: Props) {
  const [micHint, setMicHint] = useState("");
  const [active, setActive] = useState<ActiveRecording | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [starting, setStarting] = useState(false);
  const activeRef = useRef<ActiveRecording | null>(null);

  const stop = useCallback(async () => {
    const current = activeRef.current;
    if (!current) return;
    activeRef.current = null;
    setActive(null);
    try {
      const finished = await current.stop();
      setRecording(finished);
      if (onSendVoice && autoSendOnStop) onSendVoice(finished);
    } catch {
      setError(voiceErrors.failed);
    }
  }, [autoSendOnStop, onSendVoice]);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const elapsed = Math.round((Date.now() - active.startedAt) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_RECORDING_SECONDS) void stop();
    }, 250);
    return () => clearInterval(timer);
  }, [active, stop]);

  useEffect(() => () => { activeRef.current?.cancel(); }, []);

  async function start() {
    onActivity?.();
    setError("");
    setStarting(true);
    try {
      const next = await startRecording();
      activeRef.current = next;
      setActive(next);
      setSeconds(0);
      setRecording(null);
    } catch (problem) {
      const kind = problem instanceof VoiceError ? problem.kind : "failed";
      setError(voiceErrors[kind]);
      if (kind === "unsupported" && typeof window !== "undefined" && !window.isSecureContext) {
        setMicHint("Mikoro ntishobora gukora kuri HTTP. Fungura urubuga ukoresheje https://.");
      }
    } finally {
      setStarting(false);
    }
  }

  function discard() {
    if (recording) URL.revokeObjectURL(recording.url);
    setRecording(null);
    setSeconds(0);
  }

  const readyToSend = !!text.trim() || !!recording;
  const farmerMic = variant === "farmer";
  const blockMicButton =
    farmerMic ? starting || busy : starting || busy || !recordingSupported();

  return (
    <section className="voice-panel" aria-label={title}>
      <h3>{title}</h3>
      <p className="sim-note">{prompt}</p>
      <div className="voice-row">
        {active ? (
          <Button type="button" variant="destructive" onClick={() => void stop()}><Square aria-hidden />Hagarika gufata ({seconds}s)</Button>
        ) : (
          <Button type="button" onClick={() => void start()} disabled={blockMicButton}><Mic aria-hidden />{starting ? "Turasaba mikoro…" : recording ? "Ongera uvuge" : farmerMic || onSendVoice ? "Vuga (kanda, uvuge, uhagarike)" : "Tangira gufata amajwi"}</Button>
        )}
        {active && <span className="rec-dot" aria-live="polite">Birafata amajwi…</span>}
        {!farmerMic && !recordingSupported() && (
          <span className="sim-note">Gufata amajwi ntibishoboka hano.</span>
        )}
        {farmerMic && typeof window !== "undefined" && !window.isSecureContext && (
          <span className="sim-note">
            Mikoro ntishobora kuri HTTP nka http://192.168.x.x — porogaramu isaba «secure context». Koresha
            http://localhost:3000 cyangwa HTTPS (tuzasobanura mu mahugurwa).
          </span>
        )}
      </div>
      {recording && (
        <div className="voice-row">
          <audio controls preload="auto" src={recording.url} aria-label="Umva ijwi wafashe" />
          <span className="sim-note">{recording.seconds}s</span>
          {onSendVoice ? (
            <Button type="button" size="sm" onClick={() => onSendVoice(recording)} disabled={busy}>Ohereza ijwi nanone</Button>
          ) : (
            <Button type="button" variant="ghost" size="sm" onClick={discard}><Trash2 aria-hidden />Siba</Button>
          )}
        </div>
      )}
      {error && <p className="voice-error" role="alert">{error}</p>}
      {micHint && !error && <p className="sim-note">{micHint}</p>}
      <label className="voice-transcript">
        <span>
          {variant === "farmer"
            ? "Cyangwa wandike ikibazo (hitamo kimwe)"
            : onSendVoice
              ? "Cyangwa wandike (igerageza)"
              : <>Ibyo umuhinzi yavuze (andika cyangwa ukosore) · <em>mock transcription, nta ASR nyayo</em></>}
        </span>
        <textarea rows={2} value={text} onChange={(event) => { onActivity?.(); setText(event.target.value); }} placeholder={placeholder ?? "Andika ikibazo cyangwa igisubizo…"} />
      </label>
      {samples.length > 0 && (
        <div className="voice-samples" aria-label="Ingero z'ibibazo">
          {samples.map((sample) => <button key={sample} type="button" onClick={() => { onActivity?.(); setText(sample); }}>{sample}</button>)}
        </div>
      )}
      {!farmerMic && !text.trim() && recording && !onSendVoice && (
        <p className="sim-note">Andika ibyo umuhinzi yavuze mbere yo kohereza.</p>
      )}
      {farmerMic && recording && !text.trim() && (
        <p className="sim-note">Wumve ijwi wafashe, hanyuma kanda &quot;{submitLabel}&quot;.</p>
      )}
      <Button
        type="button"
        onClick={() => onSubmit(text, recording)}
        disabled={busy || !readyToSend || !!active}
      >
        {busy ? "Biri gutunganywa…" : submitLabel}
      </Button>
    </section>
  );
}
