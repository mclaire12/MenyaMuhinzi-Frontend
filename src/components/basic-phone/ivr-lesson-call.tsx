import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Volume2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PhoneFrame } from "@/components/basic-phone/phone-frame";
import { VoicePanel } from "@/components/basic-phone/voice-panel";
import { LessonContent } from "@/components/farmer/lesson-content";
import { sampleQuestions, transcribe } from "@/lib/basic-phone/answers";
import {
  AudioPlayback,
  lastVoiceSource,
  lessonSentences,
  prefetchSpeech,
  speakSentencesThen,
  speakThen,
  stopSpeaking,
  type SpeechHandle,
} from "@/lib/basic-phone/audio";
import { IVR_CALLER_NAME } from "@/lib/basic-phone/ivr";
import {
  clock,
  partAtTime,
  timeLessonParts,
  type LessonPlaybackPayload,
} from "@/lib/basic-phone/lesson-playback";
import {
  simulateIvr,
  speechStatus,
  type IvrCallPhase,
  type IvrCallView,
  type IvrSimulateResult,
} from "@/lib/basic-phone/simulator-api";
import {
  listenForSpeech,
  recordingSupported,
  recordingToWavBase64,
  VoiceError,
  type Listening,
  type Recording,
} from "@/lib/basic-phone/voice";
import { sessionErrorMessage } from "@/lib/api/session-api";
import { parseBffError } from "@/lib/auth/parse-bff-error";

const phaseLabel: Record<IvrCallPhase, string> = {
  playing: "Isomo rirakina",
  confirm: "Turakubaza",
  asking: "Baza ikibazo cyawe",
  "ask-more": "Hari ikindi kibazo?",
  "quiz-question": "Isuzumabumenyi",
  "after-lesson": "Isomo rirangiye",
  working: "Tegereza…",
  ended: "Ikiganiro kirarangiye",
};

const YES_NO_SAMPLES = ["Yego", "Oya", "Yigo", "Hoya", "Yes", "No"];
const AFTER_SAMPLES = ["Subiramo isomo", "Ndashaka kubaza", "Isuzuma", "Isomo rikurikira", "Soza"];

/** Auto-listening after each prompt: voice is the default answer. */
type ListenStatus = "off" | "waiting" | "speaking" | "pause" | "sending";
const listenLabel: Record<Exclude<ListenStatus, "off">, string> = {
  waiting: "Ndakumva… vuga igisubizo cyawe",
  speaking: "Ndumva uvuga…",
  pause: "Ndategereje ko urangiza…",
  sending: "Igisubizo cyawe kiroherezwa…",
};
const micProblems: Record<VoiceError["kind"], string> = {
  unsupported: "Iyi mudasobwa ntishobora kumva ijwi. Kanda utubuto cyangwa wandike igisubizo.",
  denied: "Mikoro ntiyemewe. Yemerere mu igenamiterere, cyangwa ukande utubuto / wandike.",
  no_device: "Nta mikoro ibonetse. Kanda utubuto cyangwa wandike igisubizo.",
  failed: "Kumva ijwi byanze. Kanda utubuto cyangwa wandike igisubizo.",
};
const LESSON_KEYS = ["8", "9", "0", "#"];

type LogLine = { who: "mm" | "farmer"; text: string };

type Props = {
  phone: string;
  first: IvrSimulateResult;
  speed: number;
  onHangUp: (message: string) => void;
};

/**
 * The farmer's side of the MenyaMuhinzi call after "Akira": everything the system says is
 * spoken, and the farmer answers only with the keypad or their voice. The backend decides
 * what happens next; this component plays the voice, the lesson audio and the silence timers.
 */
