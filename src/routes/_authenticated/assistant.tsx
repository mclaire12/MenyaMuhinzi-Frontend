import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, LoaderCircle, SquarePen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LearningFeedback } from "@/components/learning-ui";
import { LessonContent } from "@/components/farmer/lesson-content";
import { useAuth } from "@/hooks/use-auth";
import { myLearningQuery, coursesQuery } from "@/lib/learning";
import {
  listAssistants,
  listConversations,
  listMessages,
  postMessage,
  startConversation,
} from "@/lib/farmer/assistant";
import { sessionErrorMessage } from "@/lib/api/session-api";

export const Route = createFileRoute("/_authenticated/assistant")({
  validateSearch: (search: Record<string, unknown>): { course?: string; lesson?: string } => ({
    ...(typeof search["course"] === "string" ? { course: search["course"] } : {}),
    ...(typeof search["lesson"] === "string" ? { lesson: search["lesson"] } : {}),
  }),
  component: AssistantPage,
});

const samples = [
  "Nigute nahinga inyanya neza?",
  "Ni ryari nakwimurira ingemwe mu murima?",
  "Ni gute nakwirinda ibibazo mu buhinzi bw'amashu?",
];

function AssistantPage() {
  const { user, isAuthenticated } = useAuth();
  const search = Route.useSearch();
  const qc = useQueryClient();
  const coursesState = useQuery(coursesQuery(isAuthenticated));
  const mineState = useQuery(myLearningQuery(user?.id));
  const assistantsState = useQuery({
    queryKey: ["ai-assistants"],
    queryFn: listAssistants,
  });
  const conversationsState = useQuery({
    queryKey: ["ai-conversations"],
    queryFn: listConversations,
  });

  const enrolledIds = new Set(mineState.data?.enrollments.map((e) => e.course_id) ?? []);
  const courses = (coursesState.data ?? []).filter((c) => enrolledIds.has(c.id));
  const assistantId = assistantsState.data?.[0]?.id;

  const [activeId, setActiveId] = useState<string | null>(null);
  const [courseId, setCourseId] = useState(search.course ?? "");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const messagesState = useQuery({
    queryKey: ["ai-messages", activeId],
    enabled: !!activeId,
    queryFn: () => listMessages(activeId!),
    refetchInterval: busy ? 2000 : false,
  });

  const chosen = courseId || courses[0]?.id || "";
  const messages = messagesState.data ?? [];

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length, busy]);

  async function send(question: string) {
    if (!assistantId || !question.trim() || busy) return;
    setBusy(true);
    try {
      let conversationId = activeId;
      if (!conversationId) {
        const started = await startConversation(
          assistantId,
          question.trim().slice(0, 80) || "Ikibazo",
        );
        conversationId = started.id;
        setActiveId(started.id);
        await qc.invalidateQueries({ queryKey: ["ai-conversations"] });
      }
      const posted = await postMessage(conversationId, question.trim(), search.lesson);
      setText("");
      await qc.invalidateQueries({ queryKey: ["ai-messages", conversationId] });

      // Nest already knows Colab/RAG is down — don't wait minutes for a reply that won't come.
      if (posted.execution?.providerConfigured === false) {
        toast.error(
          posted.execution.message ||
            "Serivisi ya Colab (RAG) ntabwo yateguwe. / Colab model service is not configured.",
        );
        return;
      }

      // Poll until the assistant reply lands (Nest worker + Colab GPU RAG; cold start can be slow).
      const started = Date.now();
      while (Date.now() - started < 180_000) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const rows = await listMessages(conversationId);
        const hasReply = rows.some(
          (row) =>
            row.role === "ASSISTANT" &&
            new Date(row.createdAt).getTime() >= new Date(posted.message.createdAt).getTime(),
        );
        if (hasReply) break;
      }
      await qc.invalidateQueries({ queryKey: ["ai-messages", conversationId] });
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Ibibazo ntibyakunze. Ongera ugerageze."));
    } finally {
      setBusy(false);
    }
  }

  if (assistantsState.isLoading || conversationsState.isLoading) {
    return (
      <div className="page-width py-10" role="status">
        Birimo gufunguka…
      </div>
    );
  }

  if (assistantsState.isError) {
    return (
      <div className="page-width py-10">
        <LearningFeedback error retry={() => assistantsState.refetch()} />
      </div>
    );
  }

  if (!assistantId) {
    return (
      <div className="page-width farmer-page">
        <LearningFeedback
          title="Nta mufasha w'ubuhanga"
          text="Nta assistant ihari kuri konti yawe. Umuyobozi ashobora kuyishyiraho mu AI."
        />
      </div>
    );
  }

  return (
    <div className="page-width farmer-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow mb-2">UMUFASHA</p>
          <h1 className="text-3xl">Baza ikibazo</h1>
          <p className="mt-2 text-muted-foreground">
            Ibisubizo biva ku assistant ya MenyaMuhinzi (AI conversations).
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setActiveId(null);
            setText("");
          }}
        >
          <SquarePen aria-hidden />
          Ikiganiro gishya
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {courses.map((course) => (
          <button
            key={course.id}
            type="button"
            className={chosen === course.id ? "follow-pill" : "follow-pill"}
            data-follow={chosen === course.id ? "doing_well" : undefined}
            onClick={() => setCourseId(course.id)}
          >
            {course.title}
          </button>
        ))}
        {!courses.length && (
          <Button asChild variant="link" className="px-0">
            <Link to="/courses">Banza wiyandikishe ku isomo</Link>
          </Button>
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[220px_1fr]">
        <aside className="space-y-2">
          {(conversationsState.data ?? []).map((thread) => (
            <button
              key={thread.id}
              type="button"
              className={`block w-full rounded-lg border px-3 py-2 text-left text-sm ${
                activeId === thread.id ? "border-primary bg-secondary" : ""
              }`}
              onClick={() => setActiveId(thread.id)}
            >
              {thread.title || "Ikiganiro"}
            </button>
          ))}
        </aside>
        <section className="rounded-xl border p-4">
          <div className="min-h-[280px] space-y-3">
            {!activeId && !messages.length && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Gerageza:</p>
                {samples.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="block text-left text-sm text-primary underline"
                    onClick={() => void send(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>
            )}
            {messages.map((message) => (
              <div
                key={message.id}
                className={`rounded-lg px-3 py-2 text-sm ${
                  message.role === "USER" ? "bg-secondary ml-8" : "bg-muted mr-8"
                }`}
              >
                {message.role === "USER" ? (
                  message.content
                ) : (
                  // Structured answer: direct answer, key points, advice and warning — no raw symbols.
                  <LessonContent markdown={message.content} size="sm" />
                )}
              </div>
            ))}
            {busy && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <LoaderCircle className="size-4 animate-spin" aria-hidden />
                Turimo gushaka igisubizo… bishobora gufata umwanya (GPU).
              </p>
            )}
            <div ref={bottom} />
          </div>
          <form
            className="mt-4 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void send(text);
            }}
          >
            <input
              className="farmer-search flex-1"
              value={text}
              placeholder="Andika ikibazo cyawe…"
              onChange={(event) => setText(event.target.value)}
            />
            <Button type="submit" disabled={busy || !text.trim()}>
              <ArrowUp aria-hidden />
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
