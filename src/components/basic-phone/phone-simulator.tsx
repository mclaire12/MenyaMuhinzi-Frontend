import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { PhoneFrame } from "@/components/basic-phone/phone-frame";
import { USSD_CODE, USSD_MAX_CHARS } from "@/lib/basic-phone/ussd";
import { simulateIvr, simulateUssd } from "@/lib/basic-phone/simulator-api";
import { sessionErrorMessage } from "@/lib/api/session-api";

const SIM_KEY = "mm-phone-sim-v3";

type Channel = "ussd" | "ivr";

type SimState =
  | { mode: "home"; dial: string; message: string }
  | {
      mode: "session";
      channel: Channel;
      sessionId: string;
      message: string;
      continueSession: boolean;
      reply: string;
      phone: string;
      busy: boolean;
      steps: string[];
    };

type Saved = { phone: string | null; state: SimState };

const home = (message = ""): SimState => ({ mode: "home", dial: "", message });

function restore(phone: string | null): SimState {
  if (typeof window === "undefined") return home();
  try {
    const saved = JSON.parse(localStorage.getItem(SIM_KEY) ?? "") as Saved;
    if (saved.phone !== phone) return home();
    if (saved.state.mode === "session") return { ...saved.state, busy: false, reply: "" };
    return saved.state;
  } catch {
    return home();
  }
}

function speak(text: string, enabled: boolean) {
  if (!enabled || typeof window === "undefined" || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text.slice(0, 400));
  utterance.rate = 1;
  window.speechSynthesis.speak(utterance);
}

export function clearPhoneSimulator() {
  if (typeof window !== "undefined") {
    localStorage.removeItem(SIM_KEY);
    window.speechSynthesis?.cancel();
  }
}

type Props = { phone: string | null; speed: number; voice: boolean };

