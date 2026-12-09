import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, LoaderCircle, SquarePen } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LearningFeedback } from "@/components/learning-ui";
import { LessonContent } from "@/components/farmer/lesson-content";
import { useAuth } from "@/hooks/use-auth";
import { coursesQuery, myLearningQuery } from "@/lib/learning";
import {
  listAssistants,
  listConversations,
  listMessages,
  postMessage,
  startConversation,
} from "@/lib/farmer/assistant";
import { sessionErrorMessage } from "@/lib/api/session-api";

const samples = [
  "Nigute nahinga inyanya neza?",
  "Ni ryari nakwimurira ingemwe mu murima?",
  "Ni gute nakwirinda ibibazo mu buhinzi bw'amashu?",
];

export type FarmerAssistantChatProps = {
  /** Course the farmer is learning (pre-selected in the picker). */
  initialCourseId?: string;
  /** Current lesson id — sent with each question for grounded answers. */
  lessonId?: string;
  /** Tighter layout for the slide-over panel (hides thread list on narrow viewports). */
  variant?: "page" | "panel";
};

export function FarmerAssistantChat({
  initialCourseId,
  lessonId,
  variant = "panel",
}: FarmerAssistantChatProps) {
  const { user, isAuthenticated } = useAuth();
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
  const [courseId, setCourseId] = useState(initialCourseId ?? "");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialCourseId) setCourseId(initialCourseId);
  }, [initialCourseId]);

  const messagesState = useQuery({
    queryKey: ["ai-messages", activeId],
    enabled: !!activeId,
    queryFn: () => listMessages(activeId!),
    refetchInterval: busy ? 2000 : false,
  });

  const chosen = courseId || courses[0]?.id || "";
  const messages = messagesState.data ?? [];
  const showSidebar = variant === "page";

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
      const posted = await postMessage(conversationId, question.trim(), lessonId);
      setText("");
      await qc.invalidateQueries({ queryKey: ["ai-messages", conversationId] });

      if (posted.execution?.providerConfigured === false) {
        toast.error(
          posted.execution.message ||
            "Serivisi ya Colab (RAG) ntabwo yateguwe. / Colab model service is not configured.",
        );
        return;
      }

      const pollStart = Date.now();
      while (Date.now() - pollStart < 180_000) {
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
      <div className="py-6" role="status">
        Birimo gufunguka…
      </div>
    );
  }

  if (assistantsState.isError) {
    return <LearningFeedback error retry={() => assistantsState.refetch()} />;
  }

  if (!assistantId) {
    return (
      <LearningFeedback
        title="Nta mufasha w'ubuhanga"
        text="Nta assistant ihari kuri konti yawe. Umuyobozi ashobora kuyishyiraho mu AI."
      />
    );
  }

  const shellClass =
    variant === "page"
      ? "baza-shell"
      : "baza-shell baza-shell-panel grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)]";

  return (
    <div className={shellClass}>
      {showSidebar || variant === "panel" ? (
        <aside className={`baza-side ${variant === "panel" ? "hidden lg:flex" : ""}`}>
          <Button
            type="button"
            variant="ghost"
            className="baza-new"
            onClick={() => {
              setActiveId(null);
              setText("");
            }}
          >
            <SquarePen aria-hidden />
            Ikiganiro gishya
          </Button>
          <div className="baza-list">
            {(conversationsState.data ?? []).length === 0 && (
              <p className="baza-empty-list text-sm">Nta biganiro byabanje.</p>
            )}
            {(conversationsState.data ?? []).map((thread) => (
              <button
                key={thread.id}
                type="button"
                className={activeId === thread.id ? "is-on" : ""}
                onClick={() => setActiveId(thread.id)}
              >
                {thread.title || "Ikiganiro"}
              </button>
            ))}
          </div>
        </aside>
      ) : null}

      <section className="baza-main min-h-0">
        <div className="flex flex-wrap gap-2 border-b px-4 py-3">
          {courses.map((course) => (
            <button
              key={course.id}
              type="button"
              className="follow-pill"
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

        {!activeId && !messages.length ? (
          <div className="baza-empty">
            <div>
              <p className="eyebrow mb-2">UMUFASHA</p>
              <h2 className="text-2xl">Baza ikibazo</h2>
              <p className="baza-note mt-2">
                Ubaze ku isomo urimo; ibisubizo bishingira ku MenyaMuhinzi AI.
              </p>
            </div>
            <div className="baza-suggestions">
              <p className="text-sm text-muted-foreground">Gerageza:</p>
              {samples.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  className="text-sm underline"
                  onClick={() => void send(sample)}
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="baza-thread">
            {messages.map((message) => (
              <div key={message.id} className="baza-turn">
                {message.role === "USER" ? (
                  <p className="baza-user text-sm">{message.content}</p>
                ) : (
                  <div className="baza-bot text-sm">
                    <LessonContent markdown={message.content} size="sm" />
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <LoaderCircle className="size-4 animate-spin" aria-hidden />
                Turimo gushaka igisubizo…
              </p>
            )}
            <div ref={bottom} />
          </div>
        )}

        <div className="baza-dock">
          <form
            className="baza-composer"
            onSubmit={(event) => {
              event.preventDefault();
              void send(text);
            }}
          >
            <input
              className="farmer-search flex-1 border-0 bg-transparent"
              value={text}
              placeholder="Andika ikibazo cyawe…"
              onChange={(event) => setText(event.target.value)}
              aria-label="Ikibazo"
            />
            <Button type="submit" size="icon" disabled={busy || !text.trim()}>
              <ArrowUp aria-hidden />
            </Button>
          </form>
        </div>
      </section>
    </div>
  );
}