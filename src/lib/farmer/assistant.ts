import { sessionApi, sessionGet, sessionGetAll, type Paginated } from "@/lib/api/session-api";

export interface AiAssistant {
  id: string;
  name: string;
  description?: string | null;
}

export interface AiConversation {
  id: string;
  title: string | null;
  assistantId: string;
  updatedAt: string;
  createdAt: string;
}

export interface AiMessage {
  id: string;
  role: "USER" | "ASSISTANT" | "SYSTEM" | string;
  content: string;
  createdAt: string;
}

export async function listAssistants() {
  return sessionGetAll<AiAssistant>("ai/assistants");
}

export async function listConversations() {
  return sessionGetAll<AiConversation>("ai/conversations");
}

export async function startConversation(assistantId: string, title?: string) {
  return sessionApi<AiConversation>("POST", "ai/conversations", {
    body: { assistantId, title },
  });
}

export async function listMessages(conversationId: string) {
  const page = await sessionGet<Paginated<AiMessage> | { data: AiMessage[] }>(
    `ai/conversations/${conversationId}/messages`,
    { page: 1, limit: 100 },
  );
  return Array.isArray(page) ? page : "data" in page ? page.data : [];
}

/**
 * Asks the shared farmer assistant (same one as phone calls). With `lessonId`, the lesson
 * the farmer opened the chat from is given to the assistant as context.
 */
export async function postMessage(conversationId: string, content: string, lessonId?: string) {
  return sessionApi<{
    message: AiMessage;
    request?: { id: string; status: string };
    execution?: { providerConfigured: boolean; message: string };
  }>("POST", `ai/conversations/${conversationId}/messages`, {
    body: { content, ...(lessonId ? { lessonId } : {}) },
  });
}
