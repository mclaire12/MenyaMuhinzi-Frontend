import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LearningFeedback } from "@/components/learning-ui";
import { useAuth } from "@/hooks/use-auth";
import { sessionApi, sessionErrorMessage, sessionGet } from "@/lib/api/session-api";
import { unreadCountQuery } from "@/lib/farmer/notifications";
import type { Language, Province } from "@/lib/api/types";

export const Route = createFileRoute("/_authenticated/me")({ component: MePage });

interface FarmerMe {
  userId: string;
  fullName: string;
  phoneNumber: string;
  email: string | null;
  preferredLanguage: Language;
  farmerType: "SMARTPHONE" | "BASIC_PHONE";
  location: {
    province: Province;
    district: string;
    sector: string | null;
    cell: string | null;
    village: string | null;
  } | null;
}

interface NotificationPrefs {
  preferredLanguage: Language | null;
  channels: { channel: string; enabled: boolean }[];
  categories: { category: string; enabled: boolean }[];
}

function MePage() {
  const { user, refreshUser } = useAuth();
  const qc = useQueryClient();
  const unread = useQuery(unreadCountQuery(user?.id));
  const profile = useQuery({
    queryKey: ["farmer-me", user?.id],
    enabled: !!user,
    queryFn: () => sessionGet<FarmerMe>("farmers/me"),
    retry: false,
  });
  const prefs = useQuery({
    queryKey: ["notification-preferences", user?.id],
    enabled: !!user,
    queryFn: () => sessionGet<NotificationPrefs>("notification-preferences"),
    retry: false,
  });

  const farmer = profile.data;
  const [form, setForm] = useState({
    fullName: "",
    phoneNumber: "",
    province: "" as string,
    district: "",
    sector: "",
    cell: "",
    village: "",
  });
  const [language, setLanguage] = useState<Language>("rw");

  useEffect(() => {
    if (!farmer) return;
    setForm({
      fullName: farmer.fullName,
      phoneNumber: farmer.phoneNumber.replace(/^\+250/, "0"),
      province: farmer.location?.province ?? "",
      district: farmer.location?.district ?? "",
      sector: farmer.location?.sector ?? "",
      cell: farmer.location?.cell ?? "",
      village: farmer.location?.village ?? "",
    });
    setLanguage(farmer.preferredLanguage);
  }, [farmer]);

  useEffect(() => {
    if (prefs.data?.preferredLanguage) setLanguage(prefs.data.preferredLanguage);
  }, [prefs.data]);

  if (profile.isLoading) {
    return (
      <div className="page-width py-10" role="status">
        Birimo gufunguka…
      </div>
    );
  }

  if (profile.isError && !user) {
    return (
      <div className="page-width py-10">
        <LearningFeedback error retry={() => profile.refetch()} />
      </div>
    );
  }

  // Fallback to session user when farmers/me is unavailable for staff accounts.
  const displayName = farmer?.fullName ?? user?.fullName ?? "";
  const displayPhone = farmer?.phoneNumber ?? user?.phoneNumber ?? "";

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    if (!form.fullName.trim()) {
      toast.error("Andika izina ryawe.");
      return;
    }
    try {
      await sessionApi("PATCH", "farmers/me", {
        body: {
          fullName: form.fullName.trim(),
          phoneNumber: form.phoneNumber.trim(),
          preferredLanguage: language,
          location: {
            province: form.province,
            district: form.district,
            sector: form.sector || undefined,
            cell: form.cell || undefined,
            village: form.village || undefined,
          },
        },
      });
      toast.success("Umwirondoro wabitswe.");
      await profile.refetch();
      await refreshUser();
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Ntibishoboye kubika umwirondoro."));
    }
  }

  async function savePrefs(event: FormEvent) {
    event.preventDefault();
    try {
      await sessionApi("PATCH", "notification-preferences", {
        body: { preferredLanguage: language },
      });
      toast.success("Ibyo ukunda byabitswe.");
      await prefs.refetch();
      await qc.invalidateQueries({ queryKey: ["notification-preferences"] });
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Ntibishoboye kubika ibyo ukunda."));
    }
  }

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  return (
    <div className="page-width farmer-page">
      <p className="eyebrow mb-2">JYEWE</p>
      <h1 className="text-3xl">{displayName}</h1>
      <p className="mt-2 text-muted-foreground">
        {displayPhone}
        {farmer?.location?.district ? ` · ${farmer.location.district}` : ""}
        {farmer
          ? ` · ${farmer.farmerType === "SMARTPHONE" ? "Telefoni igezweho" : "Telefoni y'ibanze"}`
          : ""}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link to="/notices">
            Amamenyesha{unread.data ? ` (${unread.data})` : ""}
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/account/password">Hindura ijambo ry'ibanga</Link>
        </Button>
      </div>

      {farmer ? (
        <>
          <form className="farmer-form" onSubmit={saveProfile}>
            <h2 className="text-2xl">Umwirondoro</h2>
            <label className="farmer-field">
              Izina
              <input value={form.fullName} onChange={(e) => set("fullName", e.target.value)} />
            </label>
            <label className="farmer-field">
              Telefoni
              <input
                value={form.phoneNumber}
                inputMode="numeric"
                onChange={(e) => set("phoneNumber", e.target.value)}
              />
            </label>
            <label className="farmer-field">
              Intara
              <input value={form.province} onChange={(e) => set("province", e.target.value)} />
            </label>
            <label className="farmer-field">
              Akarere
              <input value={form.district} onChange={(e) => set("district", e.target.value)} />
            </label>
            <label className="farmer-field">
              Umurenge
              <input value={form.sector} onChange={(e) => set("sector", e.target.value)} />
            </label>
            <label className="farmer-field">
              Akagari
              <input value={form.cell} onChange={(e) => set("cell", e.target.value)} />
            </label>
            <label className="farmer-field">
              Umudugudu
              <input value={form.village} onChange={(e) => set("village", e.target.value)} />
            </label>
            <Button size="xl" type="submit">
              Bika umwirondoro
            </Button>
          </form>
          <form className="farmer-form" onSubmit={savePrefs}>
            <h2 className="text-2xl">Ibyo ukunda</h2>
            <label className="farmer-field">
              Ururimi
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as Language)}
              >
                <option value="rw">Kinyarwanda</option>
                <option value="en">English</option>
              </select>
            </label>
            <Button size="xl" type="submit">
              Bika ibyo ukunda
            </Button>
          </form>
        </>
      ) : (
        <LearningFeedback
          title="Umwirondoro w'umuhinzi"
          text="Iyi paji yuzuye igenewe abahinzi. Konti yawe nta profile y'umuhinzi."
        />
      )}
    </div>
  );
}
