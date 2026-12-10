import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SESSION_API_METHODS, isAllowedSessionApiPath } from "@/lib/api/session-api-routes";
import { serializeBffAuthFailure } from "@/lib/auth/parse-bff-error";

const inputSchema = z.object({
  method: z.enum(SESSION_API_METHODS as [string, ...string[]]),
  path: z
    .string()
    .trim()
    .min(1)
    .max(220)
    .refine(isAllowedSessionApiPath, "Endpoint not available through the session portal"),
  query: z
    .record(z.string(), z.union([z.string().max(500), z.number(), z.boolean()]).optional())
    .optional(),
  body: z.unknown().optional(),
});

/**
 * Signed-in user → backend through the BFF. Browser never sees tokens.
 * State-changing calls also pass the Origin check.
 */
export const bffSessionApi = createServerFn({ method: "POST" })
  .validator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data }) => {
    if (data.method !== "GET") {
      const { assertBffStateChangeOrigin } = await import("@/lib/server/auth-middleware");
      await assertBffStateChangeOrigin();
    }
    const { callSessionApiFromSession } = await import("@/lib/server/session-api-service");
    try {
      return (await callSessionApiFromSession({
        method: data.method as "GET",
        path: data.path,
        query: data.query,
        body: data.body,
      })) as never;
    } catch (error) {
      const { BffAuthError } = await import("@/lib/server/bff-error");
      if (error instanceof BffAuthError) throw serializeBffAuthFailure(error);
      throw error;
    }
  });

const catalogueSchema = z
  .object({
    page: z.number().int().min(1).optional(),
    limit: z.number().int().min(1).max(100).optional(),
    search: z.string().max(100).optional(),
  })
  .optional();

/** Public published courses for marketing pages (no session required). */
export const bffPublicCatalogue = createServerFn({ method: "GET" })
  .validator((data: unknown) => catalogueSchema.parse(data ?? {}))
  .handler(async ({ data }) => {
    const { callPublicCatalogue } = await import("@/lib/server/session-api-service");
    return (await callPublicCatalogue(data ?? undefined)) as never;
  });

const catalogueCourseSchema = z.object({
  courseId: z.string().uuid(),
});

/** Public catalogue course detail (modules + lesson metadata, no session). */
export const bffPublicCatalogueCourse = createServerFn({ method: "GET" })
  .validator((data: unknown) => catalogueCourseSchema.parse(data ?? {}))
  .handler(async ({ data }) => {
    const { callPublicCatalogueCourse } = await import("@/lib/server/session-api-service");
    return (await callPublicCatalogueCourse(data.courseId)) as never;
  });