/** Testing tool: USSD + IVR against real NestJS simulate endpoints. */
export function PhoneSimulator({ phone, voice }: Props) {
  const [sim, setSim] = useState<SimState>(() => restore(phone));

  useEffect(() => {
    localStorage.setItem(SIM_KEY, JSON.stringify({ phone, state: sim } satisfies Saved));
  }, [phone, sim]);

  useEffect(() => {
    if (sim.mode === "session" && !sim.busy) speak(sim.message, voice);
  }, [sim, voice]);

  async function startUssd() {
    if (sim.mode !== "home") return;
    if (!phone) {
      setSim(home("Nta nimero y'umuhamagaro. Hitamo umuhinzi cyangwa wandike nimero."));
      return;
    }
    setSim({
      mode: "session",
      channel: "ussd",
      sessionId: "",
      message: "…",
      continueSession: true,
      reply: "",
      phone,
      busy: true,
      steps: ["ussd"],
    });
    try {
      const result = await simulateUssd({ phoneNumber: phone, text: "" });
      setSim({
        mode: "session",
        channel: "ussd",
        sessionId: result.sessionId,
        message: result.message,
        continueSession: result.continueSession,
        reply: "",
        phone,
        busy: false,
        steps: ["ussd"],
      });
    } catch (error) {
      setSim(home(sessionErrorMessage(error, "USSD ntiyatangiye. Gerageza nyuma.")));
    }
  }

  async function startIvr() {
    if (sim.mode !== "home") return;
    if (!phone) {
      setSim(home("Nta nimero y'umuhamagaro. Hitamo umuhinzi cyangwa wandike nimero."));
      return;
    }
    setSim({
      mode: "session",
      channel: "ivr",
      sessionId: "",
      message: "…",
      continueSession: true,
      reply: "",
      phone,
      busy: true,
      steps: ["call"],
    });
    try {
      const result = await simulateIvr({ phoneNumber: phone, digits: "" });
      setSim({
        mode: "session",
        channel: "ivr",
        sessionId: result.sessionId,
        message: result.message,
        continueSession: result.continueSession,
        reply: "",
        phone,
        busy: false,
        steps: ["call"],
      });
    } catch (error) {
      setSim(home(sessionErrorMessage(error, "IVR ntiyatangiye. Gerageza nyuma.")));
    }
  }

  async function dial() {
    if (sim.mode !== "home") return;
    const code = sim.dial.trim();
    if (!code || code === "IVR" || code === "111") {
      await startIvr();
      return;
    }
    if (code !== USSD_CODE) {
      setSim(home(`Kode "${code}" ntizwi. Gerageza ${USSD_CODE} cyangwa IVR.`));
      return;
    }
    await startUssd();
  }

  async function send() {
    if (sim.mode !== "session" || sim.busy) return;
    if (!sim.continueSession) {
      setSim(home());
      return;
    }
    if (!sim.reply.trim()) return;
    const reply = sim.reply.trim();
    setSim({ ...sim, busy: true, reply: "" });
    try {
      if (sim.channel === "ussd") {
        const result = await simulateUssd({
          phoneNumber: sim.phone,
          text: reply,
          sessionId: sim.sessionId,
        });
        setSim({
          mode: "session",
          channel: "ussd",
          sessionId: result.sessionId,
          message: result.message,
          continueSession: result.continueSession,
          reply: "",
          phone: sim.phone,
          busy: false,
          steps: [...sim.steps, reply],
        });
      } else {
        const result = await simulateIvr({
          phoneNumber: sim.phone,
          digits: reply,
          sessionId: sim.sessionId,
        });
        setSim({
          mode: "session",
          channel: "ivr",
          sessionId: result.sessionId,
          message: result.message,
          continueSession: result.continueSession,
          reply: "",
          phone: sim.phone,
          busy: false,
          steps: [...sim.steps, reply],
        });
      }
    } catch (error) {
      setSim(
        home(
          sessionErrorMessage(
            error,
            sim.channel === "ussd" ? "USSD ntiyakomeje." : "IVR ntiyakomeje.",
          ),
        ),
      );
    }
  }

  function key(value: string) {
    setSim((current) => {
      if (current.mode === "home")
        return { ...current, dial: (current.dial + value).slice(0, 20), message: "" };
      if (current.mode === "session" && current.continueSession && !current.busy) {
        return { ...current, reply: (current.reply + value).slice(0, 12) };
      }
      return current;
    });
  }

  if (sim.mode === "session") {
    const active = sim.continueSession;
    const label = sim.channel === "ussd" ? "USSD" : "IVR";
    return (
      <div className="phone-stage">
        <PhoneFrame
          status={label}
          onKey={key}
          onGreen={() => {
            void send();
          }}
          onRed={() => setSim(home())}
          greenLabel={active ? "Ohereza" : "OK"}
          redLabel={active ? "Hagarika" : "Funga"}
        >
          <div className="ussd-dialog" role="dialog" aria-label={label}>
            <pre className="ussd-text">{sim.busy ? "…" : sim.message}</pre>
            {active ? (
              <form
                className="ussd-reply"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send();
                }}
              >
                <input
                  aria-label="Igisubizo"
                  inputMode="numeric"
                  value={sim.reply}
                  disabled={sim.busy}
                  onChange={(event) => setSim({ ...sim, reply: event.target.value.slice(0, 12) })}
                  autoFocus
                />
                <div className="ussd-buttons">
                  <button type="button" onClick={() => setSim(home())}>
                    Hagarika
                  </button>
                  <button type="submit" disabled={sim.busy}>
                    Ohereza
                  </button>
                </div>
              </form>
            ) : (
              <div className="ussd-buttons">
                <button type="button" onClick={() => setSim(home())}>
                  OK
                </button>
              </div>
            )}
          </div>
        </PhoneFrame>
        <div className="phone-tools">
          <section className="tool-card">
            <h3>{sim.channel === "ussd" ? "Isomo rya USSD" : "Ihamagara rya IVR"}</h3>
            <dl className="tool-facts">
              <dt>Uburyo</dt>
              <dd>{label} (API nyayo)</dd>
              {sim.channel === "ussd" && (
                <>
                  <dt>Inyuguti</dt>
                  <dd>
                    {sim.message.length}/{USSD_MAX_CHARS}
                  </dd>
                </>
              )}
              <dt>Session</dt>
              <dd className="truncate">{sim.sessionId || "—"}</dd>
              <dt>Inzira</dt>
              <dd>{sim.steps.join(" › ")}</dd>
            </dl>
            <Button type="button" variant="outline" onClick={() => setSim(home())}>
              Tangira bushya
            </Button>
            <p className="sim-note">
              {sim.channel === "ussd"
                ? "Menyu na progress biva ku `admin/ussd/simulate`."
                : "Menyu n'amasomo biva ku `admin/ivr/simulate` (inyandiko ihabwa nka “ijwi”)."}
            </p>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="phone-stage">
      <PhoneFrame
        status={phone ? "Ifite umurongo" : "Nta nimero"}
        onKey={key}
        onGreen={() => {
          void dial();
        }}
        onRed={() => setSim({ ...sim, dial: sim.dial.slice(0, -1) })}
        greenLabel="Hamagara"
        redLabel="Siba"
      >
        <div className="dialer">
          <p className="sim-note">{phone ?? "Nta nimero (caller ID ntiboneka)"}</p>
          <p className="dialer-number" aria-live="polite">
            {sim.dial || " "}
          </p>
          {sim.message && <p className="ivr-notice">{sim.message}</p>}
        </div>
      </PhoneFrame>
      <div className="phone-tools">
        <section className="tool-card">
          <h3>Tangira igerageza</h3>
          <ol className="tool-steps">
            <li>
              <b>USSD:</b> andika {USSD_CODE} hanyuma buto y'icyatsi.
            </li>
            <li>
              <b>IVR:</b> kanda “Tangira IVR” cyangwa andika IVR / 111.
            </li>
            <li>Menyu n'aho ugeze biva ku serivisi nyayo (enrollments / lessons / progress).</li>
          </ol>
          <div className="tool-row flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSim({ mode: "home", dial: USSD_CODE, message: "" })}
            >
              Andika {USSD_CODE}
            </Button>
            <Button type="button" onClick={() => void startIvr()}>
              Tangira IVR
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
