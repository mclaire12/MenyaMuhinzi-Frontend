import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { FarmerAssistantChat } from "@/components/farmer/farmer-assistant-chat";
import { BazaVoiceDialog } from "@/components/farmer/baza-voice-dialog";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  enhanceBazaOpen,
  type BazaOpenOptions,
} from "@/lib/farmer/lesson-baza-bridge";

export type { BazaOpenOptions };

type BazaAssistantContextValue = {
  open: (options?: BazaOpenOptions) => void;
  close: () => void;
  isOpen: boolean;
};

const BazaAssistantContext = createContext<BazaAssistantContextValue | null>(null);

export function useBazaAssistant() {
  const ctx = useContext(BazaAssistantContext);
  if (!ctx) {
    throw new Error("useBazaAssistant must be used within BazaAssistantProvider");
  }
  return ctx;
}

export function BazaAssistantProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const [context, setContext] = useState<BazaOpenOptions>({});
  const contextRef = useRef(context);
  contextRef.current = context;

  const resumeLesson = useCallback(() => {
    contextRef.current.resumeLesson?.();
    contextRef.current = {};
    setContext({});
  }, []);

  const open = useCallback((options?: BazaOpenOptions) => {
    const next = enhanceBazaOpen(options ?? {});
    setContext(next);
    contextRef.current = next;
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    resumeLesson();
  }, [resumeLesson]);

  const closeVoice = useCallback(() => {
    setOpen(false);
    resumeLesson();
  }, [resumeLesson]);

  const value = useMemo(
    () => ({ open, close, isOpen }),
    [open, close, isOpen],
  );

  const panelKey = `${context.courseId ?? ""}:${context.lessonId ?? ""}:${isOpen ? "open" : "closed"}`;
  const voiceMode = context.mode === "voice" && !!context.lessonId;

  return (
    <BazaAssistantContext.Provider value={value}>
      {children}
      {voiceMode ? (
        <BazaVoiceDialog
          open={isOpen}
          lessonId={context.lessonId!}
          onOpenChange={(next) => {
            if (!next) closeVoice();
          }}
          onContinueLesson={closeVoice}
        />
      ) : (
        <Sheet
          open={isOpen}
          onOpenChange={(next) => {
            if (!next) close();
            else setOpen(true);
          }}
        >
          <SheetContent
            side="right"
            className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl"
            aria-describedby="baza-sheet-desc"
          >
            <SheetHeader className="space-y-1 border-b px-6 py-4 text-left">
              <SheetTitle>Baza ikibazo</SheetTitle>
              <SheetDescription id="baza-sheet-desc">
                Ubaza utavuye ku rupapuro rw&apos;isomo — ufunze ufite uko wifuza.
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-hidden">
              <FarmerAssistantChat
                key={panelKey}
                variant="panel"
                initialCourseId={context.courseId}
                lessonId={context.lessonId}
              />
            </div>
          </SheetContent>
        </Sheet>
      )}
    </BazaAssistantContext.Provider>
  );
}

type BazaAssistantButtonProps = ButtonProps & BazaOpenOptions & {
  children?: ReactNode;
};

/** Opens the on-page Baza panel instead of navigating to /assistant. */
export function BazaAssistantButton({
  courseId,
  lessonId,
  children = "Baza ikibazo",
  onClick,
  ...props
}: BazaAssistantButtonProps) {
  const { open } = useBazaAssistant();
  return (
    <Button
      type="button"
      {...props}
      onClick={(event) => {
        onClick?.(event);
        open({ courseId, lessonId });
      }}
    >
      {children}
    </Button>
  );
}