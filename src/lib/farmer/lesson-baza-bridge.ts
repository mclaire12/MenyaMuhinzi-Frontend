export type BazaOpenOptions = {
  courseId?: string;
  lessonId?: string;
  mode?: "chat" | "voice";
  resumeLesson?: () => void;
};

export type ListenPlaybackHandle = {
  pauseForBaza: () => boolean;
  resumeAfterBaza: (wasPlaying: boolean) => void;
};

/** Umva, Reba (scene player or HTML video). */
export type LessonPlaybackHandle = ListenPlaybackHandle;

type EnhanceOpen = (opts: BazaOpenOptions) => BazaOpenOptions;

let enhanceOpen: EnhanceOpen | null = null;

/** Lesson page registers Umva pause/resume while the farmer is on the Listen tab. */
export function setLessonBazaEnhance(fn: EnhanceOpen | null) {
  enhanceOpen = fn;
}

export function enhanceBazaOpen(opts: BazaOpenOptions): BazaOpenOptions {
  return enhanceOpen ? enhanceOpen(opts) : opts;
}