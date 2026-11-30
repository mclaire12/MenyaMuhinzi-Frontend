import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHead } from "@/components/facilitator/shell";
import { Empty, Loadable, Panel, Stat } from "@/components/facilitator/ui";
import { sessionGet } from "@/lib/api/session-api";

export const Route = createFileRoute("/_authenticated/facilitator/progress/")({
  validateSearch: (search: Record<string, unknown>): { group?: string } =>
    typeof search["group"] === "string" ? { group: search["group"] } : {},
  component: ProgressPage,
});

interface LearningReport {
  groups?: { id: string; name: string; members?: number }[];
  farmersInScope?: number;
  completedLessonProgress?: number;
  activeLearnersInRange?: number;
  enrollmentsByStatus?: { key: string; count: number }[];
  farmersByType?: { key: string; count: number }[];
}

interface GroupsReport {
  groups: {
    id: string;
    name: string;
    members: {
      userId: string;
      fullName: string;
      farmerType?: string;
    }[];
  }[];
}

function ProgressPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [query, setQuery] = useState("");
  const groupId = search.group ?? "all";

  const learning = useQuery({
    queryKey: ["facilitator-learning", groupId],
    queryFn: () =>
      sessionGet<LearningReport>("facilitator/reports/learning", {
        ...(groupId !== "all" ? { groupId } : {}),
      }),
  });
  const groups = useQuery({
    queryKey: ["facilitator-groups-report", groupId],
    queryFn: () =>
      sessionGet<GroupsReport>("facilitator/reports/groups", {
        ...(groupId !== "all" ? { groupId } : {}),
      }),
  });

  const resource = {
    status: learning.isLoading || groups.isLoading
      ? ("loading" as const)
      : learning.isError || groups.isError
        ? ("error" as const)
        : ("ready" as const),
    data: {
      learning: learning.data,
      groups: groups.data,
    },
    retry: () => {
      void learning.refetch();
      void groups.refetch();
    },
  };

  return (
    <>
      <PageHead
        title="Group Learning Progress"
        text="Follow up on members of the groups you manage. Data comes from facilitator learning reports."
      />
      <Loadable resource={resource}>
        {({ learning: report, groups: groupsReport }) => {
          const overviewGroups = report?.groups ?? groupsReport?.groups ?? [];
          const members =
            groupsReport?.groups.flatMap((group) =>
              group.members.map((member) => ({ ...member, groupName: group.name, groupId: group.id })),
            ) ?? [];
          const text = query.trim().toLowerCase();
          const visible = members.filter(
            (row) => !text || row.fullName.toLowerCase().includes(text),
          );
          const active = report?.activeLearnersInRange ?? 0;
          const completed = report?.completedLessonProgress ?? 0;
          const notStarted =
            report?.enrollmentsByStatus?.find((row) => row.key === "ACTIVE")?.count === undefined
              ? Math.max(0, (report?.farmersInScope ?? members.length) - active)
              : Math.max(0, (report?.farmersInScope ?? 0) - active);

          return (
            <>
              <div className="admin-stats">
                <Stat label="Groups managed" value={overviewGroups.length} />
                <Stat label="Farmers in groups" value={report?.farmersInScope ?? members.length} />
                <Stat label="Active learners" value={active} />
                <Stat label="Not started (approx.)" value={notStarted} />
                <Stat label="Completed lessons" value={completed} />
              </div>
              <div className="admin-filters">
                <label className="flex items-center gap-2">
                  Group
                  <select
                    aria-label="Group"
                    value={groupId}
                    onChange={(event) =>
                      navigate({
                        search: event.target.value === "all" ? {} : { group: event.target.value },
                      })
                    }
                  >
                    <option value="all">All my groups</option>
                    {overviewGroups.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <input
                  aria-label="Search farmers"
                  placeholder="Search name"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <Panel title="Members">
                {members.length === 0 ? (
                  <Empty text="Your groups have no members yet. Add farmers in My Groups." />
                ) : visible.length === 0 ? (
                  <Empty text="No farmers match these filters." />
                ) : (
                  <div className="staff-table">
                    <table className="w-full text-sm">
                      <thead>
                        <tr>
                          <th>Farmer</th>
                          <th>Group</th>
                          <th>Type</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((row) => (
                          <tr key={`${row.groupId}-${row.userId}`}>
                            <td>{row.fullName}</td>
                            <td>{row.groupName}</td>
                            <td>{row.farmerType ?? "—"}</td>
                            <td>
                              <Link
                                className="text-primary font-bold"
                                to="/facilitator/progress/$farmerId"
                                params={{ farmerId: row.userId }}
                              >
                                Open
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            </>
          );
        }}
      </Loadable>
    </>
  );
}
