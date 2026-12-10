import { sessionApi, sessionGet } from "@/lib/api/session-api";

export interface AssessmentQuestion {
  id: string;
  text: string;
  questionType: "MULTIPLE_CHOICE" | "TRUE_FALSE" | "SHORT_ANSWER" | string;
  options?: { id: string; text: string }[] | null;
  displayOrder: number;
}

export function questionPrompt(question: AssessmentQuestion) {
  return question.text || "";
}

export interface Assessment {
  id: string;
  title: string;
  courseId: string | null;
  passingScore: number;
  questions?: AssessmentQuestion[];
}

export interface AttemptAnswerResult {
  questionId: string;
  response: unknown;
  awardedMarks: number | null;
  correctAnswer?: unknown;
  explanation?: string | null;
}

export interface AttemptResult {
  id: string;
  percentage: number | null;
  passed: boolean | null;
  status: string;
  score?: number | null;
  maxScore?: number | null;
  answers?: AttemptAnswerResult[];
}

export async function listCourseAssessments(courseId: string) {
  return sessionGet<Assessment[]>("assessments", { courseId });
}

export async function getAssessment(id: string) {
  return sessionGet<Assessment>(`assessments/${id}`);
}

export async function startAttempt(assessmentId: string) {
  return sessionApi<{ id: string }>("POST", `assessments/${assessmentId}/attempts`, { body: {} });
}

export async function submitAttempt(
  attemptId: string,
  answers: {
    questionId: string;
    textAnswer?: string;
    selectedOptionId?: string;
    booleanAnswer?: boolean;
  }[],
) {
  return sessionApi<AttemptResult>("POST", `assessment-attempts/${attemptId}/submit`, {
    body: { answers },
  });
}
