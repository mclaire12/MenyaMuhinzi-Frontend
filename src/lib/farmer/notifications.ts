import { queryOptions } from "@tanstack/react-query";
import { sessionApi, sessionGet, type Paginated } from "@/lib/api/session-api";

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  category: string;
  readAt: string | null;
  createdAt: string;
}

export function unreadCountQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ["notifications-unread", userId] as const,
    enabled: !!userId,
    queryFn: async () => {
      try {
        const result = await sessionGet<{ total: number }>("notifications/unread-count");
        return result?.total ?? 0;
      } catch {
        return 0;
      }
    },
  });
}

export function notificationsQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ["notifications", userId] as const,
    enabled: !!userId,
    queryFn: async () => {
      try {
        const page = await sessionGet<Paginated<AppNotification>>("notifications", {
          page: 1,
          limit: 50,
        });
        return Array.isArray(page?.data) ? page.data : [];
      } catch {
        return [];
      }
    },
  });
}

export async function markNotificationRead(id: string) {
  return sessionApi("POST", `notifications/${id}/read`, { body: {} });
}
