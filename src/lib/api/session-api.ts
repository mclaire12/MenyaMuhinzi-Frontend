import type { SessionApiMethod, SessionApiQuery } from "@/lib/api/session-api-routes";
import {
  bffPublicCatalogue,
  bffPublicCatalogueCourse,
  bffSessionApi,
} from "@/lib/auth/session-api-server-fns";
import { parseBffError } from "@/lib/auth/parse-bff-error";

/** Calls an allow-listed backend endpoint as the signed-in user (through the BFF). */
export async function sessionApi<T>(
  method: SessionApiMethod,
  path: string,
  options: { query?: SessionApiQuery; body?: unknown } = {},
): Promise<T> {
  const result = await bffSessionApi({
    data: {
      method,
      path,
      ...(options.query ? { query: options.query } : {}),
      ...(options.body !== undefined ? { body: options.body } : {}),
    },
  });
  return result as T;
}

export const sessionGet = <T>(path: string, query?: SessionApiQuery) =>
  sessionApi<T>("GET", path, query ? { query } : {});

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

/** Reads every page of a paginated list (bounded). */
export async function sessionGetAll<T>(path: string, query: SessionApiQuery = {}, maxPages = 10) {
  const rows: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const result = await sessionGet<Paginated<T>>(path, { ...query, page, limit: 100 });
    const pageRows = Array.isArray(result?.data) ? result.data : [];
    rows.push(...pageRows);
    const totalPages = result?.meta?.totalPages ?? 1;
    if (page >= totalPages) break;
  }
  return rows;
}

export async function publicCatalogue<T>(
  query: { page?: number; limit?: number; search?: string } = {},
): Promise<Paginated<T>> {
  return (await bffPublicCatalogue({ data: query })) as Paginated<T>;
}

export async function publicCatalogueCourse<T>(courseId: string): Promise<T> {
  return (await bffPublicCatalogueCourse({ data: { courseId } })) as T;
}

export function sessionErrorMessage(error: unknown, fallback: string): string {
  const parsed = parseBffError(error);
  if (parsed.status === 401) return "Your session has expired. Sign in again.";
  if (parsed.status === 403) return "You do not have permission to do this.";
  return parsed.message && parsed.code !== "unknown" ? parsed.message : fallback;
}
