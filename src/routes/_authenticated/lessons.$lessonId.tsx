import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Circle, Headphones, LoaderCircle, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BazaAssistantButton } from "@/components/farmer/baza-assistant";
import { LearningFeedback } from "@/components/learning-ui";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AudioStage, LessonHtmlVideo, VideoStage, type LessonTrack } from "@/components/farmer/players";
import {
  buildVideoScenesFromLesson,
  enrichVideoScenesForSpeech,
  parseVideoScenesFromResources,
} from "@/lib/lesson-video-scenes";
import { LessonContent } from "@/components/farmer/lesson-content";
import { lessonSpeechText } from "@/lib/lesson-format";

/** Stored media keys are relative to the site root (e.g. "media/audio/x.wav"). */
function mediaUrl(ref: string | undefined): string | null {
  const value = ref?.trim();
  if (!value) return null;
  return /^(https?:)?\/\//i.test(value) || value.startsWith("/") ? value : `/${value}`;
}
import {
  allLessons,
  courseDetailQuery,
  fetchLessonContent,
  myLearningQuery,
  saveLessonProgress,
} from "@/lib/learning";
import { sessionErrorMessage } from "@/lib/api/session-api";
import { useAuth } from "@/hooks/use-auth";
import {
  setLessonBazaEnhance,
  type LessonPlaybackHandle,
} from "@/lib/farmer/lesson-baza-bridge";

