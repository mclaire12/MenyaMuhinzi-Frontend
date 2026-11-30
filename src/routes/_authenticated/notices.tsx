import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LearningFeedback } from "@/components/learning-ui";
import { useAuth } from "@/hooks/use-auth";
import {
  markNotificationRead,
  notificationsQuery,
} from "@/lib/farmer/notifications";
import { sessionErrorMessage } from "@/lib/api/session-api";

export const Route = createFileRoute("/_authenticated/notices")({
  component: NoticesPage,
});

function NoticesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const resource = useQuery(notificationsQuery(user?.id));

  async function markRead(id: string) {
    try {
      await markNotificationRead(id);
      await qc.invalidateQueries({ queryKey: ["notifications"] });
      await qc.invalidateQueries({ queryKey: ["notifications-unread"] });
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Ntibishoboye gusoma itangazo."));
    }
  }

  if (resource.isLoading) {
    return (
      <div className="page-width py-10" role="status">
        Birimo gufunguka…
      </div>
    );
  }
  if (resource.isError) {
    return (
      <div className="page-width py-10">
        <LearningFeedback error retry={() => resource.refetch()} />
      </div>
    );
  }

  const items = resource.data ?? [];
  return (
    <div className="page-width farmer-page">
      <p className="eyebrow mb-2">AMAMENYESHA</p>
      <h1 className="text-3xl">Amamenyesha yawe</h1>
      <p className="mt-2 text-muted-foreground">Amatangazo ava ku serivisi ya MenyaMuhinzi.</p>
      <Button asChild variant="link" className="mt-2 px-0">
        <Link to="/dashboard">Subira ku byanjye</Link>
      </Button>
      {items.length === 0 ? (
        <LearningFeedback title="Nta menyesha" text="Iyo habayeho ikintu gishya, uzabona hano." />
      ) : (
        <ul className="mt-6 space-y-3">
          {items.map((item) => (
            <li
              key={item.id}
              className={`rounded-xl border p-4 ${item.readAt ? "opacity-70" : "border-primary/40"}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <b className="block">{item.title}</b>
                  <p className="mt-1 text-sm text-muted-foreground">{item.body}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {new Date(item.createdAt).toLocaleString("rw-RW")}
                  </p>
                </div>
                {!item.readAt && (
                  <Button type="button" size="sm" variant="outline" onClick={() => markRead(item.id)}>
                    Menya ko nasomye
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
