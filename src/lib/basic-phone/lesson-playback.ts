/** Mirrors backend LessonPlayback for the phone simulator. */
export type LessonScriptPart = {
  kind: "intro" | "section" | "objective" | "body" | "outro";
  title: string;
  text: string;
};

export type LessonPlaybackPayload = {
  lessonId: string;
  title: string;
  durationSeconds: number;
  /** This lesson's own recording; null → the lesson's own text (`parts`) is spoken. */
  audioUrl: string | null;
  /** "lesson-audio": recording stored for this lesson; "lesson-text": spoken from its text. */
  audioSource?: "lesson-audio" | "lesson-text";
  parts: LessonScriptPart[];
};

export type TimedScriptPart = LessonScriptPart & { start: number; end: number };

/** Spread subtitle parts across the lesson duration by text weight. */
export function timeLessonParts(
  parts: LessonScriptPart[],
  durationSeconds: number,
): TimedScriptPart[] {
  const duration = Math.max(30, durationSeconds);
  if (!parts.length) {
    return [{ kind: "body", title: "Isomo", text: "", start: 0, end: duration }];
  }
  const weight = parts.reduce((sum, part) => sum + Math.max(part.text.length, 40), 0);
  let cursor = 0;
  return parts.map((part, index) => {
    const length =
      index === parts.length - 1
        ? duration - cursor
        : Math.max(4, Math.round((Math.max(part.text.length, 40) / weight) * duration));
    const next = { ...part, start: cursor, end: cursor + length };
    cursor += length;
    return next;
  });
}

export function partAtTime(parts: TimedScriptPart[], position: number): TimedScriptPart {
  return parts.find((part) => position >= part.start && position < part.end) ?? parts.at(-1)!;
}

export function clock(total: number) {
  const safe = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}
