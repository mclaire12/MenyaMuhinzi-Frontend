import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { clearPhoneSimulator, PhoneSimulator } from "@/components/basic-phone/phone-simulator";
import { useAuth } from "@/hooks/use-auth";
import { browserVoiceAvailable } from "@/lib/basic-phone/audio";
import { normalizePhone } from "@/lib/basic-phone/farmers";
import { USSD_CODE } from "@/lib/basic-phone/ussd";
import {
  farmerEnrollmentsFor,
  listBasicPhoneFarmers,
  listVoiceQuizAttempts,
} from "@/lib/basic-phone/simulator-api";
import { sessionGet } from "@/lib/api/session-api";

export const Route = createFileRoute("/_authenticated/phone")({
  validateSearch: (search: Record<string, unknown>): { phone?: string } =>
    typeof search["phone"] === "string" ? { phone: search["phone"] } : {},
  head: () => ({ meta: [{ title: "Telefoni y'igerageza (USSD/IVR) — MenyaMuhinzi" }] }),
  component: PhoneTestPage,
});

const UNREGISTERED = "0789999999";

function PhoneTestPage() {
  const { roles, user } = useAuth();
  const search = Route.useSearch();
  const isAdmin = roles.includes("admin");
  const isTester = roles.includes("basic_phone_farmer");
  const farmersQuery = useQuery({
    queryKey: ["basic-phone-farmers"],
    queryFn: listBasicPhoneFarmers,
    enabled: isAdmin,
  });
  const farmers = farmersQuery.data ?? [];
  const ownPhone = useMemo(
    () => (isTester && user?.phoneNumber ? normalizePhone(user.phoneNumber) : ""),
    [isTester, user],
  );
  const [selected, setSelected] = useState(
    () => (isAdmin ? search.phone ?? "" : ownPhone),
  );
  const [scenario, setScenario] = useState<"farmer" | "missing" | "unregistered" | "custom">(
    "farmer",
  );
  const [custom, setCustom] = useState("");
  const [speed, setSpeed] = useState(10);
  const [voice, setVoice] = useState(false);
  const [resetKey, setResetKey] = useState(0);

  if (!isAdmin && !isTester) {
    return (
      <div className="page-width py-16">
        <div className="mx-auto max-w-lg rounded-2xl border bg-card p-8 text-center">
          <h1 className="text-2xl font-semibold">Telefoni y'igerageza</h1>
          <p className="mt-3 text-muted-foreground">
            Iki gikoresho cy'igerageza cya USSD na IVR kigenewe abayobozi n'abagerageza gusa.
          </p>
          <Button asChild className="mt-6">
            <Link to="/dashboard">Subira</Link>
          </Button>
        </div>
      </div>
    );
  }

  const effectiveSelected =
    selected || (isAdmin ? farmers.find((f) => f.status === "ACTIVE")?.phoneNumber ?? "" : ownPhone);
  const phone =
    scenario === "missing"
      ? null
      : scenario === "unregistered"
        ? UNREGISTERED
        : scenario === "custom"
          ? normalizePhone(custom) || null
          : effectiveSelected || null;

  const farmerRow =
    phone == null
      ? null
      : isTester && user
        ? { userId: user.id, fullName: user.fullName, phoneNumber: ownPhone }
        : farmers.find((f) => normalizePhone(f.phoneNumber) === normalizePhone(phone)) ?? null;

  const restart = () => {
    clearPhoneSimulator();
    setResetKey((value) => value + 1);
  };

  return (
    <div className="page-width phone-page">
      <header className="phone-page-head">
        <p className="eyebrow">IGIKORESHO CY'IGERAGEZA · SI URUBUGA RW'UMUHINZI</p>
        <h1>Telefoni isanzwe: USSD na IVR</h1>
        <p className="text-muted-foreground">
          Demo yuzuye: dial {USSD_CODE} → hitamo igihingwa n&apos;isomo → tegereza MenyaMuhinzi
          iguhamagare → kanda <b>Akira</b> wumve isomo. Amasomo n&apos;aho ageze biva ku serivisi
          nyayo.
        </p>
      </header>

      <div className="phone-layout">
        <PhoneSimulator key={`${phone ?? "none"}-${resetKey}`} phone={phone} speed={speed} voice={voice} />

        <aside className="phone-side">
          <section className="tool-card">
            <h3>Umuhinzi ugerageza</h3>
            {isAdmin ? (
              <label className="tool-field">
                <span>Umuhinzi wa telefoni isanzwe</span>
                <select
                  value={effectiveSelected}
                  onChange={(event) => {
                    setSelected(event.target.value);
                    setScenario("farmer");
                  }}
                >
                  {farmers.map((account) => (
                    <option key={account.userId} value={account.phoneNumber}>
                      {account.fullName} · {account.phoneNumber} · {account.status}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="sim-note">
                {user?.fullName} · {ownPhone}
              </p>
            )}
            <fieldset className="tool-field">
              <legend>Uko umuhamagaro uza</legend>
              <label>
                <input
                  type="radio"
                  checked={scenario === "farmer"}
                  onChange={() => setScenario("farmer")}
                />{" "}
                Nimero y'umuhinzi
              </label>
              <label>
                <input
                  type="radio"
                  checked={scenario === "missing"}
                  onChange={() => setScenario("missing")}
                />{" "}
                Nta nimero (caller ID ntiboneka)
              </label>
              <label>
                <input
                  type="radio"
                  checked={scenario === "unregistered"}
                  onChange={() => setScenario("unregistered")}
                />{" "}
                Nimero itanditse ({UNREGISTERED})
              </label>
              {isAdmin && (
                <label>
                  <input
                    type="radio"
                    checked={scenario === "custom"}
                    onChange={() => setScenario("custom")}
                  />{" "}
                  Indi nimero
                </label>
              )}
              {isAdmin && scenario === "custom" && (
                <input
                  className="tool-input"
                  value={custom}
                  onChange={(event) => setCustom(event.target.value)}
                  placeholder="07XXXXXXXX"
                  aria-label="Indi nimero"
                />
              )}
            </fieldset>
            <p className="sim-note">
              Kumenya uhamagara:{" "}
              <b>
                {farmerRow ? `${farmerRow.fullName} (yemewe)` : phone ? "ntanditse" : "nta nimero"}
              </b>
            </p>
          </section>

          <section className="tool-card">
            <h3>Igenamiterere ry'igerageza</h3>
            <label className="tool-field">
              <span>Umuvuduko w'ijwi ry'isomo</span>
              <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                {[1, 5, 10, 30].map((value) => (
                  <option key={value} value={value}>
                    {value}× {value === 1 ? "(nk'ukuri)" : "(igerageza ryihuse)"}
                  </option>
                ))}
              </select>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={voice}
                onChange={(event) => setVoice(event.target.checked)}
                disabled={!browserVoiceAvailable()}
              />{" "}
              Soma mu ijwi rya mudasobwa (si TTS nyayo)
            </label>
            <div className="tool-row">
              <Button type="button" variant="outline" size="sm" onClick={restart}>
                Ongera utangize telefoni
              </Button>
            </div>
          </section>

          <SavedProgress userId={farmerRow?.userId ?? null} />
          <VoiceQuizHistory userId={farmerRow?.userId ?? null} />
        </aside>
      </div>
    </div>
  );
}

function SavedProgress({ userId }: { userId: string | null }) {
  const enrollments = useQuery({
    queryKey: ["phone-enrollments", userId],
    enabled: !!userId,
    queryFn: () => farmerEnrollmentsFor(userId!),
  });
  const progressQueries = useQuery({
    queryKey: ["phone-progress", userId, enrollments.data?.map((e) => e.id).join(",")],
    enabled: !!userId && !!enrollments.data?.length,
    queryFn: async () => {
      const rows = [];
      for (const enrollment of enrollments.data ?? []) {
        try {
          const rollup = await sessionGet<{
            courseId: string;
            completedLessons: number;
            totalLessons: number;
            overallCompletionPercentage: number;
          }>(`enrollments/${enrollment.id}/progress`);
          rows.push({
            enrollmentId: enrollment.id,
            title: enrollment.course?.title ?? enrollment.courseId,
            ...rollup,
          });
        } catch {
          rows.push({
            enrollmentId: enrollment.id,
            title: enrollment.course?.title ?? enrollment.courseId,
            completedLessons: 0,
            totalLessons: 0,
            overallCompletionPercentage: 0,
            courseId: enrollment.courseId,
          });
        }
      }
      return rows;
    },
  });

  if (!userId) {
    return (
      <section className="tool-card">
        <h3>Aho ageze</h3>
        <p className="sim-note">Hitamo umuhinzi wanditse kandi ukora.</p>
      </section>
    );
  }

  const courses = progressQueries.data ?? [];
  return (
    <section className="tool-card">
      <h3>Aho ageze (amakuru ya serivisi)</h3>
      {enrollments.isLoading || progressQueries.isLoading ? (
        <p className="sim-note">Birimo gufunguka…</p>
      ) : !courses.length ? (
        <p className="sim-note">Nta somo ryatangiye. Tangira ukoresheje USSD.</p>
      ) : (
        <ul className="tool-list">
          {courses.map((course) => (
            <li key={course.enrollmentId}>
              <b>{course.title}</b> · {course.completedLessons}/{course.totalLessons} ·{" "}
              {course.overallCompletionPercentage}%
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const triggerLabel = (trigger: string, heardPercent: number) =>
  trigger === "AFTER_LESSON" ? "nyuma y'isomo" : `mu isomo (${heardPercent}%)`;

/** Spoken assessments taken on the call (key 9): questions, the farmer's answers and score. */
function VoiceQuizHistory({ userId }: { userId: string | null }) {
  const attempts = useQuery({
    queryKey: ["voice-quiz-attempts", userId],
    enabled: !!userId,
    queryFn: () => listVoiceQuizAttempts(userId!),
  });
  if (!userId) return null;
  const rows = attempts.data ?? [];
  return (
    <section className="tool-card">
      <h3>Isuzumabumenyi ryo mu ijwi (ryabitswe)</h3>
      {attempts.isLoading ? (
        <p className="sim-note">Birimo gufunguka…</p>
      ) : attempts.isError ? (
        <p className="sim-note">Ntibyashobotse gufungura amasuzuma.</p>
      ) : !rows.length ? (
        <p className="sim-note">Nta suzuma rirakorwa. Mu isomo kanda 9.</p>
      ) : (
        <ul className="tool-list">
          {rows.slice(0, 5).map((row) => (
            <li key={row.id}>
              <details>
                <summary>
                  <b>{row.lesson?.title ?? "Isomo"}</b> · {row.correctAnswers}/{row.totalQuestions}{" "}
                  · {row.percentage}% · {triggerLabel(row.trigger, row.heardPercent)}
                </summary>
                <ol className="tool-steps">
                  {row.items.map((item, index) => (
                    <li key={index}>
                      <p>{item.question}</p>
                      <p className="sim-note">
                        {item.correct ? "✔" : "✘"} {item.answer ?? "(nta gisubizo)"}
                        <br />
                        Igisubizo: {item.expected}
                      </p>
                    </li>
                  ))}
                </ol>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
