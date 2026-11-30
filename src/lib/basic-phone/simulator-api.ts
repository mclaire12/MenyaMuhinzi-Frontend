import { sessionApi, sessionGet, sessionGetAll } from "@/lib/api/session-api";
import type { BackendEnrollment } from "@/lib/learning/backend";

export interface UssdSimulateResult {
  sessionId: string;
  message: string;
  continueSession: boolean;
  farmer: { id: string; phoneNumber: string; fullName?: string } | null;
}

export interface IvrSimulateResult {
  sessionId: string;
  message: string;
  continueSession: boolean;
  audioUnavailable: boolean;
  farmer: { id: string; phoneNumber: string; fullName?: string } | null;
}

export interface BasicPhoneFarmerRow {
  userId: string;
  fullName: string;
  phoneNumber: string;
  status: string;
  farmerType: "SMARTPHONE" | "BASIC_PHONE";
}

/** Admin list of basic-phone farmers for the simulator picker. */
export async function listBasicPhoneFarmers(): Promise<BasicPhoneFarmerRow[]> {
  const rows = await sessionGetAll<BasicPhoneFarmerRow>("farmers", {
    farmerType: "BASIC_PHONE",
    status: "ACTIVE",
  });
  return rows;
}

export async function simulateUssd(input: {
  phoneNumber: string;
  text?: string;
  sessionId?: string;
}): Promise<UssdSimulateResult> {
  return sessionApi<UssdSimulateResult>("POST", "admin/ussd/simulate", { body: input });
}

export async function simulateIvr(input: {
  phoneNumber: string;
  digits?: string;
  sessionId?: string;
}): Promise<IvrSimulateResult> {
  return sessionApi<IvrSimulateResult>("POST", "admin/ivr/simulate", { body: input });
}

export async function farmerEnrollmentsFor(userId: string): Promise<BackendEnrollment[]> {
  return sessionGetAll<BackendEnrollment>("enrollments", { userId });
}

export async function unreadNotifications() {
  return sessionGet<{ total: number; byCategory: { category: string; count: number }[] }>(
    "notifications/unread-count",
  );
}
