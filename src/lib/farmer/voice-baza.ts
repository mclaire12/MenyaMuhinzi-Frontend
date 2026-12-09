import { sessionApi } from "@/lib/api/session-api";
import {
  listAssistants,
  listMessages,
  postMessage,
  startConversation,
} from "@/lib/farmer/assistant";
import type { Recording } from "@/lib/basic-phone/voice";
import { recordingToWavBase64 } from "@/lib/basic-phone/voice";

/** Farmer voice → Kinyarwanda text (Gemini / Menya STT on the service). */
export async function transcribeFarmerVoice(recording: Recording): Promise<string> {
  const audio = await recordingToWavBase64(recording);
  const result = await sessionApi<{ text: string }>("POST", "admin/ivr/speech/transcribe", {
    body: { audioBase64: audio.base64, mimeType: audio.mimeType },
  });
  const text = result.text?.trim();
  if (!text) throw new Error("empty_transcript");
  return text;
}

/** One grounded question on the current lesson; waits for the assistant reply. */
export async function askAssistantOnLesson(lessonId: string, question: string): Promise<string> {
  const assistants = await listAssistants();
  const assistantId = assistants[0]?.id;
  if (!assistantId) throw new Error("no_assistant");

  const started = await startConversation(assistantId, question.slice(0, 80) || "Ikibazo");
  const posted = await postMessage(started.id, question, lessonId);

  if (posted.execution?.providerConfigured === false) {
    throw new Error(posted.execution.message || "assistant_unconfigured");
  }

  const deadline = Date.now() + 180_000;
  const after = new Date(posted.message.createdAt).getTime();
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const rows = await listMessages(started.id);
    const reply = rows.find(
      (row) => row.role === "ASSISTANT" && new Date(row.createdAt).getTime() >= after,
    );
    if (reply?.content.trim()) return reply.content.trim();
  }
  throw new Error("assistant_timeout");
}