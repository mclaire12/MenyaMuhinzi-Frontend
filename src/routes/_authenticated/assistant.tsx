import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useBazaAssistant } from "@/components/farmer/baza-assistant";
import { coursesQuery } from "@/lib/learning";

export const Route = createFileRoute("/_authenticated/assistant")({
  validateSearch: (search: Record<string, unknown>): { course?: string; lesson?: string } => ({
    ...(typeof search["course"] === "string" ? { course: search["course"] } : {}),
    ...(typeof search["lesson"] === "string" ? { lesson: search["lesson"] } : {}),
  }),
  component: AssistantRedirectPage,
});

/** Legacy /assistant links reopen Baza on the learning page the farmer was on. */
function AssistantRedirectPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { open } = useBazaAssistant();
  const qc = useQueryClient();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    void (async () => {
      if (search.lesson) {
        open({ courseId: search.course, lessonId: search.lesson });
        await navigate({
          to: "/lessons/$lessonId",
          params: { lessonId: search.lesson },
          replace: true,
        });
        return;
      }

      if (search.course) {
        const courses = await qc.fetchQuery(coursesQuery(true));
        const course = courses.find((row) => row.id === search.course);
        open({ courseId: search.course });
        if (course?.slug) {
          await navigate({
            to: "/courses/$slug",
            params: { slug: course.slug },
            replace: true,
          });
          return;
        }
      }

      open({ courseId: search.course });
      await navigate({ to: "/dashboard", replace: true });
    })();
  }, [navigate, open, qc, search.course, search.lesson]);

  return (
    <div className="page-width py-10" role="status">
      Birimo gufungura Baza…
    </div>
  );
}