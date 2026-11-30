import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHead } from "@/components/facilitator/shell";
import { Panel } from "@/components/facilitator/ui";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { sessionApi, sessionErrorMessage, sessionGet } from "@/lib/api/session-api";
import type { Language } from "@/lib/api/types";

export const Route = createFileRoute("/_authenticated/facilitator/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const prefs = useQuery({
    queryKey: ["notification-preferences", user?.id],
    enabled: !!user,
    queryFn: () =>
      sessionGet<{ preferredLanguage: Language | null }>("notification-preferences"),
  });
  const [language, setLanguage] = useState<Language>("rw");

  useEffect(() => {
    if (prefs.data?.preferredLanguage) setLanguage(prefs.data.preferredLanguage);
    else if (user?.preferredLanguage) setLanguage(user.preferredLanguage);
  }, [prefs.data, user]);

  async function saveLanguage() {
    try {
      await sessionApi("PATCH", "notification-preferences", {
        body: { preferredLanguage: language },
      });
      toast.success("Language preference saved.");
      await prefs.refetch();
      await refreshUser();
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Could not save preferences."));
    }
  }

  return (
    <>
      <PageHead
        title="Settings"
        text="Your account language and notifications. Sign-in uses your existing account."
      />
      <div className="fac-grid">
        <Panel title="Account">
          <dl className="group-facts">
            <div>
              <dt>Name</dt>
              <dd>{user?.fullName}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{user?.phoneNumber}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{user?.email ?? "—"}</dd>
            </div>
            <div>
              <dt>Organization</dt>
              <dd>{user?.facilitatorProfile?.organization ?? "—"}</dd>
            </div>
          </dl>
        </Panel>
        <div className="space-y-3">
          <Panel title="Preferred language">
            <select
              aria-label="Preferred language"
              className="rounded-md border px-2 py-1"
              value={language}
              onChange={(event) => setLanguage(event.target.value as Language)}
            >
              <option value="rw">Kinyarwanda</option>
              <option value="en">English</option>
            </select>
            <div className="mt-3">
              <Button type="button" onClick={() => void saveLanguage()}>
                Save language
              </Button>
            </div>
          </Panel>
          <Panel title="Account security">
            <p className="text-sm text-muted-foreground">
              Change your sign-in password. You will sign in again after a successful change.
            </p>
            <Button asChild variant="outline" className="mt-3">
              <Link to="/account/password">Change password</Link>
            </Button>
          </Panel>
        </div>
      </div>
    </>
  );
}
