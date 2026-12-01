import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PhoneFrame } from "@/components/basic-phone/phone-frame";
import { VoicePanel } from "@/components/basic-phone/voice-panel";
import { sampleQuestions, transcribe } from "@/lib/basic-phone/answers";
import {
  AudioPlayback,
  speakThen,
  stopSpeaking,
  type SpeechHandle,
} from "@/lib/basic-phone/audio";
import { IVR_CALLER_NAME } from "@/lib/basic-phone/ivr";
import { lessonSpeechText } from "@/lib/lesson-format";
import {
  clock,
  partAtTime,
  timeLessonParts,
  type LessonPlaybackPayload,
} from "@/lib/basic-phone/lesson-playback";
import type { Recording } from "@/lib/basic-phone/voice";
import { USSD_CODE, USSD_MAX_CHARS } from "@/lib/basic-phone/ussd";
import { simulateIvr, simulateUssd, type IvrSimulateResult } from "@/lib/basic-phone/simulator-api";
import { IvrLessonCall } from "@/components/basic-phone/ivr-lesson-call";
import { sessionErrorMessage } from "@/lib/api/session-api";

const SIM_KEY = "mm-phone-sim-v8";
const ASK_PROMPT_RW =
  "Baza ikibazo cyawe. Fata amajwi, uvuge ikibazo mu Kinyarwanda, hanyuma wohereze.";
/** Delay before the simulated MenyaMuhinzi call rings (demo pacing). */
const RING_DELAY_MS = 2500;
const RING_TIMEOUT_MS = 30_000;

type PendingLesson = { courseId: string; lessonId: string };

type SimState =
  | { mode: "home"; dial: string; message: string }
  | {
      mode: "ussd";
      telephonySessionId: string;
      message: string;
      continueSession: boolean;
      reply: string;
      phone: string;
      busy: boolean;
      steps: string[];
      /** Set when USSD ends by requesting an IVR lesson call. */
      pendingLesson?: PendingLesson;
    }
  | {
      /** In-lesson call after Akira: voice + keypad only (see IvrLessonCall). */
      mode: "call";
      phone: string;
      first: IvrSimulateResult;
      steps: string[];
    }
  | {
      mode: "ringing";
      phone: string;
      pendingLesson: PendingLesson;
      since: number;
      steps: string[];
    }
  | {
      mode: "ivr";
      telephonySessionId: string;
      message: string;
      continueSession: boolean;
      reply: string;
      phone: string;
      busy: boolean;
      steps: string[];
      awaitSpokenText?: boolean;
      pendingLesson?: PendingLesson;
      lessonPlayback?: LessonPlaybackPayload;
      listeningFinished?: boolean;
      /** Spoken ask/quiz reply from the API (played as voice). */
      voiceReply?: string;
      /** Bumps so the same Kinyarwanda prompt re-speaks on each 8. */
      voiceSpeakId?: number;
      /** Last farmer question text (from recording / transcript). */
      spokenQuestion?: string;
    };

type Saved = { phone: string | null; state: SimState };

const home = (message = ""): SimState => ({ mode: "home", dial: "", message });

function restore(phone: string | null): SimState {
  if (typeof window === "undefined") return home();
  try {
    const saved = JSON.parse(localStorage.getItem(SIM_KEY) ?? "") as Saved;
    if (saved.phone !== phone) return home();
    if (saved.state.mode === "ussd" || saved.state.mode === "ivr") {
      return { ...saved.state, busy: false, reply: "", listeningFinished: false };
    }
    if (saved.state.mode === "ringing") return saved.state;
    if (saved.state.mode === "call") return home("Ihamagara ryahagaze igihe page yongeraga gufunguka.");
    return saved.state;
  } catch {
    return home();
  }
}

export function clearPhoneSimulator() {
  if (typeof window !== "undefined") {
    localStorage.removeItem(SIM_KEY);
    window.speechSynthesis?.cancel();
  }
}

type Props = { phone: string | null; speed: number; voice: boolean };

/**
 * Demo phone: USSD menus (real API) → wait for incoming IVR call → answer with Akira,
 * then listen to course-creation voice with subtitle parts (not a text dump).
 */
