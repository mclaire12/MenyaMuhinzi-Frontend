import { queryOptions } from "@tanstack/react-query";
import {
  publicCatalogue,
  publicCatalogueCourse,
  sessionApi,
  sessionGet,
  sessionGetAll,
  type Paginated,
} from "@/lib/api/session-api";
import type { AdminCourse, CourseLesson, CourseModule } from "@/lib/admin/backend-courses";

type Lesson = {
  id: string;
  title: string;
  summary: string;
  body: string;
  example: string;
  key_points: string[];
  objectives: string[];
  narration: string;
  illustration: string;
  scenes: never[];
  duration_minutes: number;
  sort_order: number;
  audio_url: null;
  video_url: null;
};

type Module = {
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
  estimated_minutes?: number;
  vegetables: { slug: string; name_rw: string; name_en: string; sort_order: number } | null;
  course_modules: Module[];
};

export type EnrollmentStatus = "ACTIVE" | "COMPLETED" | "WITHDRAWN" | "SUSPENDED";
export type LessonProgressStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
export type LearningChannel = "WEB" | "USSD" | "IVR" | "MOBILE";

export interface BackendEnrollment {
  id: string;
  userId: string;
  courseId: string;
  status: EnrollmentStatus;
  enrolledAt: string;
  completedAt: string | null;
  course?: { id: string; title: string; estimatedDurationMinutes: number; status: string };
}

export interface BackendLessonProgress {
  id: string;
  userId: string;
  courseId: string;
  moduleId: string;
  lessonId: string;
  status: LessonProgressStatus;
  progressPercentage: number;
  timeSpentSeconds: number;
  startedAt: string | null;
  lastAccessedAt: string | null;
  completedAt: string | null;
  lastChannel: LearningChannel | null;
}

export interface CourseProgressPayload {
  enrollmentId: string;
  courseId: string;
  totalLessons: number;
  completedLessons: number;
  completionPercentage: number;
  lessons: BackendLessonProgress[];
}

/** UI enrolment row kept compatible with previous mock shape. */
export interface LearnerEnrollment {
  course_id: string;
  enrollment_id: string;
  status: EnrollmentStatus;
  source: "self" | "assignment";
  assigned_by?: string;
  due_at?: string | null;
  enrolled_at: string;
}

export interface LearnerProgressRow {
  lesson_id: string;
  course_id: string;
  status: "completed" | "in_progress" | "not_started";
  channel: "web" | "ussd" | "ivr" | "mobile";
  completed_at: string | null;
  percentage: number;
}

export interface LearnerRecord {
  enrollments: LearnerEnrollment[];
  progress: LearnerProgressRow[];
}

const difficultyLabel: Record<string, string> = {
  BEGINNER: "Intangiriro",
  INTERMEDIATE: "Hagati",
  ADVANCED: "Byihuse",
};

const CROP_SLUGS: Record<string, string> = {
  tomato: "tomato",
  inyanya: "tomato",
  cabbage: "cabbage",
  amashu: "cabbage",
  carrot: "carrot",
  karoti: "carrot",
};

function cropVegetable(crop: AdminCourse["crop"] | undefined) {
  if (!crop) return null;
  const raw = (crop.code || crop.nameEn || "").toLowerCase().replace(/\s+/g, "-");
  const slug = CROP_SLUGS[raw] ?? raw;
  return {
    slug,
    name_rw: crop.nameRw || slug,
    name_en: crop.nameEn || slug,
    sort_order: 0,
  };
}

function mapLesson(lesson: CourseLesson, body = ""): Lesson {
  return {
    id: lesson.id,
    title: lesson.title,
    summary: lesson.description ?? "",
    body: body || lesson.mainContent || lesson.description || "",
    example: "",
    key_points: lesson.learningObjectives ?? [],
    objectives: lesson.learningObjectives ?? [],
    narration: "",
    illustration: "",
    scenes: [],
    duration_minutes: lesson.estimatedDurationMinutes ?? 10,
    sort_order: lesson.displayOrder ?? 0,
    audio_url: null,
    video_url: null,
  };
}

export function mapCourseSummary(course: AdminCourse, modules: Module[] = []): Course {
  const weeks = Math.max(1, Math.round((course.estimatedDurationMinutes || 60) / (7 * 10)));
  return {
    id: course.id,
    slug: course.id,
    title: course.title,
    description: course.shortDescription || course.detailedDescription,
    level: difficultyLabel[course.difficulty] ?? course.difficulty,
    objectives: course.learningObjectives ?? [],
    duration_weeks: weeks,
    estimated_minutes: course.estimatedDurationMinutes,
    vegetables: cropVegetable(course.crop),
    course_modules: modules,
  };
}

type CatalogueModulePayload = CourseModule & { lessons?: CourseLesson[] };

function mapModulesWithLessons(modules: CatalogueModulePayload[]): Module[] {
  return [...modules]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((module) => ({
      id: module.id,
      title: module.title,
      sort_order: module.displayOrder,
      lessons: [...(module.lessons ?? [])]
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((lesson) => mapLesson(lesson)),
    }));
}

