"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type FormEvent,
} from "react";
import type { UploadTask } from "firebase/storage";

import { useUser } from "@/app/components/AppShell";
import { DemoUploadNotice } from "@/app/components/DemoNotice";
import { FilmingGuide } from "@/app/components/analyze/FilmingGuide";
import { LogSwimForm } from "@/app/components/analyze/LogSwimForm";
import {
  inputClass,
  labelClass,
  MoreDetails,
  StrokeCountField,
  SwimFields,
} from "@/app/components/analyze/SwimFields";
import { FormError } from "@/app/components/fields";
import { UploadIcon } from "@/app/components/icons";
import { HeroPanel, PageIntro, Segmented } from "@/app/components/kit";
import { ButtonLink } from "@/app/components/ui";
import { DEMO } from "@/app/lib/access";
import { describeFirebaseError } from "@/app/lib/firebase";
import { checkSwim } from "@/app/lib/swimLog";
import {
  CAMERAS,
  checkVideoFile,
  DISTANCES,
  formatBytes,
  formatDuration,
  MAX_VIDEO_BYTES,
  POOL_LENGTHS,
  requestAnalysis,
  STROKES,
  SWIM_TYPE_OPTIONS,
  swimTypeOf,
  uploadVideo,
} from "@/app/lib/videos";

// The longest clip the backend analyses (AQUATRACK_MAX_VIDEO_SECONDS, 180 unless the
// deployment says otherwise). A longer clip is refused there, so say it before the upload.
const MAX_CLIP_SECONDS = 180;

// Small controls that sit on the deep panel.
const onDeepButton =
  "min-h-10 rounded-full border border-white/35 bg-white/5 px-4 text-sm font-medium text-white transition hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50";

// Why this file can't be uploaded, said with what to do next; null if it can.
function fileProblem(file: File): string | null {
  const problem = checkVideoFile(file);
  if (!problem) return null;
  if (file.size > MAX_VIDEO_BYTES)
    return `This file is ${formatBytes(file.size)}. The limit is 500 MB: trim the clip to one or two lengths, or export it at a lower resolution.`;
  if (file.size === 0) return "That file is empty. Choose another video.";
  return problem;
}

const noChange = () => () => {};

function localIsoDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Mode = "video" | "log";
const readMode = (): Mode =>
  new URLSearchParams(window.location.search).get("mode") === "log" ? "log" : "video";

// "Add a swim" (Phase 10G): two ways in, one at a time. "Analyze video" uploads a clip with
// the swim's distance and time and runs the technique analysis; "Log swim" saves the distance
// and time only, with no video and no analysis. The URL keeps the choice (?mode=log).
export default function AddSwimPage() {
  // The mode in the address (?mode=log) until the swimmer picks one here.
  const [chosen, setChosen] = useState<Mode | null>(null);
  const fromUrl = useSyncExternalStore(noChange, readMode, () => "video" as Mode);
  const mode = chosen ?? fromUrl;
  const today = useSyncExternalStore(noChange, () => localIsoDay(), () => "");
  function choose(next: Mode) {
    setChosen(next);
    const url = next === "log" ? "?mode=log" : window.location.pathname;
    window.history.replaceState(null, "", url);
  }
  return (
    <div className="aq-stagger">
      <PageIntro title="Add a swim" />
      <div className="mb-5" data-add-mode>
        <Segmented
          label="How to add the swim"
          value={mode}
          onChange={choose}
          options={[
            { id: "video", label: "Analyze video" },
            { id: "log", label: "Log swim" },
          ]}
        />
        <p className="mt-2 px-1 text-sm text-slate-600">
          {mode === "video"
            ? "Upload a clip for technique feedback, with your distance and time."
            : "Save your distance and time without a video. No analysis is run."}
        </p>
      </div>
      {mode === "video" ? <AnalyzeVideo /> : <LogSwimForm today={today} />}
    </div>
  );
}