export function PhoneSimulator({ phone, speed, voice }: Props) {
  const [sim, setSim] = useState<SimState>(() => restore(phone));
  const [now, setNow] = useState(() => Date.now());
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [useBrowserVoice, setUseBrowserVoice] = useState(false);
  const [mediaDuration, setMediaDuration] = useState<number | null>(null);
  const ringStarted = useRef(false);
  const player = useRef<AudioPlayback | null>(null);
  const speedRef = useRef(speed);
  const lastSpokenPart = useRef<string>("");
  /** The one voice prompt playing now; a new prompt always stops the previous one (no echo). */
  const speech = useRef<SpeechHandle | null>(null);
  const hush = () => {
    speech.current?.cancel();
    speech.current = null;
    stopSpeaking();
  };
  /** AI Kinyarwanda voice (Gemini, via the backend) with the browser voice as fallback. */
  const say = (text: string) => {
    hush();
    if (text.trim()) speech.current = speakThen(text, "rw", () => undefined);
  };
  useEffect(() => hush, []);

  const lessonPlayback = sim.mode === "ivr" ? sim.lessonPlayback : undefined;
  const duration = mediaDuration ?? lessonPlayback?.durationSeconds ?? 0;
  const timedParts = useMemo(
    () => (lessonPlayback ? timeLessonParts(lessonPlayback.parts, duration || lessonPlayback.durationSeconds) : []),
    [lessonPlayback, duration],
  );
  const currentPart = timedParts.length ? partAtTime(timedParts, position) : null;
  const pct = duration ? Math.min(100, (position / duration) * 100) : 0;

  useEffect(() => {
    localStorage.setItem(SIM_KEY, JSON.stringify({ phone, state: sim } satisfies Saved));
  }, [phone, sim]);

  useEffect(() => {
    speedRef.current = speed;
    player.current?.setSpeed(speed);
  }, [speed]);

  useEffect(() => {
    if (sim.mode === "ringing") {
      const timer = setInterval(() => setNow(Date.now()), 500);
      return () => clearInterval(timer);
    }
  }, [sim.mode]);

  // Menu prompts only — lesson WAV and ask/answer voiceReply handle their own speech.
  // Depends on the prompt itself, not on the whole state: typing a digit must not restart it.
  const menuPrompt =
    (sim.mode === "ussd" || sim.mode === "ivr") &&
    !sim.busy &&
    !(sim.mode === "ivr" && (sim.lessonPlayback || sim.voiceReply || sim.awaitSpokenText))
      ? sim.message
      : null;
  useEffect(() => {
    if (!voice || menuPrompt === null) return;
    say(menuPrompt.slice(0, 400));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuPrompt, voice]);

  // Ask prompt + AI answer always play as voice (Kinyarwanda demo TTS).
  useEffect(() => {
    if (sim.mode !== "ivr" || sim.busy) return;
    const reply = sim.voiceReply?.trim();
    if (!reply) return;
    // The same answer that is shown, spoken without formatting symbols.
    say(lessonSpeechText("", reply).slice(0, 1500));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sim.mode === "ivr" ? sim.voiceReply : null,
    sim.mode === "ivr" ? sim.voiceSpeakId : null,
    sim.mode === "ivr" ? sim.busy : null,
  ]);

  // After USSD requests a lesson call, ring after a short wait (demo: farmer waits for the call).
  useEffect(() => {
    if (sim.mode !== "ussd" || sim.continueSession || !sim.pendingLesson) {
      ringStarted.current = false;
      return;
    }
    if (ringStarted.current) return;
    ringStarted.current = true;
    const timer = setTimeout(() => {
      setSim({
        mode: "ringing",
        phone: sim.phone,
        pendingLesson: sim.pendingLesson!,
        since: Date.now(),
        steps: [...sim.steps, "📞"],
      });
    }, RING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [sim]);

  // Missed call if nobody answers.
  useEffect(() => {
    if (sim.mode !== "ringing") return;
    if (now - sim.since < RING_TIMEOUT_MS) return;
    setSim(home("Ntiwakira guhamagarwa. Ongera ukande *675# utangire."));
  }, [sim, now]);

  // Play course-creation voice + advance subtitle parts while listening.
  useEffect(() => {
    if (sim.mode !== "ivr" || !sim.lessonPlayback || sim.busy || sim.awaitSpokenText) {
      // The previous lesson's voice was stopped by its cleanup; do not cut the menu prompt.
      player.current?.destroy();
      player.current = null;
      setPlaying(false);
      return;
    }
    const playbackData = sim.lessonPlayback;
    lastSpokenPart.current = "";
    setPosition(0);
    setPlaying(false);
    setMediaDuration(null);
    setUseBrowserVoice(!playbackData.audioUrl);
    const playback = new AudioPlayback({
      duration: playbackData.durationSeconds,
      startAt: 0,
      speed: speedRef.current,
      url: playbackData.audioUrl,
      onMediaFallback: () => setUseBrowserVoice(true),
      onDuration: (seconds) => setMediaDuration(seconds),
      onTick: (at) => setPosition(at),
      onEnd: () => {
        setPlaying(false);
        setSim((current) =>
          current.mode === "ivr" ? { ...current, listeningFinished: true } : current,
        );
      },
    });
    player.current = playback;
    playback.play();
    setPlaying(true);
    return () => {
      playback.destroy();
      player.current = null;
      hush();
    };
  }, [
    sim.mode === "ivr" ? sim.lessonPlayback?.lessonId : null,
    sim.mode === "ivr" ? sim.lessonPlayback?.audioUrl : null,
    sim.mode === "ivr" ? sim.message : null,
    sim.mode === "ivr" ? sim.busy : null,
    sim.mode === "ivr" ? sim.awaitSpokenText : null,
  ]);

  // Speak subtitle parts when no WAV (or WAV missing) — demo aid only.
  useEffect(() => {
    if (!voice || !playing || !currentPart || !useBrowserVoice) return;
    if (lastSpokenPart.current === currentPart.text) return;
    lastSpokenPart.current = currentPart.text;
    say(currentPart.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, playing, currentPart, useBrowserVoice]);

  // Pausing the lesson stops its voice (only on pause, so menu prompts are not cut off).
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (wasPlaying.current && !playing) hush();
    wasPlaying.current = playing;
  }, [playing]);

  async function answerIncoming() {
    if (sim.mode !== "ringing") return;
    const { phone: caller, pendingLesson, steps } = sim;
    setSim({
      mode: "ivr",
      telephonySessionId: "",
      message: "…",
      continueSession: true,
      reply: "",
      phone: caller,
      busy: true,
      steps: [...steps, "akira"],
      pendingLesson,
    });
    try {
      const result = await simulateIvr({
        phoneNumber: caller,
        digits: "",
        startLesson: pendingLesson,
      });
      if (result.call) {
        setSim({ mode: "call", phone: caller, first: result, steps: [...steps, "akira"] });
        return;
      }
      setSim({
        mode: "ivr",
        telephonySessionId: result.telephonySessionId,
        message: result.message,
        continueSession: result.continueSession,
        reply: "",
        phone: caller,
        busy: false,
        steps: [...steps, "akira"],
        awaitSpokenText: result.awaitSpokenText,
        pendingLesson,
        lessonPlayback: result.lessonPlayback,
        listeningFinished: false,
        voiceReply: result.voiceReply,
      });
    } catch (error) {
      setSim(home(sessionErrorMessage(error, "IVR ntiyatangiye. Gerageza nyuma.")));
    }
  }

  function rejectIncoming() {
    if (sim.mode !== "ringing") return;
    setSim(home("Wanze guhamagarwa. Ongera ukande *675# niba ushaka kwiga."));
  }

  async function startUssd() {
    if (sim.mode !== "home") return;
    if (!phone) {
      setSim(home("Nta nimero y'umuhamagaro. Hitamo umuhinzi cyangwa wandike nimero."));
      return;
    }
    setSim({
      mode: "ussd",
      telephonySessionId: "",
      message: "…",
      continueSession: true,
      reply: "",
      phone,
      busy: true,
      steps: ["ussd"],
    });
    try {
      const result = await simulateUssd({ phoneNumber: phone, text: "" });
      setSim({
        mode: "ussd",
        telephonySessionId: result.telephonySessionId,
        message: result.message,
        continueSession: result.continueSession,
        reply: "",
        phone,
        busy: false,
        steps: ["ussd"],
      });
    } catch (error) {
      setSim(home(sessionErrorMessage(error, "USSD ntiyatangiye. Gerageza nyuma.")));
    }
  }

  async function startIvrBrowse() {
    if (sim.mode !== "home") return;
    if (!phone) {
      setSim(home("Nta nimero y'umuhamagaro. Hitamo umuhinzi cyangwa wandike nimero."));
      return;
    }
    setSim({
      mode: "ivr",
      telephonySessionId: "",
      message: "…",
      continueSession: true,
      reply: "",
      phone,
      busy: true,
      steps: ["ivr"],
    });
    try {
      const result = await simulateIvr({ phoneNumber: phone, digits: "" });
      if (result.call) {
        setSim({ mode: "call", phone, first: result, steps: ["ivr"] });
        return;
      }
      setSim({
        mode: "ivr",
        telephonySessionId: result.telephonySessionId,
        message: result.message,
        continueSession: result.continueSession,
        reply: "",
        phone,
        busy: false,
        steps: ["ivr"],
        awaitSpokenText: result.awaitSpokenText,
        lessonPlayback: result.lessonPlayback,
        voiceReply: result.voiceReply,
      });
    } catch (error) {
      setSim(home(sessionErrorMessage(error, "IVR ntiyatangiye. Gerageza nyuma.")));
    }
  }

  async function dial() {
    if (sim.mode !== "home") return;
    const code = sim.dial.trim();
    if (!code || code === "IVR" || code === "111") {
      await startIvrBrowse();
      return;
    }
    if (code !== USSD_CODE) {
      setSim(home(`Kode "${code}" ntizwi. Gerageza ${USSD_CODE} cyangwa IVR.`));
      return;
    }
    await startUssd();
  }

  /** OK on ended USSD: if a call was requested, show ringing immediately (demo control). */
  function closeUssdEnd() {
    if (sim.mode !== "ussd") return;
    if (!sim.continueSession && sim.pendingLesson) {
      ringStarted.current = true;
      setSim({
        mode: "ringing",
        phone: sim.phone,
        pendingLesson: sim.pendingLesson,
        since: Date.now(),
        steps: [...sim.steps, "📞"],
      });
      return;
    }
    setSim(home());
  }

  async function send() {
    if (sim.mode !== "ussd" && sim.mode !== "ivr") return;
    if (sim.busy) return;
    if (!sim.continueSession) {
      if (sim.mode === "ussd") closeUssdEnd();
      else setSim(home());
      return;
    }
    if (!sim.reply.trim()) return;
    const reply = sim.reply.trim();
    setSim({ ...sim, busy: true, reply: "" });
    try {
      if (sim.mode === "ussd") {
        const result = await simulateUssd({
          phoneNumber: sim.phone,
          text: reply,
          telephonySessionId: sim.telephonySessionId || undefined,
        });
        setSim({
          mode: "ussd",
          telephonySessionId: result.telephonySessionId,
          message: result.message,
          continueSession: result.continueSession,
          reply: "",
          phone: sim.phone,
          busy: false,
          steps: [...sim.steps, reply],
          pendingLesson: result.startIvrCall ?? undefined,
        });
        return;
      }

      const awaitingSpeech = Boolean(sim.awaitSpokenText);
      const digitsOnly = /^[0-9*#]+$/.test(reply);
      const result = await simulateIvr({
        phoneNumber: sim.phone,
        digits: awaitingSpeech && !digitsOnly ? "" : reply,
        telephonySessionId: sim.telephonySessionId || undefined,
        spokenText: awaitingSpeech && !digitsOnly ? reply : undefined,
      });
      if (result.call) {
        setSim({ mode: "call", phone: sim.phone, first: result, steps: [...sim.steps, reply] });
        return;
      }
      const nextSpeakId = (sim.voiceSpeakId ?? 0) + (result.voiceReply ? 1 : 0);
      setSim({
        mode: "ivr",
        telephonySessionId: result.telephonySessionId,
        message: result.message,
        continueSession: result.continueSession,
        reply: "",
        phone: sim.phone,
        busy: false,
        steps: [...sim.steps, awaitingSpeech && !digitsOnly ? `“${reply.slice(0, 24)}”` : reply],
        awaitSpokenText: result.awaitSpokenText,
        pendingLesson: sim.pendingLesson,
        lessonPlayback: result.lessonPlayback,
        listeningFinished: false,
        voiceReply: result.voiceReply,
        voiceSpeakId: nextSpeakId,
        spokenQuestion:
          reply === "8"
            ? undefined
            : awaitingSpeech && !digitsOnly
              ? reply
              : sim.spokenQuestion,
      });
    } catch (error) {
      setSim(
        home(
          sessionErrorMessage(
            error,
            sim.mode === "ussd" ? "USSD ntiyakomeje." : "IVR ntiyakomeje.",
          ),
        ),
      );
    }
  }

  /** Recorded farmer question → mock transcript → IVR answer spoken as voice. */
  async function submitVoiceAsk(text: string, recording: Recording | null) {
    if (sim.mode !== "ivr" || !sim.awaitSpokenText || sim.busy) return;
    setSim({ ...sim, busy: true });
    try {
      const transcript = await transcribe(recording, text);
      const result = await simulateIvr({
        phoneNumber: sim.phone,
        digits: "",
        telephonySessionId: sim.telephonySessionId || undefined,
        spokenText: transcript.text,
      });
      setSim({
        mode: "ivr",
        telephonySessionId: result.telephonySessionId,
        message: result.message,
        continueSession: result.continueSession,
        reply: "",
        phone: sim.phone,
        busy: false,
        steps: [...sim.steps, `🎤 “${transcript.text.slice(0, 28)}”`],
        awaitSpokenText: result.awaitSpokenText,
        pendingLesson: sim.pendingLesson,
        lessonPlayback: result.lessonPlayback,
        listeningFinished: false,
        voiceReply: result.voiceReply ?? result.message,
        voiceSpeakId: (sim.voiceSpeakId ?? 0) + 1,
        spokenQuestion: transcript.text,
      });
    } catch (error) {
      setSim({
        ...sim,
        busy: false,
        message: sessionErrorMessage(error, "Ntitwashoboye gusubiza ikibazo."),
        voiceReply: "Ntitwashoboye gusubiza ikibazo. Ongera ugerageze ukande 8.",
        voiceSpeakId: (sim.voiceSpeakId ?? 0) + 1,
      });
    }
  }

  function key(value: string) {
    setSim((current) => {
      if (current.mode === "home")
        return { ...current, dial: (current.dial + value).slice(0, 20), message: "" };
      if (
        (current.mode === "ussd" || current.mode === "ivr") &&
        current.continueSession &&
        !current.busy
      ) {
        const max = current.mode === "ivr" && current.awaitSpokenText ? 120 : 12;
        return { ...current, reply: (current.reply + value).slice(0, max) };
      }
      return current;
    });
  }

  if (sim.mode === "call") {
    return (
      <IvrLessonCall
        key={sim.first.telephonySessionId}
        phone={sim.phone}
        first={sim.first}
        speed={speed}
        onHangUp={(message) => setSim(home(message))}
      />
    );
  }

  if (sim.mode === "ringing") {
    const secondsLeft = Math.max(0, Math.ceil((RING_TIMEOUT_MS - (now - sim.since)) / 1000));
    return (
      <div className="phone-stage">
        <PhoneFrame
          status="Irahamagara"
          onKey={() => undefined}
          onGreen={() => {
            void answerIncoming();
          }}
          onRed={rejectIncoming}
          greenLabel="Akira"
          redLabel="Wanga"
        >
          <div className="incoming ringing">
            <p className="sim-note">Uri guhamagarwa…</p>
            <p className="ivr-caller">{IVR_CALLER_NAME}</p>
            <p className="ivr-sub">Kuri: {sim.phone}</p>
            <p className="ivr-line">Isomo ry&apos;ubuhinzi (IVR)</p>
            <p className="ivr-keys">
              Icyatsi = akira · Umutuku = wanga ({secondsLeft}s)
            </p>
          </div>
        </PhoneFrame>
        <div className="phone-tools">
          <section className="tool-card">
            <h3>Guhamagarwa kwa IVR</h3>
            <p className="sim-note">
              USSD yarangiye. MenyaMuhinzi iraguhamagara. Kanda <b>Akira</b> kugira ngo wumve
              isomo — nk&apos;uko umuhinzi yakira telefoni.
            </p>
            <dl className="tool-facts">
              <dt>Uhamagara</dt>
              <dd>{IVR_CALLER_NAME}</dd>
              <dt>Umuhinzi</dt>
              <dd>{sim.phone}</dd>
              <dt>Imiterere</dt>
              <dd>Irahamagara</dd>
              <dt>Inzira</dt>
              <dd>{sim.steps.join(" › ")}</dd>
            </dl>
            <div className="tool-row flex flex-wrap gap-2">
              <Button type="button" onClick={() => void answerIncoming()}>
                Akira ihamaagara
              </Button>
              <Button type="button" variant="outline" onClick={rejectIncoming}>
                Wanga
              </Button>
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (sim.mode === "ussd" || sim.mode === "ivr") {
    const active = sim.continueSession;
    const label = sim.mode === "ussd" ? "USSD" : "IVR";
    const awaitingSpeech = sim.mode === "ivr" && sim.awaitSpokenText;
    const asking = sim.mode === "ivr" && (awaitingSpeech || Boolean(sim.spokenQuestion && sim.voiceReply && !sim.lessonPlayback));
    const listening = sim.mode === "ivr" && Boolean(sim.lessonPlayback) && !awaitingSpeech;
    const answerMode =
      sim.mode === "ivr" && !awaitingSpeech && Boolean(sim.voiceReply) && !sim.lessonPlayback;
    return (
      <div className="phone-stage">
        <PhoneFrame
          status={label}
          onKey={key}
          onGreen={() => {
            if (!active && sim.mode === "ussd") closeUssdEnd();
            else if (awaitingSpeech) return;
            else void send();
          }}
          onRed={() => {
            if (!active && sim.mode === "ussd" && sim.pendingLesson) closeUssdEnd();
            else setSim(home());
          }}
          greenLabel={awaitingSpeech ? "—" : active ? "Ohereza" : sim.pendingLesson ? "Tegereza / OK" : "OK"}
          redLabel={active ? "Hagarika" : "Funga"}
        >
          {listening ? (
            <div className="ivr-screen" role="dialog" aria-label="IVR lesson voice">
              <p className="ivr-caller">{IVR_CALLER_NAME}</p>
              <p className="ivr-sub">{sim.lessonPlayback!.title}</p>
              <div className="ivr-bar" aria-hidden>
                <span style={{ width: `${pct}%` }} />
              </div>
              <p className="ivr-time">
                {clock(position)} / {clock(duration)}
              </p>
              <p className="ivr-state">
                {sim.listeningFinished
                  ? "Isomo rirangiye"
                  : playing
                    ? "Isomo rirakina"
                    : "Isomo ryahagaze"}
              </p>
              {currentPart && (
                <>
                  <p className="ivr-part-title">{currentPart.title}</p>
                  <p className="ivr-line">“{currentPart.text}”</p>
                </>
              )}
              <p className="ivr-keys">0 subiramo · 8 baza · 9 ikizamini · * rangiza</p>
              {active && (
                <form
                  className="ussd-reply"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send();
                  }}
                >
                  <input
                    aria-label="Igisubizo"
                    inputMode="numeric"
                    value={sim.reply}
                    disabled={sim.busy}
                    onChange={(event) =>
                      setSim({ ...sim, reply: event.target.value.slice(0, 12) })
                    }
                    autoFocus
                  />
                  <div className="ussd-buttons">
                    <button type="button" onClick={() => setSim(home())}>
                      Hagarika
                    </button>
                    <button type="submit" disabled={sim.busy}>
                      Ohereza
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : awaitingSpeech || answerMode ? (
            <div className="ivr-screen" role="dialog" aria-label="Baza ikibazo">
              <p className="ivr-caller">{IVR_CALLER_NAME}</p>
              <p className="ivr-state">
                {sim.busy
                  ? "Turimo gushaka igisubizo…"
                  : awaitingSpeech
                    ? "Baza ikibazo cyawe"
                    : "Igisubizo mu ijwi"}
              </p>
              {awaitingSpeech && (
                <p className="ivr-line">{sim.voiceReply || ASK_PROMPT_RW}</p>
              )}
              {sim.spokenQuestion && (
                <p className="ivr-sub">Ikibazo: “{sim.spokenQuestion}”</p>
              )}
              {answerMode && sim.voiceReply && (
                <p className="ivr-line ivr-answer">{sim.voiceReply}</p>
              )}
              <p className="ivr-keys">
                {awaitingSpeech
                  ? "Fata amajwi iruhande · 0 subira ku isomo"
                  : "0 subiramo · 8 baza indi · 9 ikizamini · * rangiza"}
              </p>
              {active && !awaitingSpeech && (
                <form
                  className="ussd-reply"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send();
                  }}
                >
                  <input
                    aria-label="Igisubizo"
                    inputMode="numeric"
                    value={sim.reply}
                    disabled={sim.busy}
                    onChange={(event) =>
                      setSim({ ...sim, reply: event.target.value.slice(0, 12) })
                    }
                    autoFocus
                  />
                  <div className="ussd-buttons">
                    <button type="button" onClick={() => setSim(home())}>
                      Hagarika
                    </button>
                    <button type="submit" disabled={sim.busy}>
                      Ohereza
                    </button>
                  </div>
                </form>
              )}
              {active && awaitingSpeech && (
                <form
                  className="ussd-reply"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (sim.reply.trim() === "0") void send();
                  }}
                >
                  <input
                    aria-label="Urufunguzo"
                    inputMode="numeric"
                    placeholder="0 = subira"
                    value={sim.reply}
                    disabled={sim.busy}
                    onChange={(event) =>
                      setSim({ ...sim, reply: event.target.value.slice(0, 12) })
                    }
                  />
                  <div className="ussd-buttons">
                    <button
                      type="submit"
                      disabled={sim.busy || sim.reply.trim() !== "0"}
                    >
                      Subira
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <div className="ussd-dialog" role="dialog" aria-label={label}>
              <pre className="ussd-text">{sim.busy ? "…" : sim.message}</pre>
              {active ? (
                <form
                  className="ussd-reply"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send();
                  }}
                >
                  <input
                    aria-label="Igisubizo"
                    inputMode="numeric"
                    value={sim.reply}
                    disabled={sim.busy}
                    onChange={(event) =>
                      setSim({
                        ...sim,
                        reply: event.target.value.slice(0, 12),
                      })
                    }
                    autoFocus
                  />
                  <div className="ussd-buttons">
                    <button type="button" onClick={() => setSim(home())}>
                      Hagarika
                    </button>
                    <button type="submit" disabled={sim.busy}>
                      Ohereza
                    </button>
                  </div>
                </form>
              ) : (
                <div className="ussd-buttons">
                  <button type="button" onClick={closeUssdEnd}>
                    {sim.mode === "ussd" && sim.pendingLesson ? "Tegereza guhamagarwa" : "OK"}
                  </button>
                </div>
              )}
            </div>
          )}
        </PhoneFrame>
        <div className="phone-tools">
          {awaitingSpeech && sim.mode === "ivr" && (
            <VoicePanel
              title="Baza ikibazo (urufunguzo 8)"
              prompt="Isomo ryahagaze. Fata amajwi y'ikibazo mu Kinyarwanda, hanyuma andika ibyo umuhinzi yavuze (mock transcription)."
              samples={sampleQuestions}
              busy={sim.busy}
              submitLabel="Ohereza ikibazo"
              onSubmit={(text, recording) => void submitVoiceAsk(text, recording)}
            />
          )}
          <section className="tool-card">
            <h3>{sim.mode === "ussd" ? "Isomo rya USSD" : "Ihamagara rya IVR"}</h3>
            <dl className="tool-facts">
              <dt>Uburyo</dt>
              <dd>{label} (API nyayo)</dd>
              {sim.mode === "ussd" && (
                <>
                  <dt>Inyuguti</dt>
                  <dd>
                    {sim.message.length}/{USSD_MAX_CHARS}
                  </dd>
                </>
              )}
              {listening && (
                <>
                  <dt>Ijwi</dt>
                  <dd className="truncate">{sim.lessonPlayback?.audioUrl ?? "—"}</dd>
                  <dt>Igice</dt>
                  <dd>{currentPart?.title ?? "—"}</dd>
                  <dt>Aho ugeze</dt>
                  <dd>
                    {clock(position)} / {clock(duration)} ({Math.round(pct)}%)
                  </dd>
                </>
              )}
              {asking && sim.mode === "ivr" && (
                <>
                  <dt>Ikibazo</dt>
                  <dd>{sim.spokenQuestion || "Tegereza amajwi…"}</dd>
                  <dt>Igisubizo</dt>
                  <dd>{answerMode ? "Mu ijwi" : awaitingSpeech ? "—" : "—"}</dd>
                </>
              )}
              <dt>Imiterere</dt>
              <dd>
                {active
                  ? awaitingSpeech
                    ? "Baza mu ijwi"
                    : answerMode
                      ? "Igisubizo rirakina"
                      : listening
                        ? playing
                          ? "Irimo kumva"
                          : "Irahagaze / irangiye"
                        : "Irakora"
                  : sim.pendingLesson
                    ? "Irangiye · MenyaMuhinzi iraguhamagara…"
                    : "Irangiye"}
              </dd>
              <dt>Session</dt>
              <dd className="truncate">{sim.telephonySessionId || "—"}</dd>
              <dt>Inzira</dt>
              <dd>{sim.steps.join(" › ")}</dd>
            </dl>
            {!active && sim.mode === "ussd" && sim.pendingLesson && (
              <div className="tool-row flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={() => {
                    ringStarted.current = true;
                    setSim({
                      mode: "ringing",
                      phone: sim.phone,
                      pendingLesson: sim.pendingLesson!,
                      since: Date.now(),
                      steps: [...sim.steps, "📞"],
                    });
                  }}
                >
                  Erekana guhamagarwa
                </Button>
              </div>
            )}
            <Button type="button" variant="outline" onClick={() => setSim(home())}>
              Tangira bushya
            </Button>
            <p className="sim-note">
              {sim.mode === "ussd"
                ? "Hitamo igihingwa n'isomo. Nyuma MenyaMuhinzi iraguhamagara — ukande Akira."
                : awaitingSpeech
                  ? "Kanda 8: umuhinzi yumva 'Baza ikibazo cyawe', afata amajwi, hanyuma igisubizo kiza mu ijwi."
                  : listening
                    ? "Nyuma ya Akira umuhinzi yumva ijwi ry'isomo; subtitle zihinduka uko ijwi rikina."
                    : "Mu isomo: 8=baza, 9=ikizamini, 0=subiramo, *=rangiza."}
            </p>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="phone-stage">
      <PhoneFrame
        status={phone ? "Ifite umurongo" : "Nta nimero"}
        onKey={key}
        onGreen={() => {
          void dial();
        }}
        onRed={() => setSim({ ...sim, dial: sim.dial.slice(0, -1) })}
        greenLabel="Hamagara"
        redLabel="Siba"
      >
        <div className="dialer">
          <p className="sim-note">{phone ?? "Nta nimero (caller ID ntiboneka)"}</p>
          <p className="dialer-number" aria-live="polite">
            {sim.dial || " "}
          </p>
          {sim.message && <p className="ivr-notice">{sim.message}</p>}
        </div>
      </PhoneFrame>
      <div className="phone-tools">
        <section className="tool-card">
          <h3>Tangira igerageza / demo</h3>
          <ol className="tool-steps">
            <li>
              <b>USSD:</b> andika {USSD_CODE}, hitamo igihingwa n&apos;isomo.
            </li>
            <li>
              Sisitemu ivuga ko <b>MenyaMuhinzi iraguhamagara</b> — tegereza.
            </li>
            <li>
              Kanda <b>Akira</b> (buto y&apos;icyatsi cyangwa iruhande) wumve isomo.
            </li>
            <li>Mu isomo: 8 baza, 9 ikizamini, 0 subiramo, * rangiza.</li>
          </ol>
          <div className="tool-row flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSim({ mode: "home", dial: USSD_CODE, message: "" })}
            >
              Andika {USSD_CODE}
            </Button>
            <Button type="button" onClick={() => void startIvrBrowse()}>
              Tangira IVR (menu)
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
