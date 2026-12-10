import { Pause, Play, RotateCcw } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { lessonSentences, prefetchSpeech, speakThen, stopSpeaking, type SpeechHandle } from "@/lib/basic-phone/audio";
import type { LessonPlaybackHandle } from "@/lib/farmer/lesson-baza-bridge";
import { sceneIndexForSentence, type VideoScene } from "@/lib/lesson-video-scenes";

export type LessonTrack = { title: string; text: string; audio: string; image: string; fallbackImage: string };

function clock(total: number) {
  const safe = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function sentenceIndex(sentences: string[], time: number, duration: number) {
  if (!duration) return 0;
  const total = sentences.reduce((sum, sentence) => sum + sentence.length, 0) || 1;
  const at = (time / duration) * total;
  let cursor = 0;
  for (let index = 0; index < sentences.length; index += 1) {
    cursor += sentences[index]!.length;
    if (at <= cursor) return index;
  }
  return sentences.length - 1;
}

function useLessonTrack(track: LessonTrack) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sentences = useMemo(() => lessonSentences(track.text), [track.text]);
  const [fileOk, setFileOk] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [spoken, setSpoken] = useState(0);
  const spokenRef = useRef(0);
  const speech = useRef<SpeechHandle | null>(null);
  const hush = () => {
    speech.current?.cancel();
    speech.current = null;
    stopSpeaking();
  };

  useEffect(() => {
    setFileOk(true);
    setPlaying(false);
    setTime(0);
    setDuration(0);
    setSpoken(0);
    spokenRef.current = 0;
    hush();
  }, [track.audio, track.text]);

  useEffect(() => () => { hush(); audioRef.current?.pause(); }, []);

  /** No recording for this lesson: its own sentences are read by the AI Kinyarwanda voice (browser voice as fallback). */
  function speakFrom(index: number) {
    hush();
    const sentence = sentences[index];
    if (!sentence) { setPlaying(false); return; }
    spokenRef.current = index;
    setSpoken(index);
    const following = sentences[index + 1];
    if (following) prefetchSpeech(following);
    speech.current = speakThen(sentence, "rw", () => {
      const next = spokenRef.current + 1;
      if (next < sentences.length) speakFrom(next);
      else setPlaying(false);
    });
  }

  function toggle() {
    if (!fileOk) {
      if (playing) { hush(); setPlaying(false); return; }
      const start = spoken >= sentences.length - 1 && !playing ? 0 : spoken;
      setPlaying(true);
      speakFrom(start);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) { audio.pause(); setPlaying(false); return; }
    if (audio.currentTime >= (audio.duration || 0) - 0.2) audio.currentTime = 0;
    void audio.play();
    setPlaying(true);
  }

  function replay() {
    hush();
    setSpoken(0);
    spokenRef.current = 0;
    if (!fileOk) { setPlaying(true); speakFrom(0); return; }
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    void audio.play();
    setPlaying(true);
  }

  function seek(next: number) {
    if (!fileOk) return;
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = next;
    setTime(next);
  }

  function pause() {
    hush();
    audioRef.current?.pause();
    setPlaying(false);
  }

  function pauseForBaza() {
    const wasPlaying = playing;
    pause();
    return wasPlaying;
  }

  function resumeAfterBaza(wasPlaying: boolean) {
    if (!wasPlaying) return;
    if (!fileOk) {
      setPlaying(true);
      speakFrom(spokenRef.current);
      return;
    }
    const audio = audioRef.current;
    if (audio) void audio.play();
    setPlaying(true);
  }

  const index = fileOk ? sentenceIndex(sentences, time, duration) : spoken;
  return {
    audioRef,
    sentences,
    fileOk,
    setFileOk,
    playing,
    time,
    duration,
    setTime,
    setDuration,
    setPlaying,
    index,
    toggle,
    replay,
    seek,
    pause,
    pauseForBaza,
    resumeAfterBaza,
  };
}

function Controls({ playing, time, duration, onToggle, onReplay, onSeek, seekable, playLabel }: { playing: boolean; time: number; duration: number; onToggle: () => void; onReplay: () => void; onSeek: (value: number) => void; seekable: boolean; playLabel: string }) {
  return (
    <div className="lesson-controls">
      <Button type="button" size="lg" onClick={onToggle}>{playing ? <Pause aria-hidden /> : <Play aria-hidden />}{playing ? "Hagarika" : playLabel}</Button>
      <Button type="button" size="lg" variant="outline" onClick={onReplay}><RotateCcw aria-hidden />Subiramo</Button>
      <input aria-label="Aho ijwi rigeze" type="range" min={0} max={duration || 0} step={0.1} value={Math.min(time, duration || 0)} disabled={!seekable || !duration} onChange={(event) => onSeek(Number(event.target.value))} />
      <span>{clock(time)} / {clock(duration)}</span>
    </div>
  );
}

