import { createFileRoute, redirect } from "@tanstack/react-router";
import { toAppRoles } from "@/lib/auth/app-roles";
import { bffGetCurrentUser } from "@/lib/auth/auth-server-fns";

export const Route = createFileRoute("/_authenticated/manage")({
  beforeLoad: async () => {
    const user = await bffGetCurrentUser().catch(() => null);
    const roles = toAppRoles(user?.roles ?? []);
    if (roles.includes("admin")) throw redirect({ to: "/admin" });
    if (roles.includes("facilitator")) throw redirect({ to: "/facilitator" });
    if (roles.includes("basic_phone_farmer")) throw redirect({ to: "/phone" });
    throw redirect({ to: "/dashboard" });
  },
  component: () => null,
});
