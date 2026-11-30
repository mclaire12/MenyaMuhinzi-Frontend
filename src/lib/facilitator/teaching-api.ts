import { queryOptions } from "@tanstack/react-query";
import { sessionApi, sessionGet } from "@/lib/api/session-api";

export type TeachingMaterialStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";

export interface TeachingSection {
  id: string;
  title: string;
  body: string;
  kind?: string;
}

export interface TeachingMaterial {
  id: string;
  title: string;
  topic: string;
  audience: string;
  durationMinutes: number;
  language: "rw" | "en";
  crop: { id: string; code: string; nameEn: string; nameRw: string } | null;
  sections: TeachingSection[];
  status: TeachingMaterialStatus;
  groups: { id: string; name: string }[];
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeachingDraft {
  title: string;
  topic: string;
  audience: string;
  durationMinutes: number;
  language: "rw" | "en";
  cropId: string | null;
  sections: TeachingSection[];
}

export function myTeachingMaterialsQuery() {
  return queryOptions({
    queryKey: ["teaching-materials", "mine"] as const,
    queryFn: () => sessionGet<TeachingMaterial[]>("teaching-materials"),
  });
}

export function teachingMaterialQuery(id: string | undefined) {
  return queryOptions({
    queryKey: ["teaching-materials", id] as const,
    enabled: !!id,
    queryFn: () => sessionGet<TeachingMaterial>(`teaching-materials/${id}`),
  });
}

export function farmerTeachingMaterialsQuery() {
  return queryOptions({
    queryKey: ["teaching-materials", "for-me"] as const,
    queryFn: () => sessionGet<TeachingMaterial[]>("teaching-materials/for-me"),
  });
}

export async function generateTeaching(input: {
  topic: string;
  durationMinutes: number;
  cropId?: string | null;
  audience?: string | null;
  language?: "rw" | "en";
  objectives?: string | null;
  instructions?: string | null;
}) {
  const body: Record<string, unknown> = {
    topic: input.topic,
    durationMinutes: input.durationMinutes,
  };
  if (input.cropId) body["cropId"] = input.cropId;
  if (input.audience) body["audience"] = input.audience;
  if (input.language) body["language"] = input.language;
  if (input.objectives) body["objectives"] = input.objectives;
  if (input.instructions) body["instructions"] = input.instructions;
  return sessionApi<TeachingDraft>("POST", "teaching-materials/generate", { body });
}

export async function createTeachingMaterial(body: {
  title: string;
  topic: string;
  audience: string;
  durationMinutes: number;
  language?: "rw" | "en";
  cropId?: string | null;
  sections: TeachingSection[];
}) {
  return sessionApi<TeachingMaterial>("POST", "teaching-materials", { body });
}

export async function updateTeachingMaterial(
  id: string,
  body: Partial<{
    title: string;
    topic: string;
    audience: string;
    durationMinutes: number;
    language: "rw" | "en";
    cropId: string | null;
    sections: TeachingSection[];
  }>,
) {
  return sessionApi<TeachingMaterial>("PATCH", `teaching-materials/${id}`, { body });
}

export async function archiveTeachingMaterial(id: string) {
  return sessionApi<TeachingMaterial>("POST", `teaching-materials/${id}/archive`, { body: {} });
}

export async function restoreTeachingMaterial(id: string) {
  return sessionApi<TeachingMaterial>("POST", `teaching-materials/${id}/restore`, { body: {} });
}

export async function publishTeachingMaterial(id: string, groupIds: string[]) {
  return sessionApi<TeachingMaterial>("PUT", `teaching-materials/${id}/groups`, {
    body: { groupIds },
  });
}
