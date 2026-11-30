import { queryOptions } from "@tanstack/react-query";
import type { CurrentUserResponse, Language } from "@/lib/api/types";
import { bffGetFacilitatorDashboard } from "@/lib/auth/facilitator-dashboard-server-fns";

/** Signed-in facilitator profile used by the portal shell. */
export interface Facilitator {
  id: string;
  accountId: string;
  name: string;
  email: string;
  phone: string;
  title: string;
  organisation: string;
  qualification: string;
  yearsOfExperience: number;
  district: string;
  specialties: string[];
  language: Language;
  notifications: {
    reviewDecisions: boolean;
    farmerQuestions: boolean;
    weeklySummary: boolean;
    smsAlerts: boolean;
  };
  responsibilities: string[];
}

/** Facilitator dashboard figures for the last `days` days, read from the backend. */
export function facilitatorDashboardQueryOptions(days: number, enabled: boolean) {
  return queryOptions({
    queryKey: ["facilitator-dashboard", days] as const,
    queryFn: () => {
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      start.setUTCDate(start.getUTCDate() - (days - 1));
      return bffGetFacilitatorDashboard({ data: { startDate: start.toISOString() } });
    },
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}

/** Portal profile built from the signed-in user's backend account. */
export function facilitatorFromAccount(user: CurrentUserResponse): Facilitator {
  return {
    id: user.id,
    accountId: user.id,
    name: user.fullName,
    email: user.email ?? "",
    phone: user.phoneNumber,
    title: user.facilitatorProfile?.professionalTitle ?? "Facilitator",
    organisation: user.facilitatorProfile?.organization ?? "",
    qualification: "",
    yearsOfExperience: 0,
    district: user.location?.district ?? "",
    specialties: [],
    language: user.preferredLanguage,
    notifications: {
      reviewDecisions: true,
      farmerQuestions: true,
      weeklySummary: false,
      smsAlerts: false,
    },
    responsibilities: [],
  };
}
