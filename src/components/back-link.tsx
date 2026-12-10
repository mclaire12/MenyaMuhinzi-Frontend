import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

/** Public marketing exit only — hidden once someone is signed in (use the app header instead). */
export function BackLink({
  to = "/",
  label = "Subira ahabanza",
}: {
  to?: "/" | "/dashboard" | "/studio" | "/courses" | "/auth";
  label?: string;
}) {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) return null;
  return (
    <Button asChild variant="link" className="mt-5 px-0">
      <Link to={to}>
        <ArrowLeft aria-hidden />
        {label}
      </Link>
    </Button>
  );
}