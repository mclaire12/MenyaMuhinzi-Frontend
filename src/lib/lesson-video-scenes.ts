import type { LessonScene } from "@/lib/learning";
import { lessonSentences } from "@/lib/basic-phone/audio";

export const MM_VIDEO_SCENES_TITLE = "MM_VIDEO_SCENES";

export type VideoScene = {
  id: string;
  title: string;
  narration: string;
  image: string;
  seconds: number;
  /** Inclusive start index into `lessonSentences(speechText)` for Reba captions. */
  sentenceStart?: number;
  /** Exclusive end index into lesson sentences. */
  sentenceEnd?: number;
};

function stripMarkdown(line: string) {
  return line
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();
}

function firstSentences(text: string, max = 2) {
  const clean = stripMarkdown(text);
  const parts = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts.slice(0, max).join(" ").trim() || clean.slice(0, 220);
}

function splitSections(body: string) {
  const sections: { title: string; body: string }[] = [];
  const lines = body.split(/\r?\n/);
  let title = "";
  let chunk: string[] = [];
  const flush = () => {
    const text = chunk.join("\n").trim();
    if (title || text) sections.push({ title: title || "Isomo", body: text });
    chunk = [];
  };
  for (const line of lines) {
    const head = line.match(/^##\s+(.+)/);
    if (head) {
      flush();
      title = stripMarkdown(head[1]!);
      continue;
    }
    if (line.match(/^###\s+/)) continue;
    chunk.push(line);
  }
  flush();
  if (sections.length === 0 && body.trim()) {
    sections.push({ title: "Isomo", body: body.trim() });
  }
  return sections;
}

/** Maps the current caption sentence to a scene image (full-lesson speech, multi-scene visuals). */
export function sceneIndexForSentence(scenes: VideoScene[], sentenceIndex: number): number {
  if (!scenes.length) return 0;
  for (let i = scenes.length - 1; i >= 0; i -= 1) {
    const start = scenes[i]!.sentenceStart ?? 0;
    if (sentenceIndex >= start) return i;
  }
  return 0;
}

/** Aligns each scene with ranges of spoken sentences so images change while captions stay as before. */
export function enrichVideoScenesForSpeech(
  scenes: VideoScene[],
  speechText: string,
  body: string,
): VideoScene[] {
  if (!scenes.length) return scenes;
  if (scenes.every((s) => s.sentenceStart != null && s.sentenceEnd != null)) return scenes;

  const total = lessonSentences(speechText).length;
  const sections = splitSections(body || speechText);
  const weights = sections.map((section) => Math.max(1, stripMarkdown(section.body).length));
  while (weights.length < scenes.length) weights.push(1);
  const used = weights.slice(0, scenes.length);
  const weightSum = used.reduce((sum, w) => sum + w, 0) || 1;

  let start = 0;
  return scenes.map((scene, index) => {
    const isLast = index === scenes.length - 1;
    const share = isLast
      ? total - start
      : Math.max(1, Math.round((used[index]! / weightSum) * total));
    const sentenceStart = start;
    const sentenceEnd = Math.min(total, isLast ? total : start + share);
    start = sentenceEnd;
    return { ...scene, sentenceStart, sentenceEnd: Math.max(sentenceEnd, sentenceStart + 1) };
  });
}

export function parseVideoScenesFromResources(
  resources: { title: string; description?: string | null; mimeType?: string | null }[],
): VideoScene[] | null {
  const row = resources.find((r) => r.title === MM_VIDEO_SCENES_TITLE);
  if (!row?.description?.trim()) return null;
  try {
    const parsed = JSON.parse(row.description) as VideoScene[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function buildVideoScenesFromLesson(input: {
  lessonId: string;
  lessonTitle: string;
  body: string;
  cropSlug: string;
  moduleIndex: number;
  lessonIndex: number;
  extraImages?: string[];
  speechText?: string;
}): VideoScene[] {
  const m = input.moduleIndex + 1;
  const l = input.lessonIndex + 1;
  const crop = input.cropSlug || "tomato";
  const pool = [
    `/media/lessons/${input.lessonId}.jpg`,
    `/media/lessons/${crop}-m${m}-l${l}.jpg`,
    `/media/lessons/${crop}-m${m}-l${Math.max(1, l === 1 ? 2 : l - 1)}.jpg`,
    `/media/lessons/${crop}-m1-l1.jpg`,
    ...(input.extraImages ?? []),
  ].filter((value, index, arr) => arr.indexOf(value) === index);

  const sections = splitSections(input.body);
  const base = sections.map((section, index) => {
    const narration = firstSentences(section.body || input.lessonTitle, 2);
    const seconds = Math.min(45, Math.max(10, Math.round(narration.length / 14) + 8));
    return {
      id: `${input.lessonId}-s${index + 1}`,
      title: section.title,
      narration,
      image: pool[index % pool.length]!,
      seconds,
    };
  });
  if (!input.speechText?.trim()) return base;
  return enrichVideoScenesForSpeech(base, input.speechText, input.body);
}

export function toLessonScenes(scenes: VideoScene[]): LessonScene[] {
  return scenes.map((s) => ({
    id: s.id,
    title: s.title,
    narration: s.narration,
    visual: s.image,
    subtitle: s.title,
    seconds: s.seconds,
  }));
}