import { Link, useRouterState } from "@tanstack/react-router";
import { BookOpen, Home, MessageCircle, UserRound, Waypoints } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useBazaAssistant } from "@/components/farmer/baza-assistant";

const links = [
  { to: "/dashboard", label: "Ahabanza", icon: Home },
  { to: "/courses", label: "Amasomo", icon: BookOpen },
  { to: "/progress", label: "Aho ngeze", icon: Waypoints },
  { to: "/me", label: "Jyewe", icon: UserRound },
] as const;

export function FarmerDock() {
  const { roles } = useAuth();
  const { open, isOpen } = useBazaAssistant();
  const path = useRouterState({ select: (state) => state.location.pathname });
  if (!roles.includes("farmer") || roles.includes("admin") || roles.includes("facilitator")) {
    return null;
  }

  const lessonMatch = /^\/lessons\/([^/]+)/.exec(path);

  return (
    <nav className="farmer-dock" aria-label="Aho ujya">
      {links.slice(0, 2).map((item) => {
        const on =
          item.to === "/courses"
            ? path.startsWith("/courses") || path.startsWith("/lessons") || path.startsWith("/quiz")
            : path === item.to || path.startsWith(`${item.to}/`);
        return (
          <Link key={item.to} to={item.to} className={on ? "is-on" : ""}>
            <item.icon aria-hidden />
            <span>{item.label}</span>
          </Link>
        );
      })}
      <button
        type="button"
        className={isOpen ? "is-on" : ""}
        onClick={() => open({ lessonId: lessonMatch?.[1] })}
        aria-label="Baza ikibazo"
        aria-pressed={isOpen}
      >
        <MessageCircle aria-hidden />
        <span>Baza</span>
      </button>
      {links.slice(2).map((item) => {
        const on = path === item.to || path.startsWith(`${item.to}/`);
        return (
          <Link key={item.to} to={item.to} className={on ? "is-on" : ""}>
            <item.icon aria-hidden />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}