import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PageHead } from "@/components/facilitator/shell";
import { Empty, Panel, Stat } from "@/components/facilitator/ui";
import { Button } from "@/components/ui/button";
import { sessionGet, sessionGetAll } from "@/lib/api/session-api";

export const Route = createFileRoute("/_authenticated/facilitator/progress/$farmerId")({
  component: FarmerProgressPage,
});

interface EnrollmentRow {
  id: string;
  userId: string;
  courseId: string;
  status: string;
  enrolledAt: string;
  course?: { id: string; title: string };
}

interface ProgressRollup {
  completedLessons: number;
  totalLessons: number;
  overallCompletionPercentage: number;
}

function FarmerProgressPage() {
  const { farmerId } = Route.useParams();
  const farmer = useQuery({
    queryKey: ["facilitator-farmer", farmerId],
    queryFn: () =>
      sessionGet<{
        userId: string;
        fullName: string;
        phoneNumber: string;
        farmerType: string;
        location: { district: string; sector: string | null } | null;
      }>(`farmers/${farmerId}`),
  });
  const enrollments = useQuery({
    queryKey: ["facilitator-farmer-enrollments", farmerId],
    queryFn: () => sessionGetAll<EnrollmentRow>("enrollments", { userId: farmerId }),
  });

  const progress = useQuery({
    queryKey: ["facilitator-farmer-progress", farmerId, enrollments.data?.map((e) => e.id).join(",")],
    enabled: !!enrollments.data?.length,
    queryFn: async () => {
      const rows: { enrollment: EnrollmentRow; progress: ProgressRollup | null }[] = [];
      for (const enrollment of enrollments.data ?? []) {
        try {
          const rollup = await sessionGet<ProgressRollup>(`enrollments/${enrollment.id}/progress`);
          rows.push({ enrollment, progress: rollup });
        } catch {
          rows.push({ enrollment, progress: null });
        }
      }
      return rows;
    },
  });

  if (farmer.isLoading || enrollments.isLoading) {
    return (
      <div className="fac-loading" role="status">
        Loading…
      </div>
    );
  }

  if (farmer.isError || !farmer.data) {
    return (
      <PageHead title="Farmer not available" text="This farmer could not be loaded from your groups.">
        <Button asChild variant="outline">
          <Link to="/facilitator/progress">Back to progress</Link>
        </Button>
      </PageHead>
    );
  }

  const person = farmer.data;
  const rows = progress.data ?? [];
  const completed = rows.reduce((sum, row) => sum + (row.progress?.completedLessons ?? 0), 0);
  const total = rows.reduce((sum, row) => sum + (row.progress?.totalLessons ?? 0), 0);
  const pct = total ? Math.round((completed / total) * 100) : 0;

  return (
    <>
      <Link to="/facilitator/progress" className="text-sm font-bold text-primary">
        Back to Group Learning Progress
      </Link>
      <PageHead
        title={person.fullName}
        text={`${person.phoneNumber}${person.location?.district ? ` · ${person.location.district}` : ""}`}
      />
      {person.farmerType === "BASIC_PHONE" && (
        <p className="admin-banner">
          Basic-phone farmer: learns by USSD and voice. Progress below is from the shared learning
          records.
        </p>
      )}
      <div className="admin-stats">
        <Stat label="Enrolled courses" value={rows.length} />
        <Stat label="Lessons completed" value={completed} />
        <Stat label="Overall progress" value={`${pct}%`} />
      </div>
      <Panel title="Courses">
        {rows.length === 0 ? (
          <Empty text="Not enrolled in a course yet." />
        ) : (
          <ul className="fac-list">
            {rows.map(({ enrollment, progress: rollup }) => (
              <li key={enrollment.id}>
                <span>
                  <b>{enrollment.course?.title ?? enrollment.courseId}</b>
                  <small className="block text-muted-foreground">
                    {enrollment.status}
                    {rollup
                      ? ` · ${rollup.completedLessons}/${rollup.totalLessons} lessons`
                      : ""}
                  </small>
                </span>
                <small>{rollup?.overallCompletionPercentage ?? 0}%</small>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
