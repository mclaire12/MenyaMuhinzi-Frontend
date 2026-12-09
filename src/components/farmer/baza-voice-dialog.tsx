import { LoaderCircle, MessageCircle, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { VoicePanel } from "@/components/basic-phone/voice-panel";
import { LessonContent } from "@/components/farmer/lesson-content";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { speakSentencesThen, stopSpeaking, type SpeechHandle } from "@/lib/basic-phone/audio";
import type { Recording } from "@/lib/basic-phone/voice";
import { askAssistantOnLesson, transcribeFarmerVoice } from "@/lib/farmer/voice-baza";
import { lessonSpeechText } from "@/lib/lesson-format";
import { sessionErrorMessage } from "@/lib/api/session-api";

const samples = [
  "Ni ryari nakwimurira ingemwe mu murima?",
  "Nakora iki nisanga amababi afite udukoko?",
  "Ni gute naha amazi neza ku karoti?",
];

type Phase = "ready" | "hearing" | "thinking" | "speaking" | "done";

type Props = {
  open: boolean;
  lessonId: string;
  onOpenChange: (open: boolean) => void;
  onContinueLesson: () => void;
};

/** Umva tab: Baza ikibazo → record → spoken answer (same TTS pipeline as the lesson). */
export function BazaVoiceDialog({ open, lessonId, onOpenChange, onContinueLesson }: Props) {
  const [phase, setPhase] = useState<Phase>("ready");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const speechRef = useRef<SpeechHandle | null>(null);

  useEffect(() => {
    if (!open) return;
    setPhase("ready");
    setQuestion("");
    setAnswer("");
    speechRef.current?.cancel();
    stopSpeaking();
  }, [open, lessonId]);

  useEffect(() => {
    return () => {
      speechRef.current?.cancel();
      stopSpeaking();
    };
  }, []);

  function speakAnswer(markdown: string, then?: () => void) {
    speechRef.current?.cancel();
    const spoken = lessonSpeechText("Igisubizo", markdown);
    setPhase("speaking");
    speechRef.current = speakSentencesThen(spoken, "rw", () => {
      setPhase("done");
      then?.();
    });
  }

  async function runQuestion(text: string, recording: Recording | null) {
    if (!text.trim() && !recording) return;
    setPhase("thinking");
    setAnswer("");
    try {
      const q = recording ? await transcribeFarmerVoice(recording) : text.trim();
      if (!q) {
        toast.error("Nta kibazo cyumvikanye. Ongera uvuge cyangwa wandike.");
        setPhase("ready");
        return;
      }
      setQuestion(q);
      const reply = await askAssistantOnLesson(lessonId, q);
      setAnswer(reply);
      speakAnswer(reply);
    } catch (error) {
      toast.error(
        sessionErrorMessage(
          error,
          "Ntibyashobotse kubaza. Reba urusobe n'uruhushya rwa mikoro, hanyuma ongera ugerageze.",
        ),
      );
      setPhase("ready");
    }
  }

  const busy = phase === "thinking" || phase === "hearing";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(92dvh,680px)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Baza ikibazo</DialogTitle>
          <DialogDescription>
            Isomo rihagaritswe aho wari ugeze. Vuga ikibazo mu Kinyarwanda — tuzagusubiza mu ijwi
            (umunwa umwe n&apos;isomo rya Umva).
          </DialogDescription>
        </DialogHeader>

        {phase === "thinking" && (
          <p className="listen-voice-status" role="status">
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
            Turimo gushaka igisubizo…
          </p>
        )}

        {phase === "speaking" && (
          <p className="listen-voice-status is-live" role="status">
            <Volume2 className="size-4" aria-hidden />
            Umva igisubizo…
          </p>
        )}

        <VoicePanel
          variant="farmer"
          autoSendOnStop={false}
          title="Ikibazo cyawe"
          prompt="Kanda Vuga, uvuge ikibazo cyawe, uhagarike. Nyuma usuzume ijwi, ukande Ohereza ikibazo."
          samples={samples}
          busy={busy}
          submitLabel="Ohereza ikibazo"
          placeholder="Cyangwa wandike hano…"
          onSubmit={(text, recording) => {
            if (!text.trim() && !recording) return;
            void runQuestion(text, recording);
          }}
        />

        {question ? (
          <div className="listen-voice-turn">
            <p className="listen-voice-label">
              <MessageCircle className="size-4" aria-hidden />
              Byumvise
            </p>
            <p className="listen-voice-quote">{question}</p>
          </div>
        ) : null}

        {answer ? (
          <div className="listen-voice-turn listen-voice-answer">
            <div className="listen-voice-answer-head">
              <p className="listen-voice-label">Igisubizo</p>
              {phase !== "speaking" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => speakAnswer(answer)}
                >
                  <Volume2 aria-hidden />
                  Subiramo mu ijwi
                </Button>
              ) : null}
            </div>
            <LessonContent markdown={answer} size="sm" />
          </div>
        ) : null}

        <div className="flex flex-col gap-2 pt-2">
          {phase === "speaking" ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                speechRef.current?.cancel();
                stopSpeaking();
                setPhase("done");
              }}
            >
              Hagarika igisubizo
            </Button>
          ) : null}
          <Button type="button" size="lg" onClick={onContinueLesson}>
            Komeza isomo aho wageze
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}