async function fetchCourseWithModulesAuthenticated(courseId: string): Promise<Course> {
  const course = await sessionGet<AdminCourse>(`courses/${courseId}`);
  const modules = await sessionGet<CourseModule[]>(`courses/${courseId}/modules`);
  const withLessons: Module[] = [];
  for (const module of [...modules].sort((a, b) => a.displayOrder - b.displayOrder)) {
    const lessons = await sessionGet<CourseLesson[]>(`modules/${module.id}/lessons`);
    withLessons.push({
      id: module.id,
      title: module.title,
      sort_order: module.displayOrder,
      lessons: [...lessons]
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((lesson) => mapLesson(lesson)),
    });
  }
  return mapCourseSummary(course, withLessons);
}

async function fetchCourseWithModulesPublic(courseId: string): Promise<Course> {
  const detail = await publicCatalogueCourse<AdminCourse & { modules: CatalogueModulePayload[] }>(
    courseId,
  );
  return mapCourseSummary(detail, mapModulesWithLessons(detail.modules ?? []));
}

export async function fetchCourseWithModules(
  courseId: string,
  authenticated: boolean,
): Promise<Course> {
  if (authenticated) return fetchCourseWithModulesAuthenticated(courseId);
  return fetchCourseWithModulesPublic(courseId);
}

async function listVisibleCourses(authenticated: boolean): Promise<AdminCourse[]> {
  if (authenticated) {
    try {
      return await sessionGetAll<AdminCourse>("courses", { status: "PUBLISHED" });
    } catch {
      // Session blip / auth limiter — keep Amasomo usable from the public catalogue.
      const page = await publicCatalogue<AdminCourse>({ page: 1, limit: 100 });
      return Array.isArray(page?.data) ? page.data : [];
    }
  }
  const page = await publicCatalogue<AdminCourse>({ page: 1, limit: 100 });
  return Array.isArray(page?.data) ? page.data : [];
}

export function coursesQuery(authenticated: boolean) {
  return queryOptions({
    queryKey: ["courses", authenticated ? "auth" : "public"] as const,
    queryFn: async () => {
      const rows = await listVisibleCourses(authenticated);
      return (rows ?? [])
        .map((course) => mapCourseSummary(course))
        .sort((a, b) => (a.vegetables?.sort_order ?? 0) - (b.vegetables?.sort_order ?? 0));
    },
  });
}

export function courseDetailQuery(
  courseId: string | undefined,
  enabled: boolean,
  authenticated = true,
) {
  return queryOptions({
    queryKey: ["course-detail", courseId, authenticated ? "auth" : "public"] as const,
    enabled: !!courseId && enabled,
    queryFn: () => fetchCourseWithModules(courseId!, authenticated),
  });
}

function mapChannel(channel: LearningChannel | null | undefined): LearnerProgressRow["channel"] {
  switch (channel) {
    case "USSD":
      return "ussd";
    case "IVR":
      return "ivr";
    case "MOBILE":
      return "mobile";
    default:
      return "web";
  }
}

function mapProgressStatus(status: LessonProgressStatus): LearnerProgressRow["status"] {
  if (status === "COMPLETED") return "completed";
  if (status === "IN_PROGRESS") return "in_progress";
  return "not_started";
}

export async function fetchLearnerRecord(userId: string): Promise<LearnerRecord> {
  const enrollments = await sessionGetAll<BackendEnrollment>("enrollments", { userId });
  const progress: LearnerProgressRow[] = [];
  for (const enrollment of enrollments) {
    if (enrollment.status === "WITHDRAWN") continue;
    try {
      const rollup = await sessionGet<CourseProgressPayload>(`enrollments/${enrollment.id}/progress`);
      for (const lesson of rollup.lessons ?? []) {
        progress.push({
          lesson_id: lesson.lessonId,
          course_id: lesson.courseId,
          status: mapProgressStatus(lesson.status),
          channel: mapChannel(lesson.lastChannel),
          completed_at: lesson.completedAt,
          percentage: lesson.progressPercentage,
        });
      }
    } catch {
      // Progress endpoint may 404 for brand-new enrollments with no lessons yet.
    }
  }
  return {
    enrollments: enrollments.map((row) => ({
      course_id: row.courseId,
      enrollment_id: row.id,
      status: row.status,
      source: "self",
      enrolled_at: row.enrolledAt,
    })),
    progress,
  };
}

export function myLearningQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ["my-learning", userId] as const,
    enabled: !!userId,
    queryFn: async () => {
      try {
        return await fetchLearnerRecord(userId!);
      } catch {
        return { enrollments: [], progress: [] };
      }
    },
  });
}

export async function enrollInCourse(courseId: string): Promise<BackendEnrollment> {
  return sessionApi<BackendEnrollment>("POST", `courses/${courseId}/enrollments`, { body: {} });
}

export async function saveLessonProgress(
  lessonId: string,
  progressPercentage: number,
  channel: LearningChannel = "WEB",
): Promise<BackendLessonProgress> {
  return sessionApi<BackendLessonProgress>("PUT", `lessons/${lessonId}/progress`, {
    body: { progressPercentage, channel },
  });
}

export async function fetchLessonContent(lessonId: string) {
  return sessionGet<{
    id: string;
    courseId: string;
    moduleId: string;
    title: string;
    description: string | null;
    mainContent: string | null;
    learningObjectives: string[];
    estimatedDurationMinutes: number;
    resources: { id: string; title: string; resourceType: string; contentRef: string }[];
  }>(`lessons/${lessonId}/content`);
}

export type { Paginated };