export const Route = createFileRoute("/_authenticated/lessons/$lessonId")({
  head: () => ({ meta: [{ title: "Kwiga — MenyaMuhinzi" }, { name: "description", content: "Soma, reba cyangwa wumve isomo." }, { property: "og:title", content: "Kwiga — MenyaMuhinzi" }, { property: "og:description", content: "Iga ubuhinzi bw’imboga ku muvuduko wawe." }, { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary" }] }),
  component: LessonPage,
});

function LessonPage() {
  const { lessonId } = Route.useParams();
  const { user } = useAuth();
  const uid = user?.id;
  const qc = useQueryClient();
  const contentState = useQuery({
    queryKey: ["lesson-content", lessonId],
    queryFn: () => fetchLessonContent(lessonId),
  });
  const courseId = contentState.data?.courseId;
  const courseState = useQuery(courseDetailQuery(courseId, !!courseId));
  const course = courseState.data;
  const mineState = useQuery(myLearningQuery(uid));
  const { data: mine } = mineState;
  const [saving, setSaving] = useState(false);
  const [learnTab, setLearnTab] = useState("read");
  const learnTabRef = useRef(learnTab);
  learnTabRef.current = learnTab;
  const listenRef = useRef<LessonPlaybackHandle>(null);
  const watchRef = useRef<LessonPlaybackHandle>(null);

  useEffect(() => {
    setLessonBazaEnhance((opts) => {
      if (learnTabRef.current === "listen" && listenRef.current) {
        const wasPlaying = listenRef.current.pauseForBaza();
        return {
          ...opts,
          mode: "voice",
          resumeLesson: () => listenRef.current?.resumeAfterBaza(wasPlaying),
        };
      }
      if (learnTabRef.current === "watch" && watchRef.current) {
        const wasPlaying = watchRef.current.pauseForBaza();
        return {
          ...opts,
          mode: "chat",
          resumeLesson: () => watchRef.current?.resumeAfterBaza(wasPlaying),
        };
      }
      return opts;
    });
    return () => setLessonBazaEnhance(null);
  }, []);

  const lessons = course ? allLessons(course) : [];
  const idx = lessons.findIndex((l) => l.id === lessonId);
  const lessonMeta = lessons[idx];
  const next = lessons[idx + 1];
  const prev = lessons[idx - 1];
  const done = mine?.progress.some((p) => p.lesson_id === lessonId && p.status === "completed");
  const started = mine?.progress.some((p) => p.lesson_id === lessonId && p.status === "in_progress");
  const body = contentState.data?.mainContent || lessonMeta?.body || "";
  const title = contentState.data?.title || lessonMeta?.title || "";
  const keyPoints = contentState.data?.learningObjectives || lessonMeta?.key_points || [];
  const duration =
    contentState.data?.estimatedDurationMinutes || lessonMeta?.duration_minutes || 10;

  useEffect(() => {
    if (!uid || !contentState.data || mine === undefined) return;
    if (mine.progress.some((p) => p.lesson_id === lessonId)) return;
    void saveLessonProgress(lessonId, 10, "WEB").then(() =>
      qc.invalidateQueries({ queryKey: ["my-learning"] }),
    );
  }, [uid, lessonId, contentState.data, mine, qc]);

  useEffect(() => () => { if (typeof window !== "undefined") window.speechSynthesis?.cancel(); }, [lessonId]);

  if (contentState.isLoading || courseState.isLoading || mineState.isLoading) {
    return (
      <div className="lesson-page space-y-6" role="status" aria-label="Birimo gufunguka">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-12 w-3/4" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (contentState.isError || courseState.isError || mineState.isError) {
    return (
      <LearningFeedback
        error
        retry={() => {
          contentState.refetch();
          courseState.refetch();
          mineState.refetch();
        }}
      />
    );
  }
  if (!course || !title) {
    return <LearningFeedback title="Isomo ntiribonetse" text="Subira ku masomo uhitemo irindi." />;
  }

  async function complete() {
    if (!uid) return;
    setSaving(true);
    try {
      await saveLessonProgress(lessonId, 100, "WEB");
      toast.success("Isomo rirangiye!");
      await qc.invalidateQueries({ queryKey: ["my-learning"] });
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Ntibishoboye kubika aho ugeze."));
    } finally {
      setSaving(false);
    }
  }

  const crop = course.vegetables?.slug ?? "tomato";
  // Read, Watch and Listen all come from this lesson only: its own text, and media stored
  // for this lesson id. Without its own recording, the lesson's own text is spoken.
  const resources = contentState.data?.resources ?? [];
  const ownAudio = mediaUrl(resources.find((item) => item.resourceType === "AUDIO")?.contentRef);
  const ownVideo = mediaUrl(resources.find((item) => item.resourceType === "VIDEO")?.contentRef);
  const track: LessonTrack = {
    title,
    text: lessonSpeechText(title, body),
    audio: ownAudio ?? `/media/lessons/${lessonId}.wav`,
    image: `/media/lessons/${lessonId}.jpg`,
    fallbackImage: `/media/lessons/${crop}-m1-l1.jpg`,
  };

  let moduleIndex = 0;
  let lessonIndexInModule = idx;
  for (const [mi, mod] of course.course_modules.entries()) {
    const li = mod.lessons.findIndex((l) => l.id === lessonId);
    if (li >= 0) {
      moduleIndex = mi;
      lessonIndexInModule = li;
      break;
    }
  }

  const storedScenes = parseVideoScenesFromResources(
    resources.map((item) => ({
      title: item.title,
      description: (item as { description?: string | null }).description ?? null,
      mimeType: (item as { mimeType?: string | null }).mimeType ?? null,
    })),
  );
  const rawVideoScenes =
    storedScenes?.map((scene) => ({
      ...scene,
      image: mediaUrl(scene.image.replace(/^\//, "")) ?? scene.image,
    })) ??
    buildVideoScenesFromLesson({
      lessonId,
      lessonTitle: title,
      body,
      cropSlug: crop,
      moduleIndex,
      lessonIndex: lessonIndexInModule,
      speechText: track.text,
      extraImages: resources
        .filter((item) => item.resourceType === "IMAGE")
        .map((item) => mediaUrl(item.contentRef))
        .filter((value): value is string => !!value),
    });
  const videoScenes = enrichVideoScenesForSpeech(rawVideoScenes, track.text, body);

  return (
    <div className="lesson-page">
      <Button asChild variant="link" className="px-0"><Link to="/courses/$slug" params={{ slug: course.slug }}><ArrowLeft aria-hidden />{course.title}</Link></Button>
      <p className="eyebrow mt-6">Isomo {idx + 1} kuri {lessons.length} · Iminota {duration}{done ? " · Byarangiye" : started ? " · Waratangiye" : ""}</p>
      <h1 className="mt-3 text-3xl sm:text-4xl">{title}</h1>

      <div className="lesson-layout"><div>
      <Tabs value={learnTab} onValueChange={setLearnTab}>
        <TabsList className="grid h-14 w-full grid-cols-3">
          <TabsTrigger value="read" className="h-12 text-base"><BookOpen className="mr-2 size-5" aria-hidden />Soma</TabsTrigger>
          <TabsTrigger value="watch" className="h-12 text-base"><PlayCircle className="mr-2 size-5" aria-hidden />Reba</TabsTrigger>
          <TabsTrigger value="listen" className="h-12 text-base"><Headphones className="mr-2 size-5" aria-hidden />Umva</TabsTrigger>
        </TabsList>
        <TabsContent value="read" className="space-y-7 pt-6">
          <LessonContent markdown={body} />
          <div className="key-points">
            <h2 className="mb-3 text-xl font-semibold text-secondary-foreground">Ibyo kwibuka</h2>
            <ul className="space-y-2">
              {keyPoints.map((k) => (
                <li key={k} className="flex gap-2"><CheckCircle2 className="mt-1 size-5 shrink-0 text-primary" aria-hidden />{k}</li>
              ))}
            </ul>
          </div>
        </TabsContent>
        <TabsContent value="watch" className="pt-4">
          {ownVideo ? (
            <LessonHtmlVideo ref={watchRef} src={ownVideo} title={title} />
          ) : (
            <VideoStage
              ref={watchRef}
              track={track}
              scenes={videoScenes}
              fallbackImage={track.fallbackImage}
            />
          )}
        </TabsContent>
        <TabsContent value="listen" className="space-y-4 pt-4">
          <AudioStage ref={listenRef} track={track} />
        </TabsContent>
      </Tabs>

      <div className="mt-10 flex flex-wrap gap-3 border-t pt-6">
        {done ? (
          <p className="flex items-center gap-2 font-bold text-primary"><CheckCircle2 aria-hidden /> Warangije iri somo</p>
        ) : (
          <Button size="xl" disabled={saving} onClick={complete}>{saving ? <LoaderCircle className="animate-spin" aria-hidden /> : <CheckCircle2 aria-hidden />}Narangije isomo</Button>
        )}
        {prev && <Button asChild size="xl" variant="outline"><Link to="/lessons/$lessonId" params={{ lessonId: prev.id }}><ArrowLeft aria-hidden />Ibanze</Link></Button>}
        {next && (
          <Button asChild size="xl" variant="outline"><Link to="/lessons/$lessonId" params={{ lessonId: next.id }}>Ikurikira <ArrowRight aria-hidden /></Link></Button>
        )}
        <BazaAssistantButton size="xl" variant="outline" courseId={course.id} lessonId={lessonId} />
      </div>
      </div><aside className="lesson-aside"><p className="eyebrow mb-4">AMASOMO MURI IKI GICE</p><h2 className="mb-5 text-xl">{course.title}</h2><ul className="space-y-2">{lessons.map((l, i) => <li key={l.id}><Link to="/lessons/$lessonId" params={{ lessonId: l.id }} aria-current={l.id === lessonId ? "page" : undefined} className={`flex items-start gap-3 rounded-md p-3 text-sm transition-colors hover:bg-secondary ${l.id === lessonId ? "bg-secondary font-bold text-primary" : "text-muted-foreground"}`}>{mine?.progress.some(p => p.lesson_id === l.id && p.status === "completed") ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> : <Circle className="mt-0.5 size-4 shrink-0" aria-hidden />}<span><span className="mb-1 block text-xs">Isomo {i + 1}</span>{l.title}</span></Link></li>)}</ul></aside></div>
    </div>
  );
}
