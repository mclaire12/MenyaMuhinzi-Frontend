import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CourseLoading, LearningFeedback, LearningStat, SectionHeading } from "@/components/learning-ui";
import { useAuth } from "@/hooks/use-auth";
import { coursesQuery, myLearningQuery } from "@/lib/learning";

export const Route = createFileRoute("/_authenticated/studio")({
  component: StudioPage,
});

function StudioPage() {
  const { isStaff, roles, user, isAuthenticated } = useAuth();
  const coursesState = useQuery(coursesQuery(isAuthenticated));
  const mineState = useQuery(myLearningQuery(user?.id));

  if (!isStaff) {
    return (
      <div className="page-width py-10">
        <LearningFeedback
          title="Uburenganzira bw'abakozi"
          text="Iyi paji igenewe abakozi. Injira nka muyobozi cyangwa umufashamyumvire."
        />
        <Button asChild className="mt-4">
          <Link to="/dashboard">Subira</Link>
        </Button>
      </div>
    );
  }

  const courses = coursesState.data ?? [];
  const enrollments = mineState.data?.enrollments.length ?? 0;

  return (
    <div className="page-width farmer-page">
      <p className="eyebrow mb-2">STUDIO</p>
      <h1 className="text-3xl">Staff overview</h1>
      <p className="mt-2 text-muted-foreground">
        Roles: {roles.join(", ") || "—"}. Course list and enrolments come from the backend.
      </p>
      <div className="dashboard-stats my-6">
        <LearningStat label="Visible courses" value={courses.length} icon={BookOpen} />
        <LearningStat label="Your enrollments" value={enrollments} icon={BookOpen} />
      </div>
      {coursesState.isLoading ? (
        <CourseLoading />
      ) : coursesState.isError ? (
        <LearningFeedback error retry={() => coursesState.refetch()} />
      ) : (
        <>
          <SectionHeading title="Courses" />
          <ul className="lesson-list">
            {courses.map((course) => (
              <li key={course.id} className="py-3">
                <Link to="/courses/$slug" params={{ slug: course.slug }} className="font-bold">
                  {course.title}
                </Link>
                <span className="ml-2 text-sm text-muted-foreground">{course.level}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
