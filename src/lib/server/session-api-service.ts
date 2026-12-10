import {
  isAllowedSessionApiPath,
  sessionApiQueryString,
  type SessionApiMethod,
  type SessionApiQuery,
} from "../api/session-api-routes";
import { obtainAccessTokenFromSession } from "./auth-service";
import { createBackendClient } from "./backend-client";
import { BffAuthError } from "./bff-error";
import { stripSensitive } from "./admin-api-service";

let clientFactory = () => createBackendClient();

/** @internal */
export function setSessionApiBackendClientFactory(factory: typeof clientFactory): void {
  clientFactory = factory;
}

/** @internal */
export function resetSessionApiBackendClientFactory(): void {
  clientFactory = () => createBackendClient();
}

/**
 * A basic-phone voice turn transcribes the farmer's recording, then the AI answers, and the
 * lesson voice is synthesised: together this often takes longer than the default 15 s, which
 * used to cut the call off. Only these voice endpoints get the longer limit.
 */
const VOICE_TIMEOUT_MS = 150_000;
const isVoicePath = (path: string) =>
  path === "admin/ivr/simulate" || path.startsWith("admin/ivr/speech");

export async function callSessionApiFromSession(input: {
  method: SessionApiMethod;
  path: string;
  query?: SessionApiQuery | undefined;
  body?: unknown;
}): Promise<unknown> {
  if (!isAllowedSessionApiPath(input.path)) {
    throw new BffAuthError("Igikorwa nticyemewe.", { code: "forbidden", status: 403 });
  }
  const accessToken = await obtainAccessTokenFromSession();
  const payload = await clientFactory().adminCall(
    accessToken,
    input.method,
    `${input.path}${sessionApiQueryString(input.query)}`,
    input.method === "GET" || input.method === "DELETE" ? undefined : (input.body ?? {}),
    isVoicePath(input.path) ? VOICE_TIMEOUT_MS : undefined,
  );
  return stripSensitive(payload);
}

/** Unauthenticated public catalogue (landing / courses index when signed out). */
export async function callPublicCatalogue(query?: SessionApiQuery): Promise<unknown> {
  try {
    const payload = await clientFactory().publicGet(
      `courses/catalogue${sessionApiQueryString(query)}`,
    );
    return stripSensitive(payload);
  } catch {
    // Soft fallback while the catalogue route is rolling out.
    return { data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 0 } };
  }
}

/** Public platform course with modules and lesson outline (marketing course page). */
export async function callPublicCatalogueCourse(courseId: string): Promise<unknown> {
  const payload = await clientFactory().publicGet(`courses/catalogue/${courseId}`);
  return stripSensitive(payload);
}
