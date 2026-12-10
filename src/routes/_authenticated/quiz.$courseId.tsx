import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LearningFeedback } from "@/components/learning-ui";
import { useAuth } from "@/hooks/use-auth";
import { courseDetailQuery, myLearningQuery } from "@/lib/learning";
import {
  getAssessment,
  listCourseAssessments,
  questionPrompt,
  startAttempt,
  submitAttempt,
  type AttemptResult,
} from "@/lib/farmer/assessments";
import { sessionErrorMessage } from "@/lib/api/session-api";

export const Route = createFileRoute("/_authenticated/quiz/$courseId")({ component: QuizPage });

function QuizPage() {
  const { courseId } = Route.useParams();
  const { user } = useAuth();
  const courseState = useQuery(courseDetailQuery(courseId, true));
  const mineState = useQuery(myLearningQuery(user?.id));
  const assessmentsState = useQuery({
    queryKey: ["assessments", courseId],
    queryFn: () => listCourseAssessments(courseId),
  });
  const assessmentId = assessmentsState.data?.[0]?.id;
  const detailState = useQuery({
    queryKey: ["assessment", assessmentId],
    enabled: !!assessmentId,
    queryFn: () => getAssessment(assessmentId!),
  });

  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [busy, setBusy] = useState(false);

  if (courseState.isLoading || mineState.isLoading || assessmentsState.isLoading) {
    return (
      <div className="page-width py-10" role="status">
        Birimo gufunguka…
      </div>
    );
  }
  if (courseState.isError || assessmentsState.isError) {
    return (
      <div className="page-width py-10">
        <LearningFeedback
          error
          retry={() => {
            courseState.refetch();
            assessmentsState.refetch();
          }}
        />
      </div>
    );
  }

  const course = courseState.data;
  if (!course) {
    return <LearningFeedback title="Isuzumabumenyi ntiribonetse" text="Subira ku masomo." />;
  }
  const enrolled = !!mineState.data?.enrollments.some((e) => e.course_id === courseId);
  const questions = [...(detailState.data?.questions ?? [])].sort(
    (a, b) => a.displayOrder - b.displayOrder,
  );

  function choose(id: string, value: string) {
    setAnswers((current) => ({ ...current, [id]: value }));
  }

  async function finish() {
    if (!assessmentId) return;
    if (questions.some((question) => !answers[question.id]?.trim())) {
      toast.error("Saba ibibazo byose.");
      return;
    }
    setBusy(true);
    try {
      const attempt = await startAttempt(assessmentId);
      const payload = questions.map((question) => {
        const raw = answers[question.id] ?? "";
        if (question.questionType === "SHORT_ANSWER") {
          return { questionId: question.id, textAnswer: raw };
        }
        if (question.questionType === "TRUE_FALSE") {
          const option = question.options?.find((item) => item.id === raw);
          const truthy = /true|yego|oui/i.test(option?.text ?? raw);
          return { questionId: question.id, booleanAnswer: truthy };
        }
        return { questionId: question.id, selectedOptionId: raw };
      });
      const submitted = await submitAttempt(attempt.id, payload);
      setResult(submitted);
      toast.success("Ibisubizo byoherejwe.");
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Ntibishoboye kohereza ibisubizo."));
    } finally {
      setBusy(false);
    }
  }

  const current = questions[step];
  return (
    <div className="page-width farmer-page">
      <Button asChild variant="link" className="px-0">
        <Link to="/courses/$slug" params={{ slug: course.slug }}>
          <ArrowLeft aria-hidden />
          {course.title}
        </Link>
      </Button>
      <p className="eyebrow mt-4">GERAGEZA UBWITONDO</p>
      <h1 className="text-3xl">Isuzumabumenyi</h1>
      <p className="mt-2 text-muted-foreground">
        Ibibazo biva ku isuzumabumenyi ryemewe kuri serivisi.
      </p>
      {!enrolled ? (
        <LearningFeedback
          title="Banza wiyandikishe"
          text="Iyandikishe kuri iri somo mbere yo gusubiza."
        />
      ) : !assessmentId ? (
        <LearningFeedback title="Nta bibazo" text="Iri somo ntirifite isuzumabumenyi." />
      ) : detailState.isLoading ? (
        <p role="status">Birimo gufunguka…</p>
      ) : result ? (
        <section className="quiz-result">
          <p className="text-5xl font-bold text-primary">{result.percentage ?? 0}%</p>
          <p>
            {result.passed
              ? "Wakoze neza — watsinze isuzumabumenyi."
              : result.passed === false
                ? "Ongera usome amasomo, hanyuma wongere."
                : "Ibisubizo byawe birimo gusuzumwa."}
          </p>
          {result.answers?.length ? (
            <ul className="quiz-review">
              {questions.map((question) => {
                const row = result.answers!.find((item) => item.questionId === question.id);
                const picked = (question.options ?? []).find((item) => item.id === row?.response);
                const correct = (question.options ?? []).find((item) => item.id === row?.correctAnswer);
                const ok = (row?.awardedMarks ?? 0) > 0;
                return (
                  <li key={question.id} data-ok={ok ? "true" : "false"}>
                    <strong>{questionPrompt(question)}</strong>
                    <span>Wahisemo: {picked?.text ?? "—"}</span>
                    {!ok ? <span>Ukuri: {correct?.text ?? "—"}</span> : null}
                    {row?.explanation ? <span>{row.explanation}</span> : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          <Button
            size="xl"
            onClick={() => {
              setResult(null);
              setAnswers({});
              setStep(0);
            }}
          >
            Ongera
          </Button>
        </section>
      ) : current ? (
        <section>
          <p className="eyebrow">
            Ikibazo {step + 1} kuri {questions.length}
          </p>
          <h2 className="mt-2 text-2xl">{questionPrompt(current)}</h2>
          {current.questionType === "SHORT_ANSWER" ? (
            <label className="farmer-field mt-4">
              Andika igisubizo
              <input
                value={answers[current.id] ?? ""}
                onChange={(event) => choose(current.id, event.target.value)}
              />
            </label>
          ) : (
            <div className="quiz-options">
              {(current.options ?? []).map((option, index) => (
                <button
                  key={option.id}
                  type="button"
                  className={answers[current.id] === option.id ? "is-on" : ""}
                  onClick={() => choose(current.id, option.id)}
                >
                  {current.questionType === "TRUE_FALSE"
                    ? option.text
                    : `${index + 1}. ${option.text}`}
                </button>
              ))}
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            {step > 0 && (
              <Button size="xl" variant="outline" onClick={() => setStep((value) => value - 1)}>
                <ArrowLeft aria-hidden />
                Ibanze
              </Button>
            )}
            {step < questions.length - 1 ? (
              <Button size="xl" onClick={() => setStep((value) => value + 1)}>
                Ikurikira
                <ArrowRight aria-hidden />
              </Button>
            ) : (
              <Button size="xl" disabled={busy} onClick={finish}>
                <CheckCircle2 aria-hidden />
                Ohereza
              </Button>
            )}
          </div>
        </section>
      ) : (
        <LearningFeedback title="Nta bibazo" text="Iri somo ntirifite isuzumabumenyi." />
      )}
    </div>
  );
}
