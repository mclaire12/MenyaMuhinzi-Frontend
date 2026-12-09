import { sessionApi, sessionGet, sessionGetAll } from "@/lib/api/session-api";
import type { LessonPlaybackPayload } from "@/lib/basic-phone/lesson-playback";
import type { BackendEnrollment } from "@/lib/learning/backend";

export interface UssdSimulateResult {
  /** BFF-safe id (generic sessionId is stripped by the portal). */
  telephonySessionId: string;
  message: string;
  continueSession: boolean;
  farmer: { id: string; phoneNumber: string; fullName?: string } | null;
  startIvrCall?: { courseId: string; lessonId: string };
}

/** In-lesson call view from the backend: what to say, what input to wait for, and for how long. */
export type IvrCallPhase =
  | "playing"
  | "confirm"
  | "asking"
  | "ask-more"
  | "quiz-question"
  | "after-lesson"
  | "working"
  | "ended";

export interface IvrCallView {
  phase: IvrCallPhase;
  speech: string;
  expect: "none" | "digit" | "yes-no" | "speech";
  noInputTimeoutSec?: number;
  /** Lesson position to resume from (0..1). */
  resumeAt?: number;
  confirm?: "ask" | "quiz" | "repeat";
  quiz?: { index: number; total: number };
  keys: { key: string; label: string }[];
  /** Set when an answer is expected: listen for the farmer's voice by default. */
  listen?: IvrListen;
}

/** How long to listen and when the farmer has finished speaking (from the backend). */
export interface IvrListen {
  endSilenceMs: number;
  maxSeconds: number;
  noSpeechSec: number;
  keysEndListening: boolean;
}

export interface VoiceQuizAttemptRow {
  id: string;
  lessonId: string;
  trigger: "DURING_LESSON" | "AFTER_LESSON";
  heardPercent: number;
  totalQuestions: number;
  correctAnswers: number;
  percentage: number;
  items: {
    question: string;
    expected: string;
    answer: string | null;
    correct: boolean;
    feedback: string;
  }[];
  createdAt: string;
  lesson?: { title: string } | null;
}

export interface IvrSimulateResult {
  telephonySessionId: string;
  message: string;
  continueSession: boolean;
  audioUnavailable: boolean;
  awaitSpokenText?: boolean;
  /** Voice lesson + subtitle parts after Akira / play-lesson. */
  lessonPlayback?: LessonPlaybackPayload;
  /** Speakable ask/quiz reply (without keypad footer). */
  voiceReply?: string;
  /** Structured in-lesson call (after Akira). */
  call?: IvrCallView;
  /** What the service understood from the recording (null = nothing understood). */
  heardText?: string | null;
  farmer: { id: string; phoneNumber: string; fullName?: string } | null;
}

export interface BasicPhoneFarmerRow {
  userId: string;
  fullName: string;
  phoneNumber: string;
  status: string;
  farmerType: "SMARTPHONE" | "BASIC_PHONE";
}

/** Admin list of basic-phone farmers for the simulator picker. */
export async function listBasicPhoneFarmers(): Promise<BasicPhoneFarmerRow[]> {
  const rows = await sessionGetAll<BasicPhoneFarmerRow>("farmers", {
    farmerType: "BASIC_PHONE",
    status: "ACTIVE",
  });
  return rows;
}

export async function simulateUssd(input: {
  phoneNumber: string;
  text?: string;
  telephonySessionId?: string;
}): Promise<UssdSimulateResult> {
  const raw = await sessionApi<UssdSimulateResult & { sessionId?: string }>(
    "POST",
    "admin/ussd/simulate",
    { body: input },
  );
  return {
    ...raw,
    telephonySessionId: raw.telephonySessionId || raw.sessionId || "",
  };
}

export async function simulateIvr(input: {
  phoneNumber: string;
  digits?: string | undefined;
  telephonySessionId?: string | undefined;
  spokenText?: string | undefined;
  startLesson?: { courseId: string; lessonId: string } | undefined;
  /** Phone event instead of a key: silence after a prompt, or the lesson audio ended. */
  event?: "no-input" | "lesson-ended" | undefined;
  /** Lesson position (0..1) when the key/event happened. */
  positionFraction?: number | undefined;
  /** Subtitle part reached when the key/event happened. */
  heardPartIndex?: number | undefined;
  /** Farmer's recorded voice (base64 WAV); the service transcribes it to Kinyarwanda text. */
  spokenAudioBase64?: string | undefined;
  spokenAudioMimeType?: string | undefined;
}): Promise<IvrSimulateResult> {
  const raw = await sessionApi<IvrSimulateResult & { sessionId?: string }>(
    "POST",
    "admin/ivr/simulate",
    { body: input },
  );
  return {
    ...raw,
    telephonySessionId: raw.telephonySessionId || raw.sessionId || "",
  };
}

export interface SpeechStatus {
  configured: boolean;
  tts: string | null;
  text: string | null;
  voice: string;
}

/** Whether the Kinyarwanda AI voice (Gemini) is configured on the service. */
export function speechStatus(): Promise<SpeechStatus> {
  return sessionGet<SpeechStatus>("admin/ivr/speech/status");
}

/** Female Kinyarwanda voice for `text`, as base64 WAV. Throws when the voice is unavailable. */
export function synthesizeSpeech(text: string) {
  return sessionApi<{ audioBase64: string; mimeType: string; voice: string }>(
    "POST",
    "admin/ivr/speech/synthesize",
    { body: { text } },
  );
}

/** Kinyarwanda transcription for smartphone Listen-tab voice questions. */
export function transcribeSpeech(audioBase64: string, mimeType: string) {
  return sessionApi<{ text: string }>("POST", "admin/ivr/speech/transcribe", {
    body: { audioBase64, mimeType },
  });
}

/** Spoken assessments kept from IVR calls (admin: any farmer; basic-phone farmer: own). */
export async function listVoiceQuizAttempts(userId: string): Promise<VoiceQuizAttemptRow[]> {
  return sessionGet<VoiceQuizAttemptRow[]>("admin/ivr/voice-quiz-attempts", { userId });
}

export async function farmerEnrollmentsFor(userId: string): Promise<BackendEnrollment[]> {
  return sessionGetAll<BackendEnrollment>("enrollments", { userId });
}

export async function unreadNotifications() {
  return sessionGet<{ total: number; byCategory: { category: string; count: number }[] }>(
    "notifications/unread-count",
  );
}
