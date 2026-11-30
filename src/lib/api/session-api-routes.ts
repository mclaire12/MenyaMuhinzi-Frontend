/**
 * Backend endpoints any signed-in user may call through the session BFF (`bffSessionApi`).
 * The backend still enforces roles and permissions with the caller's own access token.
 */
export type SessionApiMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

const SEGMENT = "[A-Za-z0-9_-]+";
const tail = `(?:/${SEGMENT}){0,5}`;

const SESSION_API_PREFIXES = [
  "courses",
  "modules",
  "lessons",
  "enrollments",
  "learning-sessions",
  "assessments",
  "assessment-questions",
  "assessment-attempts",
  "farmer/reports",
  "facilitator/reports",
  "facilitator/groups",
  "farmers",
  "facilitators",
  "crops",
  "notifications",
  "notification-preferences",
  "ai/assistants",
  "ai/conversations",
  "ai/requests",
  "teaching-materials",
  "admin/ussd/simulate",
  "admin/ivr/simulate",
  "admin/ivr/voice-quiz-attempts",
  "admin/ivr/speech",
] as const;

const ROUTE = new RegExp(
  `^(?:${SESSION_API_PREFIXES.map((prefix) => prefix.replace("/", "\\/")).join("|")})${tail}$`,
);

export const SESSION_API_METHODS: readonly SessionApiMethod[] = [
  "GET",
  "POST",
  "PATCH",
  "PUT",
  "DELETE",
];

/** True when `path` (no leading slash, no query) is allowed for the session portal proxy. */
export function isAllowedSessionApiPath(path: string): boolean {
  if (path.length > 220 || path.includes("..") || path.includes("//")) return false;
  return ROUTE.test(path);
}

export type SessionApiQuery = Record<string, string | number | boolean | undefined>;

export function sessionApiQueryString(query: SessionApiQuery | undefined): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}
