"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { AdviceEvidence, hasAdviceEvidence } from "@/app/components/AdvicePanel";
import { AnalysisPanel } from "@/app/components/AnalysisPanel";
import { SavedPoseNotice } from "@/app/components/DemoNotice";
import { DomainBreakdown } from "@/app/components/result/DomainBreakdown";
import { ResultOverview } from "@/app/components/result/ResultOverview";
import { FeedbackPanel } from "@/app/components/FeedbackPanel";
import { InterpretationPanel } from "@/app/components/InterpretationPanel";
import {
  ProblemFrameStage,
  ResultPills,
} from "@/app/components/ProblemFrameStage";
import {
  CoachCard,
  CoachingPending,
  FindingNavigator,
  ResultHeader,
  VideoCard,
} from "@/app/components/ResultCoach";
import { NextVideoList, SuggestedPlanCard } from "@/app/components/ResultLower";
import { useUser } from "@/app/components/AppShell";
import { ChevronIcon } from "@/app/components/icons";
import { Badge, ButtonLink, Card, LoadingState } from "@/app/components/ui";
import { VideoPlayer } from "@/app/components/VideoPlayer";
import { loadAnalysis } from "@/app/lib/analysisLoad";
import type { AnalysisV1 } from "@/app/lib/analysisV1";
import { emptyEvidence, emptyHeadline, type Advice } from "@/app/lib/advice";
import { loadAdvice } from "@/app/lib/adviceLoad";
import {
  arrivalDeadline,
  coachingPending,
  currentAdviceId,
  loadWhenStored,
} from "@/app/lib/coachingArrival";
import {
  buildTopics,
  currentTopic,
  hasRecommendation,
  looksForDifferences,
} from "@/app/lib/stageTopics";
import { detailAnchor, startFrame } from "@/app/lib/coachCard";
import type { Feedback } from "@/app/lib/feedback";
import { loadFeedback } from "@/app/lib/feedbackLoad";
import type { Interpretation } from "@/app/lib/interpretation";
import { loadInterpretation } from "@/app/lib/interpretationLoad";
import { describeFirebaseError } from "@/app/lib/firebase";
import { deleteVideo } from "@/app/lib/historyApi";
import { formatSwimTime } from "@/app/lib/profile";
import { formatDistance, formatPace, formatTime, pacePer100 } from "@/app/lib/swimLog";
import {
  loadAdviceFrames,
  loadProblemFrames,
  type LoadedAdviceFrames,
  type LoadedFrames,
} from "@/app/lib/problemFramesLoad";
import {
  formatBytes,
  formatDuration,
  getVideoUrl,
  statusLabel,
  statusTone,
  videoDate,
  watchVideo,
  type VideoRecord,
} from "@/app/lib/videos";

