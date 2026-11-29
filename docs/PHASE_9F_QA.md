# Phase 9F: QA of the first online deployment (2026-11-30)

Scope: the deployment of `docs/PHASE_9E_DEPLOYMENT.md`, section 7, restricted to two test
accounts. No new analysis was run and no execution was cancelled. Each line below says
what kind of evidence it rests on.

## 1. Coaching that arrives after the result

The worker marks a video ready when the measurements are stored, then writes the
interpretation, the feedback, the advice (one model call; about 90 s in the one real run)
and the frames. What the open result page did with that:

- the advice: followed already, through the video document it listens to
  (`latestAdviceId`). Read from the code; in the real run the page was reloaded before the
  advice landed, so this was not seen there.
- the advice's frames, stored a moment after the advice, and the priority frames, stored
  after the model call: read once and missed until a reload. A defect.
- nothing said that coaching was still coming; the page showed "No clear technique issue"
  in the meantime.

Fixed in the web app only (`frontend/app/lib/coachingArrival.ts`, the result page,
`CoachingPending` in `ResultCoach.tsx`): a short note in the coaching card's place while
the job finished less than 10 minutes ago and no advice is stored; frames read again after
2, 4, 8, 15, 30, 60 and 120 s inside that window and never for older results; advice made
for an earlier analysis is not shown with a re-run. No model is called and the backend is
not asked for anything. The approved card, navigation, player and folded evidence are
unchanged.

Evidence: unit tests with a fake clock and fake loaders (`frontend/tests/coachingArrival.test.ts`);
a browser test on the emulator that takes a stored result's advice and frames away and puts
them back in the worker's order, on the open page, with the six existing stage-review
tests still passing (`frontend/e2e/stage_review.spec.ts`, 7 passed). **Not seen on the real
deployment**: that needs a new analysis. Deployed to `aquatrack-web` on 2026-11-30
(previous production deployment, for a rollback: `aquatrack-glx3vzl1n-1kirl.vercel.app`).

## 2. Advice left behind for a deleted video

If a video is deleted during the model call, the advice document was still written under
the deleted record. `jobs.advise_video` now checks after the save and removes what it
wrote (`tests/test_advice.py`, fake interpreter). **In the code and the API; the deployed
worker image (`sha256:96e86c31...`, commit `8605363`) does not have it until an image is
built again**, which needs the owner's approval. The same window exists, for a second or
two, around the interpretation, feedback and frame writes; not changed.

## 3. Scheduler (real logs, compute project)

`aquatrack-sweep`, every 2 minutes, enabled since 16:21 UTC on 2026-11-29: 27 requests by
17:14 UTC, all answered 200, none at warning level or above, no retries configured. One
worker execution exists in total (`aquatrack-worker-cpu-b4pjk`): idle sweeps started none,
and the three sweeps during that execution started no second one.

## 4. Access and security

On the real services, signed in as test account 2 (no token printed):

- its ID token carries the access claim and the project as audience; `/me`, `/access`,
  `/progress` 200; History shows 0 uploads;
- the first account's video: page "Video not found"; Firestore document, analyses, advice
  and profile 403; Storage listings 403; `interpret`, `compare` and `DELETE` on it 404, and
  the video is still stored afterwards (read with admin access);
- logging out returns to the sign-in page and `/history` then leads there; sign-up is
  closed.

Also read: one ACTIVE web app (`...ac639a8fec6eaa8acfac78`), the one the web app is
configured with; the secret readable by `aquatrack-worker` only, one enabled version;
`/health/ready` 200 through Vercel's token exchange; the web app redirects to Vercel's
sign-in without one. Seen as test account 1 on 2026-11-29 (before this phase's web
deployment): sign-in, the stored result with its suggestion, three frames with joints, the
original video. **Not repeated on the new web deployment as test account 1** (it needs a
sign-in by the owner); the skeleton overlay switch, Previous / Next (the real result has
one suggestion, so no navigation is shown) and deleting one's own video were not exercised
on the real deployment. They are covered by the emulator browser tests.

## 5. The old GPU image was not deleted

`worker:9b` (`sha256:3a52dd0a...`, about 11 GB) is not used by `aquatrack-worker-cpu`
(`sha256:96e86c31...`), but the acceptance job `aquatrack-acceptance-cpu` from Phase 9D
still names it by tag. The condition "no job references it" therefore does not hold and
nothing was deleted. Options for the owner: delete that job too, point it at the CPU
image, or keep the image. `worker/Dockerfile` (`RUNTIME=cuda`), `cloudbuild.yaml` and
`phase9b.sh` rebuild a GPU image at any time.

## 6. Costs

Observed: the billing report of the account both projects are on shows ₩0 for 1 to 29
November 2026 (read 2026-11-30, about 17:15 UTC). Usage is posted with a delay, so the
build, the execution and the image storage of 29 November may not be in it yet. OpenAI's
usage page was not read. Estimates are unchanged (`PHASE_9E_DEPLOYMENT.md`, sections 6 and
7). Idle: the scheduler makes about 21,600 requests a month to the API (one Firestore query
each); two stored images are about 16 GB.

## 7. Not tested

A cancelled or timed-out execution online; a failed advice call online; a video near 180 s
or 5,400 frames; another swimmer; two uploads at once. The queue, lease renewal over a
long job, recovery, the frame limit and the task budget are covered by local tests with
fakes only.