function AnalyzeVideo() {
  const user = useUser();
  const input = useRef<HTMLInputElement>(null);
  const task = useRef<UploadTask | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [camera, setCamera] = useState(CAMERAS[0].value);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Problems with the chosen file show by the drop zone, where the file was chosen.
  const [fileError, setFileError] = useState<string | null>(null);
  // `analysis` says whether the backend accepted the analysis request for the upload.
  const [saved, setSaved] = useState<{
    id: string;
    name: string;
    analysis: "started" | "not-started";
  } | null>(null);
  // Today in the browser; "" in the server's HTML (prerendered at build time, in UTC), so
  // the first render in the browser matches it and the date is filled in right after.
  const today = useSyncExternalStore(
    noChange,
    () => localIsoDay(),
    () => "",
  );
  const uploading = progress !== null;

  // Leaving the page mid-upload stops the upload and frees the preview.
  const previewRef = useRef<string | null>(null);
  useEffect(
    () => () => {
      task.current?.cancel();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  // A local link to the chosen file so it can play before it's uploaded.
  function setPreview(next: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = next ? URL.createObjectURL(next) : null;
    setPreviewUrl(previewRef.current);
  }

  function choose(next: File | undefined | null) {
    if (uploading || !next) return;
    const problem = fileProblem(next);
    setFileError(problem);
    setError(null);
    if (problem) return;
    setFile(next);
    setPreview(next);
    setDuration(null);
    setPreviewFailed(false);
  }

  function clearFile() {
    setFile(null);
    setPreview(null);
    setDuration(null);
    setPreviewFailed(false);
    if (input.current) input.current.value = "";
  }

  function onDrag(event: DragEvent, over: boolean) {
    event.preventDefault();
    if (!uploading) setDragging(over);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const files = event.dataTransfer.files;
    if (files.length > 1) return setFileError("Drop one video at a time.");
    choose(files[0]);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading || !user) return;
    if (!file) {
      // The message appears by the drop zone; on a phone that is above the button.
      input.current?.parentElement?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return setFileError("Choose a video first.");
    }
    const problem = fileProblem(file);
    if (problem) return setFileError(problem);

    // The backend refuses a longer clip after the upload, so it is not sent. The warning by
    // the drop zone already says why and what to do; bring it into view.
    if (duration !== null && duration > MAX_CLIP_SECONDS)
      return input.current?.parentElement?.scrollIntoView({ block: "nearest", behavior: "smooth" });

    const form = new FormData(event.currentTarget);
    // The completed swim, as entered: required, and never taken from the clip's length.
    const swim = checkSwim(
      String(form.get("swim_distance") ?? ""),
      String(form.get("swim_time") ?? ""),
      String(form.get("stroke_count") ?? ""),
    );
    if (!swim.ok) return setError(swim.error);
    const sessionDate = String(form.get("session_date") ?? "");
    if (sessionDate && sessionDate > today)
      return setError("The swim date can't be in the future.");

    setError(null);
    setProgress(0);
    try {
      const id = await uploadVideo(
        user.uid,
        file,
        {
          stroke: String(form.get("stroke")),
          camera,
          distance: String(form.get("distance")),
          poolLength: String(form.get("pool_length")),
          swimType: swimTypeOf(form.get("swim_type")) || undefined,
          swimDistanceM: swim.value.distanceM,
          swimTimeS: swim.value.timeS,
          strokeCount: swim.value.strokeCount ?? undefined,
          sessionDate: sessionDate || undefined,
          durationSeconds: duration
            ? Math.round(duration * 10) / 10
            : undefined,
          comments: String(form.get("comments") ?? "").trim(),
          wantFeedback: form.get("want_feedback") === "on",
          wantPlan: form.get("want_plan") === "on",
        },
        setProgress,
        (t) => (task.current = t),
      );
      // The upload is safe at this point. Analysis runs in the background; if the request
      // can't be sent now, the video's page offers to start it.
      const request = await requestAnalysis(id);
      setSaved({
        id,
        name: file.name,
        analysis: request.ok ? "started" : "not-started",
      });
      clearFile();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setError(
        code === "storage/canceled"
          ? "Upload cancelled. Your details are still filled in."
          : `${describeFirebaseError(err)} Your details are still filled in, so you can try again.`,
      );
    } finally {
      task.current = null;
      setProgress(null);
    }
  }

  if (saved) {
    return (
      <div
        className="aq-card aq-enter mx-auto mt-6 flex max-w-lg flex-col items-center px-6 py-10 text-center"
        role="status"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sky-100 text-sky-700">
          <svg
            viewBox="0 0 24 24"
            className="h-7 w-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">
          Video uploaded
        </h1>
        <p className="mt-1 max-w-sm text-sm break-words text-slate-600">
          {saved.name} is in your history.{" "}
          {saved.analysis === "started"
            ? "Analysis has started."
            : "Analysis couldn't be started just now. Start it from the video's page."}
        </p>
        <div className="mt-5 flex flex-col items-center gap-2">
          <ButtonLink href={`/history/${saved.id}`}>
            {saved.analysis === "started" ? "See the analysis" : "Open your video"}
          </ButtonLink>
          <button
            type="button"
            onClick={() => setSaved(null)}
            className="min-h-10 rounded-full px-4 text-sm font-medium text-sky-700 hover:text-sky-900"
          >
            Upload another
          </button>
        </div>
      </div>
    );
  }

  const tooLong = duration !== null && duration > MAX_CLIP_SECONDS;
  const percent = Math.round((progress ?? 0) * 100);
  const dragHandlers = {
    onDragEnter: (e: DragEvent) => onDrag(e, true),
    onDragOver: (e: DragEvent) => onDrag(e, true),
    onDragLeave: (e: DragEvent) => onDrag(e, false),
    onDrop,
  };

  return (
    <div>
      {DEMO && (
        <div className="mb-6">
          <DemoUploadNotice />
        </div>
      )}

      <form
        onSubmit={onSubmit}
        className="grid gap-4 lg:grid-cols-5 lg:grid-rows-[auto_1fr] lg:gap-6"
        noValidate
      >
        <div className="min-w-0 lg:col-span-3">
          <input
            ref={input}
            id="video"
            type="file"
            accept="video/*,.mp4,.mov,.m4v,.webm"
            className="sr-only"
            disabled={uploading}
            onChange={(e) => choose(e.target.files?.[0])}
          />
          <HeroPanel
            as="div"
            image="reach"
            side="left"
            position="12% 60%"
            {...dragHandlers}
            className={`transition ${dragging ? "ring-4 ring-sky-400/60" : ""}`}
          >
            {file && previewUrl ? (
              <div className="px-3 py-8 sm:px-4">
                {previewFailed ? (
                  <div className="flex aspect-video flex-col items-center justify-center rounded-2xl bg-black/30 px-6 text-center text-sm">
                    <p className="font-semibold">This browser can&apos;t preview this file</p>
                    <p className="mt-1 text-sky-100/80">
                      Some phone videos (HEVC .mov) only play in Safari. You can still upload
                      it.
                    </p>
                  </div>
                ) : (
                  <video
                    key={previewUrl}
                    src={previewUrl}
                    controls
                    muted
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={(e) =>
                      setDuration(
                        Number.isFinite(e.currentTarget.duration)
                          ? e.currentTarget.duration
                          : null,
                      )
                    }
                    onError={() => setPreviewFailed(true)}
                    className="aspect-video w-full rounded-2xl bg-black object-contain"
                    aria-label={`Preview of ${file.name}`}
                  />
                )}
                {/* The file's line, its buttons and the progress sit on one deep block. */}
                <div className="aq-hero-inset mt-3 bg-[#04213f]/70! px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="truncate font-medium">{file.name}</p>
                    <p className="text-sm text-sky-100/80 tabular-nums">
                      {formatBytes(file.size)}
                      {duration !== null && ` · ${formatDuration(duration)}`}
                    </p>
                  </div>
                  {uploading ? (
                    <button
                      type="button"
                      onClick={() => task.current?.cancel()}
                      className={onDeepButton}
                    >
                      Cancel
                    </button>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => input.current?.click()}
                        className={onDeepButton}
                      >
                        Replace
                      </button>
                      <button type="button" onClick={clearFile} className={onDeepButton}>
                        Remove
                      </button>
                    </div>
                  )}
                </div>
                {uploading && (
                  <div className="aq-fade pt-3" aria-live="polite">
                    <div
                      role="progressbar"
                      aria-label="Upload progress"
                      aria-valuenow={percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-2.5 overflow-hidden rounded-full bg-white/15"
                    >
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-300 to-cyan-200 transition-[width] duration-300"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-sm text-sky-100/90 tabular-nums">
                      {percent < 100 ? `Uploading… ${percent}%` : "Saving…"}
                    </p>
                  </div>
                )}
                </div>
              </div>
            ) : (
              <label
                htmlFor="video"
                className="group flex min-h-64 cursor-pointer items-center justify-center rounded-[inherit] px-4 py-8 transition focus-within:ring-4 focus-within:ring-sky-300/60 sm:min-h-80 sm:justify-end sm:px-7"
              >
                {/* The drop target: a dashed block on the navy side, clear of the swimmer. */}
                <span
                  className={`aq-hero-inset flex w-full flex-col items-center border-2! border-dashed! px-5 py-9 text-center transition-colors sm:w-[58%] ${
                    dragging
                      ? "border-white! bg-[#04213f]/80!"
                      : "border-white/45! bg-[#04213f]/60! group-hover:bg-[#04213f]/75!"
                  }`}
                >
                  <span
                    className={`flex h-16 w-16 items-center justify-center rounded-full bg-white text-[#075985] shadow-lg transition-transform ${dragging ? "scale-110" : ""}`}
                  >
                    <UploadIcon className="h-7 w-7" />
                  </span>
                  <span className="mt-4 font-[family-name:var(--font-display)] text-2xl font-semibold tracking-wide text-balance">
                    {dragging ? "Drop the video here" : "Choose a video or drag it here"}
                  </span>
                  <span className="mt-1 text-sm text-sky-100/85">One clip at a time</span>
                </span>
              </label>
            )}
          </HeroPanel>

          <p className="mt-2.5 px-1 text-xs text-slate-500">
            MP4, MOV or WebM · up to 500 MB · up to {MAX_CLIP_SECONDS} seconds
          </p>

          {fileError && (
            <div className="aq-pop mt-2.5">
              <FormError message={fileError} />
            </div>
          )}
          {tooLong && (
            <p
              role="alert"
              className="aq-pop mt-2.5 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"
            >
              This clip is {formatDuration(duration!)} long. Clips over {MAX_CLIP_SECONDS}{" "}
              seconds aren&apos;t analyzed: trim it to one or two lengths first.
            </p>
          )}
        </div>

        <div className="aq-card min-w-0 space-y-4 p-4 sm:p-5 lg:col-span-2 lg:row-span-2 lg:self-start">
          <SwimFields note="For the whole swim the clip comes from, not the clip's length." />
          <fieldset>
            <legend className={`${labelClass} mb-1.5`}>Filming angle</legend>
            <div className="grid grid-cols-2 gap-2">
              {CAMERAS.map((c) => (
                <label
                  key={c.value}
                  className={`flex min-h-12 cursor-pointer flex-col justify-center rounded-xl border px-3 py-1.5 transition focus-within:ring-4 focus-within:ring-sky-600/20 ${
                    camera === c.value
                      ? "border-sky-600 bg-sky-50"
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="camera"
                    value={c.value}
                    checked={camera === c.value}
                    onChange={() => setCamera(c.value)}
                    className="sr-only"
                  />
                  <span className="block text-sm font-medium text-slate-900">{c.value}</span>
                  <span className="flex items-center gap-1.5 text-xs text-slate-500">
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${c.support === "full" ? "bg-sky-600" : "border border-slate-400"}`}
                    />
                    {c.support === "full" ? "Supported" : "Limited analysis"}
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-600" role="status">
              {CAMERAS.find((c) => c.value === camera)?.detail}
            </p>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1">
              <label htmlFor="stroke" className={labelClass}>
                Stroke
              </label>
              <select id="stroke" name="stroke" className={inputClass} defaultValue="Freestyle">
                {STROKES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>

          <MoreDetails>
            <div className="min-w-0 space-y-1">
              <label htmlFor="session_date" className={labelClass}>
                Date of the swim
              </label>
              <input
                id="session_date"
                name="session_date"
                type="date"
                key={today /* an uncontrolled field: remounted once when the date is known */}
                defaultValue={today}
                max={today || undefined}
                className={inputClass}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="swim_type" className={labelClass}>
                Purpose
              </label>
              <select id="swim_type" name="swim_type" className={inputClass} defaultValue="">
                {SWIM_TYPE_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="pool_length" className={labelClass}>
                Pool length
              </label>
              <select
                id="pool_length"
                name="pool_length"
                className={inputClass}
                defaultValue="25 m"
              >
                {POOL_LENGTHS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="distance" className={labelClass}>
                Distance shown in the clip
              </label>
              <select id="distance" name="distance" className={inputClass} defaultValue="50 m">
                {DISTANCES.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </div>
            <StrokeCountField />
            <div className="col-span-2 space-y-1">
              <label htmlFor="comments" className={labelClass}>
                Session notes
              </label>
              <textarea
                id="comments"
                name="comments"
                rows={2}
                maxLength={2000}
                placeholder="How did it feel?"
                className={`${inputClass} resize-y`}
              />
            </div>
          </MoreDetails>

          <fieldset>
            <legend className={`${labelClass} mb-1`}>What would you like back?</legend>
            <div className="flex flex-wrap gap-x-5">
              {[
                ["want_feedback", "Technique feedback"],
                ["want_plan", "Training plan suggestion"],
              ].map(([name, label]) => (
                <label key={name} className="flex min-h-10 items-center gap-2 text-sm text-slate-900">
                  <input
                    type="checkbox"
                    name={name}
                    defaultChecked
                    className="h-4 w-4 rounded border-slate-300 accent-sky-700"
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              Saved with the video. They don&apos;t change what is measured.
            </p>
          </fieldset>

          <FormError message={error} />
          <button
            type="submit"
            disabled={uploading || !user}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-sky-700 px-5 font-semibold text-white shadow-sm transition hover:bg-sky-800 focus-visible:ring-4 focus-visible:ring-sky-600/30 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          >
            {uploading ? `Uploading… ${percent}%` : "Upload and analyze"}
          </button>
          <p className="text-xs text-slate-500" data-ai-disclosure>
            AI coaching looks at your swim: a few dozen still frames of the video, cut out around
            the swimmer, are sent with the measurements to the AI provider (OpenAI). Your name,
            e-mail and notes are not sent.
          </p>
        </div>

        <div className="min-w-0 lg:col-span-3 lg:self-start">
          <FilmingGuide />
        </div>
      </form>
    </div>
  );
}