// One of the swimmer's own uploads: the real video from Storage, what they told us about the
// swim, where analysis stands, and its real results. The record is watched live, so status
// changes made by the backend appear without a reload. Example feedback lives at
// /feedback/[id] instead.
export default function UploadPage() {
  const { id } = useParams<{ id: string }>();
  const user = useUser();
  // undefined while loading, null when there's no such video.
  const [video, setVideo] = useState<VideoRecord | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  // The loaded result, tagged with the run it belongs to so a re-run never shows old numbers.
  const [loaded, setLoaded] = useState<{
    analysisId: string;
    result: AnalysisV1 | null;
    error: string | null;
  } | null>(null);

  const uid = user?.uid;
  useEffect(() => {
    if (!uid || !id) return;
    return watchVideo(id, setVideo, (err) => {
      const code = (err as { code?: string })?.code;
      // Someone else's video reads as permission-denied; treat it like a missing one.
      if (code === "permission-denied") setVideo(null);
      else setLoadError(describeFirebaseError(err));
    });
  }, [uid, id]);

  const storagePath = video?.storagePath;
  useEffect(() => {
    if (!video || !storagePath) return;
    let live = true;
    getVideoUrl(video)
      .then((link) => live && setUrl(link))
      .catch((err) => {
        const code = (err as { code?: string })?.code;
        if (live)
          setUrlError(
            code === "storage/object-not-found"
              ? "The video file is missing from storage."
              : describeFirebaseError(err),
          );
      });
    return () => {
      live = false;
    };
    // The link only depends on where the file is, not on the rest of the record.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storagePath]);

  const analysisId = video?.status === "ready" ? video.latestAnalysisId : null;
  useEffect(() => {
    if (!id || !analysisId) return;
    let live = true;
    loadAnalysis(id, analysisId)
      .then((result) => live && setLoaded({ analysisId, result, error: null }))
      .catch(
        (err) =>
          live &&
          setLoaded({
            analysisId,
            result: null,
            error: describeFirebaseError(err),
          }),
      );
    return () => {
      live = false;
    };
  }, [id, analysisId]);
  const current = loaded && loaded.analysisId === analysisId ? loaded : null;
  // undefined while loading; null when the stored result can't be read.
  const analysis = current ? current.result : undefined;
  const analysisError = current?.error ?? null;

  // The interpretation is a separate document. If it is missing or unreadable the
  // measurements below still show; findings are simply not shown.
  const interpretationId =
    video?.status === "ready" ? video.latestInterpretationId : null;
  const [found, setFound] = useState<{
    id: string;
    value: Interpretation | null;
  } | null>(null);
  useEffect(() => {
    if (!id || !interpretationId) return;
    let live = true;
    loadInterpretation(id, interpretationId)
      .then((value) => live && setFound({ id: interpretationId, value }))
      .catch(() => live && setFound({ id: interpretationId, value: null }));
    return () => {
      live = false;
    };
  }, [id, interpretationId]);
  const interpretation =
    found && found.id === interpretationId ? found.value : null;

  // Feedback (Phase 4) is built from the interpretation and stored as its own document.
  // Videos analysed before it existed have none and show the interpretation instead.
  const feedbackId = video?.status === "ready" ? video.latestFeedbackId : null;
  const [fb, setFb] = useState<{ id: string; value: Feedback | null } | null>(
    null,
  );
  useEffect(() => {
    if (!id || !feedbackId) return;
    let live = true;
    loadFeedback(id, feedbackId)
      .then((value) => live && setFb({ id: feedbackId, value }))
      .catch(() => live && setFb({ id: feedbackId, value: null }));
    return () => {
      live = false;
    };
  }, [id, feedbackId]);
  const feedback = fb && fb.id === feedbackId ? fb.value : null;

  // Advice (coaching suggestions, general practice) was stored when the video was analysed.
  // Reading it here never calls a model. Videos analysed before it existed have none.
  // It is stored a minute or more after the result is ready; the video document this page
  // listens to then names it, and it is read here, without a reload.
  const adviceId = video ? currentAdviceId(video) : null;
  // While the job has only just finished, more may still be on its way; the clock is read
  // again when that stops being true.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const arrivingUntil = video ? arrivalDeadline(video) : null;
  useEffect(() => {
    if (arrivingUntil === null) return;
    const wait = arrivingUntil - Date.now();
    if (wait <= 0) return;
    const t = setTimeout(() => setNowMs(Date.now()), wait + 250);
    return () => clearTimeout(t);
  }, [arrivingUntil]);
  const coachingExpected = !!video && coachingPending(video, nowMs);
  const [adv, setAdv] = useState<{ id: string; value: Advice | null } | null>(null);
  useEffect(() => {
    if (!id || !adviceId) return;
    let live = true;
    loadAdvice(id, adviceId)
      .then((value) => live && setAdv({ id: adviceId, value }))
      .catch(() => live && setAdv({ id: adviceId, value: null }));
    return () => {
      live = false;
    };
  }, [id, adviceId]);
  const advice = adv && adv.id === adviceId ? adv.value : null;
  // Named on the video document but not read yet: for that moment nothing is said about
  // the coaching either way ("no clear issue" would be taken back a blink later).
  const adviceLoading = !!adviceId && adv?.id !== adviceId;
  // The note stays up through that moment when the advice has only just landed.
  const pendingCoaching =
    coachingExpected ||
    (adviceLoading && arrivingUntil !== null && nowMs < arrivingUntil);

  // Frames from the video that show the feedback's priorities, stored per feedback document.
  const [fr, setFr] = useState<{
    id: string;
    value: LoadedFrames | null;
  } | null>(null);
  useEffect(() => {
    if (!id || !feedbackId) return;
    // Stored a while after the feedback that names them: read again while that can be.
    return loadWhenStored(
      () => loadProblemFrames(id, feedbackId),
      (value) => setFr({ id: feedbackId, value }),
      { retryUntilMs: arrivingUntil },
    );
  }, [id, feedbackId, arrivingUntil]);
  // undefined while loading
  const loadedFrames = !feedbackId
    ? null
    : fr && fr.id === feedbackId
      ? fr.value
      : undefined;
  const priorities = (feedback?.items ?? [])
    .filter((i) => i.category === "priority")
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));

  // Frames for the advice's AI suggestions, stored once when the video was analysed. The
  // moments were chosen by code from what each suggestion cites; nothing is generated here.
  const [afr, setAfr] = useState<{
    id: string;
    value: LoadedAdviceFrames | null;
  } | null>(null);
  // Frames belong to what is shown: an AI suggestion, or a measured difference noted
  // without one (which needs no model).
  const adviceFramesWanted =
    !!advice &&
    ((advice.source === "ai" && advice.suggestions.length > 0) || advice.noted.length > 0);
  // Read at the same time as the advice, not after it (Phase 10H): the frames document is
  // named by the advice's id alone, and waiting for the advice first put one more round trip
  // in front of the first picture. Whether it is shown still depends on the advice.
  useEffect(() => {
    if (!id || !adviceId) return;
    // Stored a moment after the advice itself: read again while that can be.
    return loadWhenStored(
      () => loadAdviceFrames(id, adviceId),
      (value) => setAfr({ id: adviceId, value }),
      { retryUntilMs: arrivingUntil },
    );
  }, [id, adviceId, arrivingUntil]);
  const loadedAdviceFrames = !adviceId || !adviceFramesWanted
    ? null
    : afr && afr.id === adviceId
      ? afr.value
      : undefined;

  // What the stage can show: one topic per measured priority and per AI suggestion. The
  // chosen topic is shared by the header, the stage and the coaching card (where the
  // swimmer moves between topics), so the frames and the words always belong together.
  const topics = buildTopics(priorities, loadedFrames, advice, loadedAdviceFrames);
  const [chosenTopic, setChosenTopic] = useState<string | null>(null);
  const topic = currentTopic(topics, chosenTopic);
  // The frame chosen within a topic. Choosing another topic (Previous / Next, a chip, a
  // technique area, a note) starts at that topic's first frame with something drawn on it;
  // the filmstrip moves within the topic and never changes it.
  const [pick, setPick] = useState<{ topic: string; i: number }>({ topic: "", i: 0 });
  const frameIndex =
    topic && pick.topic === topic.id
      ? Math.min(pick.i, Math.max(topic.frames.length - 1, 0))
      : startFrame(topic);
  const frameUrls = { ...(loadedFrames?.urls ?? {}), ...(loadedAdviceFrames?.urls ?? {}) };
  const framesLoading =
    loadedFrames === undefined ||
    loadedAdviceFrames === undefined ||
    (!!adviceId && adv?.id !== adviceId);
  // The original video (about 200 MB) is not fetched until the first frame is on the stage
  // (Phase 10H): before, the browser's look at the file took a megabyte or more from the
  // frames' downloads. Play and "Play from" work either way: pressing play loads it.
  const [pictureFor, setPictureFor] = useState<string | null>(null);
  const pictureShown = pictureFor === id;
  const stageHasFrames = topics.some((t) => t.frames.length > 0);
  const videoPreload: "none" | "metadata" =
    pictureShown || (!framesLoading && !stageHasFrames) ? "metadata" : "none";

  // The original video sits right under the coaching, with its "Play from" button on top
  // of it, so going to a moment is a short move or none. (With no frames to show, the
  // stage itself is the video.) The page moves only when the player is not already in view.
  function seek(seconds: number) {
    const player = document.querySelector<HTMLVideoElement>("main video");
    if (!player) return;
    player.currentTime = seconds;
    const box = (player.closest("[data-original-video]") ?? player).getBoundingClientRect();
    if (box.top < 72 || box.bottom > window.innerHeight - 72)
      player.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // A finding chosen from elsewhere on the page (a measurement, a technique area): it
  // becomes the open card and the stage's topic, and the card is brought into view.
  function showFinding(topicId: string) {
    setChosenTopic(topicId);
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-topic="${CSS.escape(topicId)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
  }

  // "View detail" (Phase 10F): the finding's own detail in "What was measured", opened,
  // brought into view and briefly highlighted. The card and the stage keep the finding.
  function showDetail(topicId: string) {
    const el = document.getElementById(detailAnchor(topicId));
    if (!el) return;
    if (el instanceof HTMLDetailsElement) el.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.remove("aq-flash");
    void el.offsetWidth; // restart the highlight when the same detail is asked for again
    el.classList.add("aq-flash");
    el.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
  }

  function showStage() {
    document
      .querySelector("[data-stage]")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function playFrom(seconds: number) {
    seek(seconds);
    // A play() cut short by a pause or another seek rejects; that is not an error here.
    document
      .querySelector<HTMLVideoElement>("main video")
      ?.play()
      .catch(() => {});
  }

  const back = (
    <nav className="mb-4 text-sm">
      <Link href="/history" className="text-sky-700 hover:text-sky-900">
        History
      </Link>
      {video && (
        <>
          <span className="mx-2 text-slate-500">/</span>
          <span className="text-slate-500">{video.fileName}</span>
        </>
      )}
    </nav>
  );

  if (loadError) {
    return (
      <>
        {back}
        <p
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700"
        >
          Couldn&apos;t load this video. {loadError}
        </p>
      </>
    );
  }
  // A finished analysis whose result is still being read: a loading state, not the
  // in-progress layout for a moment (which also started fetching the video, then dropped it).
  const readingResult =
    !!video && video.status === "ready" && !!analysisId && current === null;
  if (video === undefined || readingResult) {
    return (
      <>
        {back}
        <LoadingState label={video ? "Loading your results…" : "Loading your video…"} />
      </>
    );
  }
  if (video === null) {
    return (
      <div className="mx-auto max-w-lg py-10 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Video not found
        </h1>
        <p className="mt-2 text-slate-600">
          It may have been removed, or it belongs to another account.
        </p>
        <div className="mt-6 flex justify-center">
          <ButtonLink href="/history">Back to history</ButtonLink>
        </div>
      </div>
    );
  }

  const date = videoDate(video);
  const player = urlError ? (
    <p
      role="alert"
      className="flex aspect-video items-center justify-center rounded-3xl bg-slate-100 px-6 text-center text-sm text-slate-600"
    >
      Couldn&apos;t open the video. {urlError}
    </p>
  ) : url ? (
    <VideoPlayer
      src={url}
      label={`${video.distance} ${video.stroke} video`}
      durationHint={video.durationSeconds}
      preload={video.status === "ready" ? videoPreload : "metadata"}
    />
  ) : (
    <div className="flex aspect-video items-center justify-center rounded-3xl bg-slate-100">
      <LoadingState label="Getting the video…" />
    </div>
  );

  // A finished analysis: which swim it is (header), where the coaching shows in the video
  // (stage), what to work on and what to do (coaching card, beside the original video),
  // and everything else folded away.
  if (video.status === "ready" && analysis) {
    const dateText = date
      ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
      : "";
    // The heading names the swim, from what was stored with the upload; it does not
    // change with the coaching topic. Nothing is filled in for a missing value.
    const heading = [video.stroke, video.distance].filter(Boolean).join(" · ") || video.fileName;
    const meta = [dateText, video.camera].filter(Boolean).join(" · ");
    const hasFrames = !!topic && topic.frames.length > 0;
    const onSeek = url ? seek : undefined;
    return (
      <>
        {back}
        <ResultHeader
          title={heading}
          meta={meta}
          onEvidence={
            !hasRecommendation(topics) &&
            !pendingCoaching &&
            !adviceLoading &&
            advice &&
            hasAdviceEvidence(advice)
              ? () => {
                  for (const id of ["evidence", "coaching-evidence"]) {
                    const el = document.getElementById(id);
                    if (el instanceof HTMLDetailsElement) el.open = true;
                  }
                  document
                    .getElementById("coaching-evidence")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }
              : undefined
          }
          empty={
            // With nothing to work on the header gives the conclusion, also when a measured
            // difference is shown below as an observation.
            hasRecommendation(topics) || pendingCoaching || adviceLoading
              ? null
              : emptyHeadline(
                  advice,
                  analysis.stroke.measurable,
                  feedback?.recordingTips[0] ?? "",
                  analysis.coverage
                    ? emptyEvidence(
                        analysis.coverage.trackingGrade,
                        analysis.coverage.cycles.reliable,
                      )
                    : "clear",
                )
          }
        />
        <ResultOverview
          analysis={analysis}
          advice={advice}
          topics={topics}
          pendingCoaching={pendingCoaching || adviceLoading}
        />
        <ProblemFrameStage
          video={video}
          analysis={analysis}
          topics={topics}
          topicId={topic?.id ?? null}
          frame={frameIndex}
          onFrame={(i) => topic && setPick({ topic: topic.id, i })}
          urls={frameUrls}
          loading={framesLoading}
          videoUrl={url}
          onPlayFrom={playFrom}
          looked={looksForDifferences(advice)}
          onPicture={() => setPictureFor(id)}
        />
        {pendingCoaching && (
          <div className="mt-4">
            <CoachingPending />
          </div>
        )}
        {/* The chosen finding (Phase 10F): the technique area and Previous / Next across the
            top, then the card and the original video side by side, top edges aligned. The
            stage shows the video itself when there are no frames. */}
        {topic && (
          <div className="mt-6">
            <FindingNavigator topics={topics} selectedId={topic.id} onSelect={setChosenTopic} />
            <div className="grid items-stretch gap-4 lg:grid-cols-5">
              <div className={`min-w-0 ${hasFrames ? "lg:col-span-2" : "lg:col-span-5"}`}>
                <CoachCard
                  key={topic.id}
                  topic={topic}
                  framesLoading={framesLoading}
                  frame={frameIndex}
                  onShowFrames={showStage}
                  onDetail={() => showDetail(topic.id)}
                />
              </div>
              {hasFrames && (
                <div data-original-video className="min-w-0 lg:col-span-3">
                  <VideoCard
                    frame={url ? (topic.frames[frameIndex] ?? null) : null}
                    index={frameIndex}
                    count={topic.frames.length}
                    onPlay={playFrom}
                  >
                    {player}
                  </VideoCard>
                </div>
              )}
            </div>
          </div>
        )}
        {/* Saved pose data is not a model run on this upload: said on the page itself, not
            only inside the folded details. */}
        {analysis.poseSource === "precomputed" && (
          <div className="mt-4">
            <SavedPoseNotice />
          </div>
        )}
        {/* What to practise next, before the detailed measurements (Phase 10F). */}
        <div className="mt-8">
          <SuggestedPlanCard videoId={video.id} />
        </div>
        <DomainBreakdown
          analysis={analysis}
          topics={topics}
          onFinding={showFinding}
          review={advice?.areaReview ?? []}
          framesShown={advice?.framesShown ?? 0}
          selectedId={topic?.id ?? null}
          frame={frameIndex}
          onFrame={(topicId: string, i: number) => {
            setChosenTopic(topicId);
            setPick({ topic: topicId, i });
            showStage();
          }}
        />
        <details id="evidence" className="group mt-4 rounded-2xl glass p-5 sm:p-6">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">
            Measurements &amp; evidence
            <span className="ml-2 font-normal text-slate-500">
              the numbers behind this result
            </span>
          </summary>
          <div className="evidence-flat mt-4">
            {advice && hasAdviceEvidence(advice) && (
              <Fold title="What the coaching is based on" id="coaching-evidence">
                <AdviceEvidence advice={advice} onSeek={onSeek} />
              </Fold>
            )}
            <Fold title="Measurements">
              <div className="space-y-6">
                <ResultPills analysis={analysis} />
                {feedback ? (
                  <FeedbackPanel feedback={feedback} onSeek={onSeek} evidence />
                ) : (
                  interpretation && (
                    <InterpretationPanel interpretation={interpretation} onSeek={onSeek} />
                  )
                )}
              </div>
            </Fold>
            <Fold title="Stroke data and tracking quality">
              <AnalysisPanel
                video={video}
                analysis={analysis}
                analysisError={analysisError}
                onSeek={onSeek}
              />
            </Fold>
            {feedback && (feedback.checkpoints.length > 0 || feedback.recordingTips.length > 0) && (
              <Fold title="For your next video">
                <NextVideoList feedback={feedback} />
              </Fold>
            )}
            <Fold title="Session details">
              <SessionCard video={video} />
            </Fold>
          </div>
        </details>
        <DeleteVideo id={video.id} stuck={false} />
      </>
    );
  }

  return (
    <>
      {back}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge tone="indigo">Your upload</Badge>
            <Badge tone={statusTone[video.status]}>
              {statusLabel[video.status]}
            </Badge>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            {[video.distance, video.stroke].filter(Boolean).join(" ")}
          </h1>
          <p className="mt-1.5 text-slate-600">
            {date
              ? date.toLocaleDateString("en-US", {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })
              : "Date not recorded"}{" "}
            · {video.camera}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {player}
          {feedback ? (
            <FeedbackPanel
              feedback={feedback}
              onSeek={url ? seek : undefined}
            />
          ) : (
            interpretation && (
              <InterpretationPanel
                interpretation={interpretation}
                onSeek={url ? seek : undefined}
              />
            )
          )}
          <AnalysisPanel
            video={video}
            analysis={analysis}
            analysisError={analysisError}
            onSeek={url ? seek : undefined}
          />
        </div>
        <div className="lg:col-span-2">
          <SessionCard video={video} />
          <DeleteVideo id={video.id} stuck={video.status === "deleting"} />
        </div>
      </div>
    </>
  );
}

// Deleting is permanent, so it takes two deliberate steps and says exactly what goes.
function DeleteVideo({ id, stuck }: { id: string; stuck: boolean }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await deleteVideo(id);
    if (res.ok) router.replace("/history");
    else {
      setError(res.error);
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 rounded-2xl border border-slate-200 p-4">
      <p className="text-sm font-medium text-slate-900">Delete this video</p>
      {stuck ? (
        <p className="mt-1 text-sm text-slate-600">
          Deleting this video was started but did not finish. Nothing new is
          being added to it.
        </p>
      ) : (
        <p className="mt-1 text-sm text-slate-600">
          Removes the video file, its analysis and pose data, and the feedback
          made from it. This can&apos;t be undone.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {confirming || stuck ? (
        <div
          className="mt-3 flex flex-wrap gap-2"
          role="group"
          aria-label="Confirm deletion"
        >
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800 focus-visible:ring-4 focus-visible:ring-red-600/30 focus-visible:outline-none disabled:opacity-60"
          >
            {busy
              ? "Deleting…"
              : stuck
                ? "Finish deleting"
                : "Yes, delete it permanently"}
          </button>
          {!stuck && (
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="rounded-lg px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
            >
              Keep it
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="mt-3 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Delete video…
        </button>
      )}
    </div>
  );
}

// One line of the folded details: closed until asked for.
function Fold({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <details id={id} className="scroll-mt-24 border-t border-slate-200/70 py-3 first:border-t-0">
      <summary className="cursor-pointer text-sm font-medium text-slate-800 hover:text-sky-800">
        {title}
      </summary>
      <div className="mt-4 pb-2">{children}</div>
    </details>
  );
}

function SessionCard({ video }: { video: VideoRecord }) {
  const swim =
    video.swimDistanceM && video.swimTimeS
      ? {
          distance: formatDistance(video.swimDistanceM),
          time: formatTime(video.swimTimeS),
          pace: `${formatPace(pacePer100(video.swimDistanceM, video.swimTimeS))} / 100m`,
        }
      : null;
  const rows: [string, string | undefined][] = [
    // The completed swim as entered with the video (Phase 10G), apart from the clip itself.
    ...(swim
      ? ([
          ["Swim distance", swim.distance],
          ["Swim time", swim.time],
          ["Pace", swim.pace],
          ["Strokes", video.strokeCount ? String(video.strokeCount) : undefined],
        ] as [string, string | undefined][])
      : []),
    ["Stroke", video.stroke],
    ["Filming angle", video.camera],
    ["Distance in the clip", video.distance || undefined],
    ["Pool length", video.poolLength],
    [
      "Time",
      video.timeSeconds !== undefined
        ? formatSwimTime(video.timeSeconds)
        : undefined,
    ],
    [
      "Swim date",
      video.sessionDate
        ? new Date(`${video.sessionDate}T00:00:00`).toLocaleDateString(
            "en-US",
            {
              month: "short",
              day: "numeric",
              year: "numeric",
            },
          )
        : undefined,
    ],
    [
      "Uploaded",
      video.createdAt?.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
    ],
    [
      "File",
      `${formatBytes(video.sizeBytes)}${video.durationSeconds ? ` · ${formatDuration(video.durationSeconds)}` : ""}`,
    ],
  ];
  const asked = [
    video.wantFeedback && "Technique feedback",
    video.wantPlan && "Training plan suggestion",
  ].filter(Boolean);
  return (
    <Card title="Session details">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {rows.filter(([label]) => !(swim && label === "Time")).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd
              className={`mt-0.5 text-sm ${value ? "font-medium text-slate-900" : "text-slate-500"}`}
            >
              {value ?? "Not given"}
            </dd>
          </div>
        ))}
      </dl>
      {asked.length > 0 && (
        <p className="mt-4 text-sm text-slate-600">
          <span className="font-medium text-slate-700">You asked for: </span>
          {asked.join(" and ")}
        </p>
      )}
      {video.comments && (
        <blockquote className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
          <p className="mb-1 text-xs font-medium tracking-wide text-slate-500 uppercase">
            Session notes
          </p>
          “{video.comments}”
        </blockquote>
      )}
      <div className="mt-5">
        <Link
          href="/history"
          className="inline-flex items-center gap-1 text-sm font-semibold text-sky-700 hover:text-sky-900"
        >
          <ChevronIcon className="h-4 w-4 rotate-180" /> Back to history
        </Link>
      </div>
    </Card>
  );
}
