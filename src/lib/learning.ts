import type { Course as LearningCourse } from "@/lib/learning/backend";

export type LessonScene = {
  id: string;
  title: string;
  narration: string;
  visual: string;
  subtitle: string;
  seconds: number;
};

export type Lesson = {
  id: string;
  title: string;
  summary: string;
  body: string;
  example: string;
  key_points: string[];
  objectives: string[];
  narration: string;
  illustration: string;
  scenes: LessonScene[];
  duration_minutes: number;
  sort_order: number;
  audio_url: string | null;
  video_url: string | null;
};

export type Module = {
  id: string;
  title: string;
  sort_order: number;
  lessons: Lesson[];
};

export type Course = {
  id: string;
  slug: string;
  title: string;
  description: string;
  level: string;
  objectives: string[];
  duration_weeks: number;
  /** Present when catalogue rows come from the backend without nested modules. */
  estimated_minutes?: number;
  vegetables: { slug: string; name_rw: string; name_en: string; sort_order: number } | null;
  course_modules: Module[];
};

export function sortCourse(c: Course): Course {
  return {
    ...c,
    course_modules: [...c.course_modules]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((m) => ({
        ...m,
        lessons: [...m.lessons].sort((a, b) => a.sort_order - b.sort_order),
      })),
  };
}

export const allLessons = (c: Course) => c.course_modules.flatMap((m) => m.lessons);

export function courseProgress(course: Course, completed: Set<string>) {
  const lessons = allLessons(course);
  const done = lessons.filter((l) => completed.has(l.id)).length;
  const next = lessons.find((l) => !completed.has(l.id)) ?? null;
  return {
    total: lessons.length,
    done,
    pct: lessons.length ? Math.round((done / lessons.length) * 100) : 0,
    next,
  };
}

export {
  coursesQuery,
  courseDetailQuery,
  myLearningQuery,
  enrollInCourse,
  saveLessonProgress,
  fetchLessonContent,
  fetchCourseWithModules,
  type LearnerRecord,
  type LearnerEnrollment,
  type LearnerProgressRow,
} from "@/lib/learning/backend";

export type { LearningCourse };
