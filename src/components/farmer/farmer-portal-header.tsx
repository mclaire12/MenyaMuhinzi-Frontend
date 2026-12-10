import { Link, useRouterState } from "@tanstack/react-router";
import {
  BookOpen,
  ChevronRight,
  Home,
  LogOut,
  Menu,
  MessageCircle,
  UserRound,
  Waypoints,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useBazaAssistant } from "@/components/farmer/baza-assistant";
import type { CurrentUserResponse } from "@/lib/api/types";

const nav = [
  { to: "/dashboard", label: "Ahabanza", hint: "Ibikubiyemo byawe", icon: Home },
  { to: "/courses", label: "Amasomo", hint: "Hitamo ubuhinzi", icon: BookOpen },
  { to: "/progress", label: "Aho ngeze", hint: "Imigendekere yawe", icon: Waypoints },
  { to: "/me", label: "Jyewe", hint: "Konti n'ibisobanuro", icon: UserRound },
] as const;

export function isFarmerSmartphonePortal(roles: string[]) {
  return roles.includes("farmer") && !roles.includes("admin") && !roles.includes("facilitator");
}

function pageTitle(path: string) {
  if (path === "/dashboard" || path.startsWith("/dashboard/")) return "Ahabanza";
  if (path.startsWith("/lessons/")) return "Kwiga";
  if (path.startsWith("/quiz/")) return "Isuzumabumenyi";
  if (path.startsWith("/courses")) return "Amasomo";
  if (path.startsWith("/progress")) return "Aho ngeze";
  if (path.startsWith("/me")) return "Jyewe";
  if (path.startsWith("/notices")) return "Amakuru";
  return "MenyaMuhinzi";
}

function navActive(path: string, to: string) {
  if (to === "/courses") {
    return path.startsWith("/courses") || path.startsWith("/lessons") || path.startsWith("/quiz");
  }
  return path === to || path.startsWith(`${to}/`);
}

export function FarmerPortalHeader({
  user,
  onSignOut,
}: {
  user: CurrentUserResponse | null;
  onSignOut: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { open: openBaza, isOpen: bazaOpen } = useBazaAssistant();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const lessonMatch = /^\/lessons\/([^/]+)/.exec(path);
  const title = pageTitle(path);
  const firstName = user?.fullName?.trim().split(/\s+/)[0] ?? "Muhinzi";

  function askBaza() {
    openBaza({ lessonId: lessonMatch?.[1] });
  }

  return (
    <header className="site-header site-header-farmer">
      <motionBar>
        <div className="farmer-app-bar">
          <div className="farmer-app-bar-start">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="farmer-menu-trigger md:hidden"
              aria-label="Fungura ubuyobozi"
              onClick={() => setMenuOpen(true)}
            >
              <Menu aria-hidden />
            </Button>
            <Link to="/dashboard" className="farmer-app-brand" aria-label="Ahabanza">
              <span className="brand-mark">
                <Logo className="size-full" />
              </span>
              <span className="farmer-app-brand-text">
                Menya<span className="text-logo">Muhinzi</span>
              </span>
            </Link>
          </div>

          <p className="farmer-app-title md:hidden" aria-live="polite">
            {title}
          </p>

          <nav className="farmer-nav-segment hidden md:flex" aria-label="Aho ujya">
            {nav.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={navActive(path, item.to) ? "is-on" : undefined}
              >
                <item.icon aria-hidden />
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="farmer-app-bar-end">
            <Button
              type="button"
              size="sm"
              className={bazaOpen ? "farmer-baza-cta is-on" : "farmer-baza-cta"}
              onClick={askBaza}
              aria-pressed={bazaOpen}
            >
              <MessageCircle aria-hidden />
              <span className="max-[420px]:sr-only">Baza</span>
            </Button>
            <ThemeToggle />
            <Button variant="outline" size="sm" className="hidden md:inline-flex" onClick={onSignOut}>
              <LogOut aria-hidden />
              Sohoka
            </Button>
          </div>
        </div>
      </motionBar>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="farmer-menu-sheet w-[min(100vw-2rem,320px)] p-0">
          <SheetHeader className="farmer-menu-head">
            <SheetTitle className="text-left">
              Muraho, <span className="text-primary">{firstName}</span>
            </SheetTitle>
            <p className="text-left text-sm text-muted-foreground">Hitamo aho ujya</p>
          </SheetHeader>
          <nav className="farmer-menu-list" aria-label="Aho ujya">
            {nav.map((item) => {
              const on = navActive(path, item.to);
              return (
                <SheetClose key={item.to} asChild>
                  <Link to={item.to} className={on ? "is-on" : undefined}>
                    <span className="farmer-menu-icon">
                      <item.icon aria-hidden />
                    </span>
                    <span className="farmer-menu-copy">
                      <b>{item.label}</b>
                      <small>{item.hint}</small>
                    </span>
                    <ChevronRight aria-hidden className="farmer-menu-chevron" />
                  </Link>
                </SheetClose>
              );
            })}
          </nav>
          <div className="farmer-menu-foot">
            <SheetClose asChild>
              <Button type="button" variant="outline" className="w-full" onClick={onSignOut}>
                <LogOut aria-hidden />
                Sohoka
              </Button>
            </SheetClose>
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}

/** Keeps header markup grouped for one place to adjust layout. */
function motionBar({ children }: { children: ReactNode }) {
  return <div className="page-width farmer-app-bar-wrap">{children}</div>;
}