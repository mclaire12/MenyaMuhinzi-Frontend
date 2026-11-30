import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LearningFeedback, LearningStat, SectionHeading } from "@/components/learning-ui";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/hooks/use-auth";
import { courseDetailQuery, courseProgress, myLearningQuery } from "@/lib/learning";

export const Route = createFileRoute("/_authenticated/progress")({ component: ProgressPage });

function ProgressPage() {
  const { user } = useAuth();
  const mineState = useQuery(myLearningQuery(user?.id));
  const mine = mineState.data;
  const enrolledIds = [...new Set(mine?.enrollments.map((e) => e.course_id) ?? [])];
  const details = useQueries({
    queries: enrolledIds.map((id) => courseDetailQuery(id, !!mine)),
  });
  if (mineState.isLoading || details.some((q) => q.isLoading)) {
    return (
      <div className="page-width py-10" role="status">
        Birimo gufunguka…
      </div>
    );
  }
  if (mineState.isError) {
    return (
      <div className="page-width py-10">
        <LearningFeedback error retry={() => mineState.refetch()} />
      </div>
    );
  }
  const completed = new Set(
    mine?.progress.filter((p) => p.status === "completed").map((p) => p.lesson_id),
  );
  const courses = details
    .map((q) => q.data)
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((view) => {
      const row = courseProgress(view, completed);
      const modules = view.course_modules.filter(
        (module) =>
          module.lessons.length > 0 && module.lessons.every((lesson) => completed.has(lesson.id)),
      ).length;
      return { view, row, modules };
    });
  const lessons = courses.reduce((sum, item) => sum + item.row.total, 0);
  const done = courses.reduce((sum, item) => sum + item.row.done, 0);
  const pct = lessons ? Math.round((done / lessons) * 100) : 0;
  const finished = courses.filter((item) => item.row.total > 0 && item.row.done === item.row.total)
    .length;
  const active = courses.filter((item) => item.row.done > 0 && item.row.done < item.row.total)
    .length;
  const modulesDone = courses.reduce((sum, item) => sum + item.modules, 0);
  const history = [...(mine?.progress ?? [])]
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""))
    .slice(0, 8);
  const next = courses.find((item) => item.row.next);

  return (
    <div className="page-width farmer-page">
      <p className="eyebrow mb-2">AHO UGEZE</p>
      <h1 className="text-3xl">Kwiga kwawe</h1>
      <div className="my-6 flex items-center gap-4">
        <Progress value={pct} aria-label="Aho ugeze" />
        <b className="text-2xl text-primary">{pct}%</b>
      </div>
      <div className="dashboard-stats mb-8">
        <LearningStat label="Wiyandikishije" value={courses.length} />
        <LearningStat label="Ari gukomeza" value={active} />
        <LearningStat label="Yarangiye" value={finished} />
        <LearningStat label="Amasomo yarangiye" value={`${done}/${lessons}`} />
      </div>
      {next?.row.next && (
        <Button asChild size="xl" className="mb-8">
          <Link to="/lessons/$lessonId" params={{ lessonId: next.row.next.id }}>
            Komeza: {next.row.next.title}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      )}
      <p className="mb-6 text-sm text-muted-foreground">Ibice byarangiye: {modulesDone}</p>
      {courses.length === 0 ? (
        <LearningFeedback title="Nta somo" text="Iyandikishe ku isomo kugira ngo ubone aho ugeze." />
      ) : (
        <ul className="lesson-list">
          {courses.map((item) => (
            <li key={item.view.id} className="py-4">
              <Link to="/courses/$slug" params={{ slug: item.view.slug }} className="font-bold">
                {item.view.title}
              </Link>
              <div className="mt-2 flex items-center gap-3">
                <Progress value={item.row.pct} aria-label={item.view.title} />
                <span className="text-sm font-bold text-primary">{item.row.pct}%</span>
              </div>
              <span className="text-sm text-muted-foreground">
                Ibice {item.modules}/{item.view.course_modules.length} · Amasomo {item.row.done}/
                {item.row.total}
              </span>
            </li>
          ))}
        </ul>
      )}
      <SectionHeading title="Ibyo waheruka gukora" />
      {history.length === 0 ? (
        <p className="text-muted-foreground">Amasomo urangije azagaragara hano.</p>
      ) : (
        <ul className="lesson-list">
          {history.map((item) => (
            <li key={`${item.lesson_id}-${item.completed_at}`} className="flex items-center gap-3 py-3">
              <CheckCircle2 className="size-5 text-primary" aria-hidden />
              <span className="flex-1">{item.lesson_id}</span>
              <span className="text-xs text-muted-foreground">
                {item.status === "completed" ? "Byarangiye" : "Waratangiye"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
