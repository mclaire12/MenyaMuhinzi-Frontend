import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  BookOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { HeaderAlerts } from "@/components/header-alerts";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/use-auth";
import {
  facilitatorFromAccount,
  facilitatorDashboardQueryOptions,
  type Facilitator,
} from "@/lib/facilitator/dashboard";

const links = [
  { to: "/facilitator", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/facilitator/courses", label: "Courses / Learn", icon: BookOpen, exact: false },
  { to: "/facilitator/teaching", label: "Generate Teaching Materials", icon: Sparkles, exact: false },
  { to: "/facilitator/groups", label: "My Groups", icon: UsersRound, exact: false },
  { to: "/facilitator/progress", label: "Group Learning Progress", icon: BarChart3, exact: false },
  { to: "/facilitator/settings", label: "Settings", icon: Settings, exact: false },
] as const;

type FacilitatorContextValue = {
  facilitator: Facilitator;
  actor: { id: string; name: string };
  permissions: { approve: boolean; publish: boolean };
};

const FacilitatorContext = createContext<FacilitatorContextValue | null>(null);

export function useFacilitator() {
  const value = useContext(FacilitatorContext);
  if (!value) throw new Error("useFacilitator must be used inside the facilitator portal");
  return value;
}

export function FacilitatorLayout() {
  const { roles, user, permissions, signOut: endSession } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const dashboard = useQuery(facilitatorDashboardQueryOptions(14, roles.includes("facilitator")));

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await endSession();
    navigate({ to: "/auth", replace: true });
  }

  if (!roles.includes("facilitator")) {
    return (
      <div className="page-width py-16">
        <h1 className="text-3xl">Facilitators only</h1>
        <p className="mt-2 text-muted-foreground">
          Sign in with a facilitator account to open the Facilitator Portal.
        </p>
      </div>
    );
  }

  const facilitator = user ? facilitatorFromAccount(user) : null;
  if (!facilitator) {
    return (
      <div className="page-width py-16">
        <h1 className="text-3xl">No facilitator profile</h1>
        <p className="mt-2 text-muted-foreground">
          This account has the facilitator role but no profile yet.
        </p>
      </div>
    );
  }

  const canPublish =
    permissions.includes("group-courses:assign") ||
    permissions.includes("teaching-materials:manage");
  const attention: { key: string; text: string; to: "/facilitator/progress" | "/facilitator/groups" }[] =
    [];
  const active = dashboard.data?.activeLearnersInRange ?? 0;
  const farmers = dashboard.data?.farmersInScope ?? 0;
  if (farmers > 0 && active === 0) {
    attention.push({
      key: "no-active",
      text: "No group members learned in the last 14 days. Open progress to follow up.",
      to: "/facilitator/progress",
    });
  }

  const value: FacilitatorContextValue = {
    facilitator,
    actor: { id: facilitator.id, name: facilitator.name },
    permissions: { approve: false, publish: canPublish },
  };

  return (
    <FacilitatorContext.Provider value={value}>
      <div className="admin-shell">
        <aside className={open ? "admin-side open" : "admin-side"}>
          <p className="admin-side-label">Facilitator</p>
          <nav aria-label="Facilitator Portal">
            {links.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: item.exact }}
                activeProps={{ className: "admin-nav-active" }}
                onClick={() => setOpen(false)}
              >
                <item.icon aria-hidden />
                {item.label}
              </Link>
            ))}
            <button type="button" className="admin-side-logout" onClick={() => void signOut()}>
              <LogOut aria-hidden />
              Logout
            </button>
          </nav>
        </aside>
        <div className="admin-main">
          <div className="admin-top">
            <button
              type="button"
              className="admin-menu"
              onClick={() => setOpen((current) => !current)}
            >
              <Menu aria-hidden />
              Menu
            </button>
            <span className="text-sm text-muted-foreground">
              {facilitator.name} · {facilitator.title}
            </span>
            <HeaderAlerts count={attention.length}>
              {attention.map((item) => (
                <DropdownMenuItem key={item.key} asChild className="items-start whitespace-normal">
                  <Link to={item.to}>{item.text}</Link>
                </DropdownMenuItem>
              ))}
            </HeaderAlerts>
          </div>
          <Outlet />
        </div>
      </div>
    </FacilitatorContext.Provider>
  );
}

export function PageHead({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <header className="admin-page-head fac-head">
      <div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {children && <div className="admin-actions">{children}</div>}
    </header>
  );
}