export function IvrLessonCall({ phone, first, speed, onHangUp }: Props) {
  const queryClient = useQueryClient();
  const [sessionId, setSessionId] = useState(first.telephonySessionId);
  const [call, setCall] = useState<IvrCallView | undefined>(first.call);
  const [playback, setPlayback] = useState<LessonPlaybackPayload | undefined>(first.lessonPlayback);
  const [turn, setTurn] = useState(1);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [mediaDuration, setMediaDuration] = useState<number | null>(null);
  const [browserVoice, setBrowserVoice] = useState(false);
  const [hint, setHint] = useState("");
  /** Last AI answer as text (testing interface); the call speaks the same answer. */
  const [answer, setAnswer] = useState("");
  const [log, setLog] = useState<LogLine[]>(() =>
    first.call?.speech ? [{ who: "mm", text: first.call.speech }] : [],
  );

  const player = useRef<AudioPlayback | null>(null);
  const speech = useRef<SpeechHandle | null>(null);
  const durations = useRef<Record<string, number>>({});
  const speedRef = useRef(speed);
  const lastSubtitle = useRef("");
  const partSpeech = useRef<SpeechHandle | null>(null);
  const ended = useRef(false);
  const [listenStatus, setListenStatus] = useState<ListenStatus>("off");
  const [level, setLevel] = useState(0);
  const [micProblem, setMicProblem] = useState("");
  const listening = useRef<Listening | null>(null);
  const turnRef = useRef(1);
  turnRef.current = turn;
  const stopListening = useCallback(() => {
    listening.current?.cancel();
    listening.current = null;
    setListenStatus("off");
  }, []);
  const voice = useQuery({
    queryKey: ["ivr-speech-status"],
    queryFn: speechStatus,
    staleTime: 60_000,
  });

  const duration =
    mediaDuration ??
    (playback ? (durations.current[playback.lessonId] ?? playback.durationSeconds) : 0);
  const timedParts = useMemo(
    () => (playback ? timeLessonParts(playback.parts, duration || playback.durationSeconds) : []),
    [playback, duration],
  );
  const currentPart = timedParts.length ? partAtTime(timedParts, position) : null;
  const heardPartIndex = currentPart ? Math.max(0, timedParts.indexOf(currentPart)) : 0;
  const pct = duration ? Math.min(100, (position / duration) * 100) : 0;

  // ---- lesson audio -------------------------------------------------------
  const stopLesson = useCallback(() => {
    player.current?.destroy();
    player.current = null;
    partSpeech.current?.cancel();
    partSpeech.current = null;
    setPlaying(false);
    stopSpeaking();
  }, []);

  useEffect(() => {
    speedRef.current = speed;
    player.current?.setSpeed(speed);
  }, [speed]);

  useEffect(
    () => () => {
      player.current?.destroy();
      speech.current?.cancel();
      stopSpeaking();
      listening.current?.cancel();
    },
    [],
  );

  // ---- talking to the backend --------------------------------------------
  const send = useCallback(
    async (
      input: {
        digits?: string;
        spokenText?: string;
        event?: "no-input" | "lesson-ended";
        audio?: { base64: string; mimeType: string };
      },
      label: string,
    ) => {
      if (busy || ended.current || !call) return;
      // A key (or a typed answer) ends listening: keys always remain an alternative to voice.
      stopListening();
      speech.current?.cancel();
      setSpeaking(false);
      setCountdown(null);
      setHint("");
      const wasPlaying = call.phase === "playing";
      const at = player.current?.current ?? position;
      const fraction =
        input.event === "lesson-ended"
          ? 1
          : duration > 0
            ? Math.min(1, Math.max(0, at / duration))
            : 0;
      if (wasPlaying) stopLesson();
      setLog((lines) => [...lines, { who: "farmer", text: label }]);
      setBusy(true);
      try {
        const result = await simulateIvr({
          phoneNumber: phone,
          telephonySessionId: sessionId || undefined,
          digits: input.digits ?? "",
          spokenText: input.spokenText,
          spokenAudioBase64: input.audio?.base64,
          spokenAudioMimeType: input.audio?.mimeType,
          event: input.event,
          ...(wasPlaying ? { positionFraction: fraction, heardPartIndex } : {}),
        });
        setSessionId(result.telephonySessionId);
        if (result.heardText !== undefined) {
          // Show what the AI understood from the recording in place of "(ijwi)".
          const heard = result.heardText ? `🎤 “${result.heardText}”` : "🎤 (ntitwumvise neza)";
          setLog((lines) => [...lines.slice(0, -1), { who: "farmer", text: heard }]);
        }
        if (result.lessonPlayback) {
          if (result.lessonPlayback.lessonId !== playback?.lessonId) {
            setMediaDuration(durations.current[result.lessonPlayback.lessonId] ?? null);
            setPosition(0);
          }
          setPlayback(result.lessonPlayback);
        }
        if (!result.call) {
          ended.current = true;
          onHangUp(result.message || "Ikiganiro cyarangiye.");
          return;
        }
        if (
          call.phase === "quiz-question" ||
          result.call.phase === "after-lesson" ||
          result.call.phase === "ended"
        ) {
          void queryClient.invalidateQueries({ queryKey: ["voice-quiz-attempts"] });
          void queryClient.invalidateQueries({ queryKey: ["phone-progress"] });
        }
        // A question was answered: show the same answer the call is about to speak.
        if (result.voiceReply && result.call.phase === "ask-more") setAnswer(result.voiceReply);
        setCall(result.call);
        setLog((lines) => [
          ...lines,
          { who: "mm", text: result.call!.speech || "▶ isomo rirakomeza" },
        ]);
        setTurn((value) => value + 1);
      } catch (error) {
        const status = parseBffError(error).status;
        if (input.audio && status !== 401 && status !== 403) {
          // A spoken answer that could not be processed (slow or lost connection) does not
          // end the call: like a real call, the question is asked again and the farmer
          // simply answers again by voice.
          setLog((lines) => [
            ...lines.slice(0, -1),
            { who: "farmer", text: "🎤 (ijwi ntiryageze neza)" },
          ]);
          setHint("Ntitwumvise neza igisubizo cyawe. Ongera uvuge nyuma y'ikibazo.");
          setTurn((value) => value + 1);
          return;
        }
        ended.current = true;
        onHangUp(sessionErrorMessage(error, "Ihamagara ryahagaze. Ongera ugerageze."));
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      call,
      duration,
      heardPartIndex,
      onHangUp,
      phone,
      playback?.lessonId,
      position,
      queryClient,
      sessionId,
      stopLesson,
      stopListening,
    ],
  );
  const sendRef = useRef(send);
  sendRef.current = send;

  const startLesson = useCallback(
    (fraction: number) => {
      if (!playback) return;
      player.current?.destroy();
      const lessonId = playback.lessonId;
      const known = durations.current[lessonId];
      const length = known ?? playback.durationSeconds;
      const startAt = Math.max(0, Math.min(length, fraction * length));
      lastSubtitle.current = "";
      // Same voice as the web "Umva" tab for this lesson: its stored recording, else the
      // lesson's own file, else its own text read sentence by sentence by the AI voice.
      const url = playback.audioUrl || `/media/lessons/${lessonId}.wav`;
      setBrowserVoice(false);
      setPosition(startAt);
      const first = timeLessonParts(playback.parts, length)[0];
      if (first) prefetchSpeech(lessonSentences(first.text)[0] ?? "");
      const next = new AudioPlayback({
        duration: length,
        startAt,
        speed: speedRef.current,
        url,
        onMediaFallback: () => setBrowserVoice(true),
        onDuration: (seconds) => {
          durations.current[lessonId] = seconds;
          setMediaDuration(seconds);
          // The estimate differed from the real recording: land on the same share of it.
          if (!known && fraction > 0) next.seek(fraction * seconds);
        },
        onTick: (at) => setPosition(at),
        onEnd: () => {
          setPlaying(false);
          void sendRef.current({ event: "lesson-ended" }, "■ isomo rirangiye");
        },
      });
      player.current = next;
      next.play();
      setPlaying(true);
    },
    [playback],
  );
  const startLessonRef = useRef(startLesson);
  startLessonRef.current = startLesson;

  // ---- voice first: after a prompt, listen until the farmer stops talking --
  const micBlocked = useRef(false);
  const listenThenAnswer = useCallback(async (current: IvrCallView, forTurn: number) => {
    const fallBackToTimer = () => {
      if (current.noInputTimeoutSec) setCountdown(current.noInputTimeoutSec);
    };
    if (!current.listen || micBlocked.current || !recordingSupported()) {
      if (!recordingSupported()) setMicProblem(micProblems.unsupported);
      fallBackToTimer();
      return;
    }
    let session: Listening;
    try {
      session = await listenForSpeech({
        endSilenceMs: current.listen.endSilenceMs,
        maxSeconds: current.listen.maxSeconds,
        noSpeechSec: current.listen.noSpeechSec,
        onState: (state, value) => {
          setListenStatus(state);
          setLevel(value);
        },
      });
    } catch (problem) {
      // No microphone: keys and typed answers keep the call going (silence timer as before).
      micBlocked.current = true;
      setMicProblem(micProblems[problem instanceof VoiceError ? problem.kind : "failed"]);
      fallBackToTimer();
      return;
    }
    if (ended.current || turnRef.current !== forTurn) {
      session.cancel();
      return;
    }
    listening.current = session;
    setMicProblem("");
    setListenStatus("waiting");
    const recording = await session.result;
    if (listening.current !== session) return; // a key, typing or hang-up took over
    listening.current = null;
    if (recording) {
      setListenStatus("sending");
      await sendVoiceRef.current(recording);
      setListenStatus("off");
    } else {
      setListenStatus("off");
      void sendRef.current({ event: "no-input" }, "… (nta gisubizo)");
    }
  }, []);

  // ---- every new turn: speak, then play / wait for an answer ------------
  useEffect(() => {
    if (!call || busy) return;
    stopLesson();
    stopListening();
    setSpeaking(Boolean(call.speech));
    const forTurn = turn;
    const handle = speakThen(call.speech, "rw", () => {
      setSpeaking(false);
      if (call.phase === "playing") {
        startLessonRef.current(call.resumeAt ?? 0);
      } else if (call.phase === "ended") {
        ended.current = true;
        onHangUp("Ikiganiro cyarangiye. Murakoze kwiga na MenyaMuhinzi!");
      } else if (call.expect !== "none") {
        void listenThenAnswer(call, forTurn);
      } else if (call.noInputTimeoutSec) {
        setCountdown(call.noInputTimeoutSec);
      }
    });
    speech.current = handle;
    return () => {
      handle.cancel();
      stopListening();
    };
    // Only a new backend turn restarts the voice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);

  // ---- silence timer ------------------------------------------------------
  useEffect(() => {
    if (countdown === null || busy) return;
    if (countdown <= 0) {
      setCountdown(null);
      void sendRef.current({ event: "no-input" }, "… (nta gisubizo)");
      return;
    }
    const timer = setTimeout(
      () => setCountdown((value) => (value === null ? null : value - 1)),
      1000,
    );
    return () => clearTimeout(timer);
  }, [countdown, busy]);

  // ---- lessons without a recording: the AI voice reads each part sentence -
  // ---- by sentence (as on the web "Umva" tab), then moves to the next part -
  useEffect(() => {
    if (!playing || !browserVoice || !currentPart) return;
    const key = `${heardPartIndex}:${currentPart.text}`;
    if (lastSubtitle.current === key) return;
    lastSubtitle.current = key;
    const nextPart = timedParts[heardPartIndex + 1];
    player.current?.pause();
    partSpeech.current?.cancel();
    partSpeech.current = speakSentencesThen(
      currentPart.text,
      "rw",
      () => {
        const current = player.current;
        if (!current) return;
        current.seek(nextPart ? nextPart.start : duration);
        current.play();
      },
      nextPart?.text,
    );
  }, [playing, browserVoice, currentPart, heardPartIndex, timedParts, duration]);

  // ---- farmer input -------------------------------------------------------
  function press(key: string) {
    if (!call || busy) return;
    const allowed =
      call.phase === "playing" ? LESSON_KEYS : [...call.keys.map((item) => item.key), "#"];
    if (!allowed.includes(key)) {
      setHint(
        call.phase === "playing"
          ? "Mu isomo: 8 baza · 9 isuzuma · 0 subiramo · # soza"
          : `Kanda: ${call.keys
              .filter((item) => item.key !== "🎤")
              .map((item) => item.key)
              .join(", ")} cyangwa vuga`,
      );
      return;
    }
    void send({ digits: key }, `⌨ ${key}`);
  }

  /** The recording itself is sent; the AI transcribes the Kinyarwanda on the service. */
  async function sendVoice(recording: Recording) {
    if (!call || busy) return;
    setCountdown(null);
    try {
      const audio = await recordingToWavBase64(recording);
      await send({ audio }, "🎤 (ijwi rirumvwa…)");
    } catch {
      setHint("Ijwi ntiryashoboye koherezwa. Ongera uvuge, kanda utubuto cyangwa wandike.");
    }
  }
  const sendVoiceRef = useRef(sendVoice);
  sendVoiceRef.current = sendVoice;

  async function answerByVoice(text: string, recording: Recording | null) {
    if (!call || busy) return;
    try {
      const transcript = await transcribe(recording, text);
      await send({ spokenText: transcript.text }, `🎤 “${transcript.text}”`);
    } catch {
      setHint("Andika ibyo umuhinzi yavuze mbere yo kohereza.");
    }
  }

  function hangUp() {
    if (ended.current) return;
    ended.current = true;
    const at = player.current?.current ?? position;
    stopLesson();
    stopListening();
    speech.current?.cancel();
    // Tell the service the farmer hung up so the listening position is saved.
    void simulateIvr({
      phoneNumber: phone,
      telephonySessionId: sessionId || undefined,
      digits: "#",
      ...(call?.phase === "playing" && duration
        ? { positionFraction: Math.min(1, at / duration), heardPartIndex }
        : {}),
    }).catch(() => undefined);
    onHangUp("Wahagaritse ikiganiro. Aho wari ugeze harabitswe.");
  }

  const voiceMode = call && !busy && call.expect !== "none";
  const voiceTitle =
    call?.phase === "asking"
      ? "Baza ikibazo cyawe mu ijwi"
      : call?.phase === "quiz-question"
        ? `Subiza ikibazo cya ${call.quiz?.index ?? 1}/${call.quiz?.total ?? 1} mu ijwi`
        : call?.phase === "after-lesson"
          ? "Vuga icyo ushaka gukora"
          : "Subiza: yego cyangwa oya";

  return (
    <div className="phone-stage">
      <PhoneFrame
        status={`IVR · ${call ? phaseLabel[call.phase] : "…"}`}
        onKey={press}
        onRed={hangUp}
        redLabel="Hagarika ikiganiro"
      >
        <div className="ivr-screen" role="dialog" aria-label="Ihamagara rya MenyaMuhinzi">
          <p className="ivr-caller">{IVR_CALLER_NAME}</p>
          {playback && <p className="ivr-sub">{playback.title}</p>}
          {playback && (
            <>
              <div className="ivr-bar" aria-hidden>
                <span style={{ width: `${pct}%` }} />
              </div>
              <p className="ivr-time">
                {clock(position)} / {clock(duration)}
              </p>
            </>
          )}
          <p className="ivr-state">
            {busy ? "Tegereza gato…" : call ? phaseLabel[call.phase] : "…"}
            {call?.quiz ? ` · ${call.quiz.index}/${call.quiz.total}` : ""}
          </p>
          {playing && currentPart ? (
            <>
              <p className="ivr-part-title">{currentPart.title}</p>
              <p className="ivr-line">“{currentPart.text}”</p>
            </>
          ) : (
            call?.speech && (
              <p className={`ivr-line call-speech${speaking ? " is-speaking" : ""}`}>
                {speaking && <Volume2 aria-hidden className="call-speaker" />}
                {call.speech}
              </p>
            )
          )}
          {listenStatus !== "off" && (
            <div className="call-listening" aria-live="polite">
              <p>🎤 {listenLabel[listenStatus]}</p>
              <div className="call-level" aria-hidden>
                <span style={{ width: `${Math.min(100, Math.round(level * 900))}%` }} />
              </div>
            </div>
          )}
          {countdown !== null && !busy && (
            <p className="call-countdown" aria-live="polite">
              Tegereza igisubizo: {countdown}s
            </p>
          )}
          {micProblem && voiceMode && <p className="ivr-notice">{micProblem}</p>}
          {hint && <p className="ivr-notice">{hint}</p>}
          {call && call.keys.length > 0 && (
            <ul className="call-keys" aria-label="Utubuto">
              {call.keys.map((item) => (
                <li key={item.key}>
                  <b>{item.key}</b> {item.label}
                </li>
              ))}
            </ul>
          )}
        </div>
      </PhoneFrame>

      <div className="phone-tools">
        {voiceMode && (
          <VoicePanel
            key={turn}
            title={voiceTitle}
            prompt={
              micProblem
                ? "Andika igisubizo hano, cyangwa ukande utubuto kuri telefoni."
                : "Vuga gusa: MenyaMuhinzi irumva igihe urangije kuvuga ikohereza igisubizo yonyine. Ushobora no gukanda utubuto cyangwa kwandika hano (igerageza)."
            }
            samples={
              call.expect === "yes-no"
                ? YES_NO_SAMPLES
                : call.phase === "asking"
                  ? sampleQuestions
                  : call.phase === "after-lesson"
                    ? AFTER_SAMPLES
                    : []
            }
            busy={busy}
            submitLabel={
              call.expect === "yes-no"
                ? "Ohereza igisubizo"
                : call.phase === "asking"
                  ? "Ohereza ikibazo"
                  : "Ohereza igisubizo"
            }
            placeholder={call.expect === "yes-no" ? "Yego / Oya" : undefined}
            onActivity={() => {
              // The tester chose to type or record by hand: stop listening automatically.
              stopListening();
              setCountdown(null);
            }}
            onSubmit={(text, recording) => void answerByVoice(text, recording)}
            onSendVoice={(recording) => void sendVoice(recording)}
          />
        )}
        {answer && (
          <section className="tool-card" aria-label="Igisubizo cya AI">
            <h3>Igisubizo cya AI (inyandiko)</h3>
            <p className="sim-note">
              Ni cyo gisubizo kimwe umuhinzi yumva mu ijwi — gitangwa n&apos;umufasha umwe na
              telefoni igezweho.
            </p>
            <LessonContent markdown={answer} size="sm" />
          </section>
        )}
        <section className="tool-card">
          <h3>Ihamagara rya IVR (ijwi + utubuto gusa)</h3>
          <dl className="tool-facts">
            <dt>Imiterere</dt>
            <dd>{busy ? "Turimo gutegura…" : call ? phaseLabel[call.phase] : "—"}</dd>
            <dt>Ijwi</dt>
            <dd>
              {speaking
                ? "MenyaMuhinzi iravuga…"
                : listenStatus !== "off"
                  ? "Irumva umuhinzi (ijwi ni ryo ribanza)"
                  : playing
                    ? browserVoice
                      ? "Isomo risomwa n'ijwi rya AI"
                      : "Isomo (WAV)"
                    : "—"}
            </dd>
            <dt>Ijwi rya AI</dt>
            <dd>
              {voice.data?.configured
                ? `Gemini · ${voice.data.voice} (umugore)${lastVoiceSource() === "browser" ? " · ubu hakoreshejwe ijwi rya mudasobwa" : ""}`
                : voice.isLoading
                  ? "…"
                  : "Ntirishyizweho (GEMINI_API_KEY) · ijwi rya mudasobwa"}
            </dd>
            {playback && (
              <>
                <dt>Aho ugeze</dt>
                <dd>
                  {clock(position)} / {clock(duration)} ({Math.round(pct)}%) · igice{" "}
                  {heardPartIndex + 1}/{timedParts.length}
                </dd>
              </>
            )}
            <dt>Session</dt>
            <dd className="truncate">{sessionId || "—"}</dd>
          </dl>
          <div className="tool-row flex flex-wrap gap-2">
            {speaking && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => speech.current?.skip()}
              >
                Simbuka ijwi (igerageza)
              </Button>
            )}
            <Button type="button" size="sm" variant="destructive" onClick={hangUp}>
              Hagarika ikiganiro
            </Button>
          </div>
          <p className="sim-note">
            Mu isomo kanda 8 (baza), 9 (isuzumabumenyi) cyangwa 0 (subiramo). Iyo MenyaMuhinzi
            ikubajije, subiza mu ijwi: irumva igihe urangije kuvuga. Nyuma y&apos;isomo vuga
            “subiramo”, “baza”, “isuzuma”, “isomo rikurikira” cyangwa “soza” — cyangwa ukande 0, 8,
            9, 1 cyangwa #.
          </p>
        </section>
        <section className="tool-card">
          <h3>Ibivugwa mu kiganiro</h3>
          <ol className="call-log">
            {log.slice(-14).map((line, index) => (
              <li
                key={`${index}-${line.text.slice(0, 12)}`}
                className={line.who === "mm" ? "from-mm" : "from-farmer"}
              >
                <span>{line.who === "mm" ? "🔊 MenyaMuhinzi" : "👤 Umuhinzi"}</span> {line.text}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
