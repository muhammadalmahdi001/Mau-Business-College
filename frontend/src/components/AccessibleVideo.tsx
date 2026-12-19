// A42 ACC008/009/010/027 — a video that carries the lesson's published captions, a transcript and an audio-description link. Caption files are fetched with the learner's sign-in and handed to <track> as blob URLs, because <track> cannot send an Authorization header.
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/api";

type Alt = { id: string; kind: string; language: string; body: string | null; url: string | null };
type Props = { src: string; lessonId?: string; className?: string };

export default function AccessibleVideo({ src, lessonId, className }: Props) {
  const [alts, setAlts] = useState<Alt[]>([]);
  const [tracks, setTracks] = useState<{ language: string; url: string }[]>([]);
  const urls = useRef<string[]>([]);
  useEffect(() => {
    if (!lessonId) return;
    let live = true;
    apiFetch<{ alternatives: Alt[] }>(`/registry-acc42/lessons/${lessonId}/alternatives`)
      .then((r) => {
        if (!live) return;
        setAlts(r.alternatives);
        const t = r.alternatives
          .filter((a) => a.kind === "caption" && a.body)
          .map((a) => {
            const vtt = a.body!.trimStart().startsWith("WEBVTT")
              ? a.body!
              : "WEBVTT\n\n" + a.body!.replace(/(\d),(\d{3})/g, "$1.$2");
            const url = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
            urls.current.push(url);
            return { language: a.language, url };
          });
        setTracks(t);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      urls.current.forEach((u) => URL.revokeObjectURL(u));
      urls.current = [];
    };
  }, [lessonId]);
  const transcript = alts.find((a) => a.kind === "transcript" && a.body);
  const described = alts.find((a) => a.kind === "audio_description" && (a.url || a.body));
  return (
    <div className="space-y-2">
      <video
        controls
        preload="metadata"
        src={src}
        className={className ?? "w-full rounded-sm bg-ink/90"}
      >
        {tracks.map((t, i) => (
          <track
            key={t.language}
            kind="captions"
            src={t.url}
            srcLang={t.language}
            label={t.language.toUpperCase()}
            default={i === 0}
          />
        ))}
      </video>
      {lessonId && !tracks.length && (
        <p className="text-xs text-ink/70">
          No captions have been added to this video yet.{" "}
          <a
            className="underline"
            href={`/student/accessibility?report=${encodeURIComponent(lessonId)}`}
          >
            Report a problem
          </a>{" "}
          and the course team will be notified.
        </p>
      )}
      {transcript && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Transcript</summary>
          <div className="mt-2 whitespace-pre-wrap text-ink/80">{transcript.body}</div>
        </details>
      )}
      {described &&
        (described.url ? (
          <p className="text-sm">
            <a className="underline" href={described.url}>
              Audio-described version
            </a>
          </p>
        ) : (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Audio description (text)</summary>
            <div className="mt-2 whitespace-pre-wrap text-ink/80">{described.body}</div>
          </details>
        ))}
    </div>
  );
}