export const VideoStage = forwardRef<
  LessonPlaybackHandle,
  { track: LessonTrack; scenes: VideoScene[]; fallbackImage: string }
>(function VideoStage({ track, scenes, fallbackImage }, ref) {
  const voice = useLessonTrack(track);
  const sceneIndex = sceneIndexForSentence(scenes, voice.index);
  const scene = scenes[sceneIndex];
  const [image, setImage] = useState(scene?.image ?? track.image);
  useEffect(() => {
    const next = scene?.image ?? track.image;
    setImage(next.startsWith("/") ? next : `/${next}`);
  }, [scene?.image, track.image]);
  const caption = voice.sentences[voice.index] ?? track.title;
  useImperativeHandle(ref, () => ({
    pauseForBaza: () => voice.pauseForBaza(),
    resumeAfterBaza: (wasPlaying: boolean) => voice.resumeAfterBaza(wasPlaying),
  }));

  return (
    <div className="lesson-stage">
      <div className={voice.playing ? "lesson-video is-playing" : "lesson-video"}>
        <img
          src={image.startsWith("/") ? image : `/${image}`}
          alt=""
          onError={() => setImage(fallbackImage)}
        />
        <p className="lesson-caption">{caption}</p>
      </div>
      {scenes.length > 1 ? (
        <div className="lesson-scene-dots" aria-hidden>
          {scenes.map((item, index) => (
            <span
              key={item.id}
              className={index === sceneIndex ? "is-on" : index < sceneIndex ? "is-past" : ""}
            />
          ))}
        </div>
      ) : null}
      <audio
        ref={voice.audioRef}
        src={track.audio}
        preload="auto"
        onError={() => voice.setFileOk(false)}
        onLoadedMetadata={(event) => voice.setDuration(event.currentTarget.duration)}
        onTimeUpdate={(event) => voice.setTime(event.currentTarget.currentTime)}
        onEnded={() => voice.setPlaying(false)}
        onPlay={() => voice.setPlaying(true)}
        onPause={() => voice.setPlaying(false)}
      />
      <Controls
        playing={voice.playing}
        time={voice.fileOk ? voice.time : voice.index}
        duration={voice.fileOk ? voice.duration : voice.sentences.length}
        onToggle={voice.toggle}
        onReplay={voice.replay}
        onSeek={voice.seek}
        seekable={voice.fileOk}
        playLabel="Reba"
      />
    </div>
  );
});

export const LessonHtmlVideo = forwardRef<LessonPlaybackHandle, { src: string; title: string }>(
  function LessonHtmlVideo({ src, title }, ref) {
    const videoRef = useRef<HTMLVideoElement>(null);
    useImperativeHandle(ref, () => ({
      pauseForBaza: () => {
        const video = videoRef.current;
        const was = !!(video && !video.paused && !video.ended);
        video?.pause();
        return was;
      },
      resumeAfterBaza: (wasPlaying: boolean) => {
        if (!wasPlaying) return;
        void videoRef.current?.play();
      },
    }));
    return (
      <video
        ref={videoRef}
        className="lesson-own-video"
        src={src}
        controls
        preload="metadata"
        aria-label={title}
      />
    );
  },
);

export const AudioStage = forwardRef<LessonPlaybackHandle, { track: LessonTrack }>(function AudioStage(
  { track },
  ref,
) {
  const voice = useLessonTrack(track);
  useImperativeHandle(ref, () => ({
    pauseForBaza: () => voice.pauseForBaza(),
    resumeAfterBaza: (wasPlaying: boolean) => voice.resumeAfterBaza(wasPlaying),
  }));
  return (
    <div className="lesson-stage">
      <div className="lesson-listen">
        <img src={track.image} alt="" onError={(event) => { event.currentTarget.src = track.fallbackImage; }} />
        <div>
          <b>{track.title}</b>
          <div className="lesson-transcript">
            {voice.sentences.map((sentence, index) => <p key={sentence} className={index === voice.index && voice.playing ? "is-said" : index < voice.index ? "is-past" : ""}>{sentence}</p>)}
          </div>
        </div>
      </div>
      <audio
        ref={voice.audioRef}
        src={track.audio}
        preload="auto"
        onError={() => voice.setFileOk(false)}
        onLoadedMetadata={(event) => voice.setDuration(event.currentTarget.duration)}
        onTimeUpdate={(event) => voice.setTime(event.currentTarget.currentTime)}
        onEnded={() => voice.setPlaying(false)}
        onPlay={() => voice.setPlaying(true)}
        onPause={() => voice.setPlaying(false)}
      />
      <Controls playing={voice.playing} time={voice.fileOk ? voice.time : voice.index} duration={voice.fileOk ? voice.duration : voice.sentences.length} onToggle={voice.toggle} onReplay={voice.replay} onSeek={voice.seek} seekable={voice.fileOk} playLabel="Umva" />
    </div>
  );
});
