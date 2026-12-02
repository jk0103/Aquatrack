# Phase 10H: results loading and the worker build (2026-12-02, local, not deployed)

Nothing was deployed, built in the cloud, run online or written to production. No model call.
Coaching, measurements, joint checks, prompts, swim logging, Progress and the approved layout
are unchanged.

## 1. What the results page waited for (measured on the 10G result `XRXNUYlSfLIIdU2RcoGm`)

`e2e/live_results_timing.spec.ts` (read only, QA account, fresh browser context per run) times
the page from its own navigation: result on screen, first annotated frame loaded, every
filmstrip picture loaded, Storage link lookups, frame downloads, and the original video's
requests with the bytes actually received (DevTools protocol; the video's aborted range
requests report no size to Playwright).

The chain on the deployed site (3 runs, medians): the video document arrives at about 1.9 s;
the analysis, interpretation, feedback, advice and feedback-frames documents are then read
together; only when the advice had arrived was its frames document read (one more round trip);
then 15 link lookups (2.4 s on the deployed site's own timings 3.10 to 3.42 s); then six
1280x720 pictures (615 KB) for 112 px filmstrip slots, while the browser was already fetching
the 200 MB video (about 1.5 MB received, from 2.2 s, in up to eight range requests). That
video was started twice before any frame: the in-progress layout (with its player) showed for
the moment between the video document and the analysis, and the stage showed the video until
the frames were known.

## 2. Changes

- Firestore: the advice-frames document is read at the same time as the advice (it is named
  by the advice's id alone). Whether it is shown still depends on the advice. A result opened
  within the arrival window keeps retrying as before; an older result without AI frames costs
  one read of a missing document, in parallel.
- No interim layout: a ready video whose result is still being read shows "Loading your
  results…" instead of the in-progress page and its player.
- Video: the stage shows "Loading the frames…" (not the video) while frames are read; the
  player under the card is `preload="none"` until the stage's first picture has loaded (or
  failed, or there is no frame to show), then `metadata` as before. Play and "Play from" load
  it on demand.
- Filmstrip copies (frames 1.8, problem frames 1.2): the worker stores `{n}.thumb.jpg`
  (256 px wide, quality 80) beside each frame and names it in the frame's `thumb`; the store
  turns it into a Storage path like `image`. The filmstrip shows `thumb` when it has a link,
  else `image`, so every earlier result works as before. The stage always shows `image`.
  With copies, the frames either side of the selected one are fetched ahead once the stage's
  picture is in. Same owner-only Storage rule (`analysis/{uid}/**`), deleted with the video.
- Storage links: Firebase Storage has no batch lookup, and a link cache would only help a
  second visit in the same tab, which this measurement does not show; not done. Lookups stay
  parallel; thumbnails add one lookup per frame for new results only.

## 3. Measurements (read only, same result, same account)

To compare code without deploying, the frontend at `0d4048b` and the new one were each built
with the production web configuration (the public Firebase identifiers) and served locally;
eight alternating rounds (before, after, ...), 1440 px, fresh context each. The final code is
rounds 5 to 8. Times in ms from navigation, medians (range).

| | deployed 0d4048b (3) | local 0d4048b (8) | local new (4) |
|---|---|---|---|
| result on screen | 2401 | 2100 (2073–2315) | 2124 (2087–2241) |
| link lookups start | 3096 | 3093 (3016–3289) | 2492 (2449–2595) |
| link lookups done | 3419 | 3826 (3345–4201) | 2874 (2809–3232) |
| first annotated frame | 4913 | 5310 (4703–5608) | 4392 (3901–4761) |
| filmstrip loaded | 4921 | 5315 (4907–5609) | 4402 (4328–4787) |
| video's first media request | 2216 | 1948 | 4400 (after the frame) |
| frame bytes | 615 KB | 615 KB | 615 KB |

At 390 px (2 runs each): first frame 4957 → 4590, filmstrip 5310 → 4704. An older result
(`QpeSxAhc2BMomF9HDt4u`, 2026-11-29) reads with the new build.

What changed: about 0.6 s less before the link lookups (the frames document no longer waits
for the advice) and the frames no longer share the connection with the video. What did not:
the time to the result itself (auth, the Firestore channel, the video document), and the
pictures' own download (about 1.1 to 1.5 s for the first 116 KB picture from Storage, even
alone). The video still downloads its metadata (about 1.5 MB), after the frame.

Filmstrip copies cannot be measured online until a new analysis is stored. On the real clip's
fifteen frames of this result, made locally with the new code: 1.52 MB as pictures, 91 KB as
copies; the six of the open finding 626 KB against 38 KB. A new result would download one
picture plus six copies (and two neighbours afterwards) instead of six pictures. Its timing is
not verified.

## 4. The worker build

The first cache-enabled build (`docs/POST_10G_RELEASE.md`) took 33 min: about 6.5 min of
building, 14.2 min loading the image into the local Docker daemon (`--load`), 2.9 min
exporting the cache and 9.2 min for `images:` to push the same image again.

- `worker/cloudbuild.yaml`: with `_CACHE` set, `docker buildx build --push --provenance=false
  --sbom=false --metadata-file=…`, keeping `--cache-from/--cache-to` (registry, `mode=max`,
  `image-manifest=true`). No `--load`, no `images:` list. Without `_CACHE`: `docker build`, then
  `docker push` in the same step. Either way the step reads the pushed digest, checks that the
  registry's tag names that same digest (`docker buildx imagetools inspect`), and only then
  writes `digest=sha256:…` to `$BUILDER_OUTPUT/output` (Cloud Build keeps it base64 in
  `results.buildStepOutputs[0]`). Attestations are off so that a single image manifest is
  pushed, as before.
- `worker/Dockerfile`: the worker user is created before the dependencies are installed and
  installs them itself; `COPY --chown=worker` for the project files. The old `chown -R worker
  /app` after `COPY src` rewrote the whole virtualenv (the 98 s step) into a new multi-GB layer
  on every source change, which a cached build would still have exported and pushed. Same
  owner as before (the worker user; the group is now the user's own instead of root), same
  locked dependencies, model export, ONNX file and `worker --check` at the end.
- `worker/release_10g.sh`: `status` prints the digest from the step output (or from
  `results.images` for builds before 10H); `job` refuses unless the build's status is
  `SUCCESS`, the step output has a digest and Artifact Registry has that digest, prints the
  previous image ("rollback") and points the job at `worker@sha256:…`; new `rollback`
  (`ROLLBACK=sha256:…`) does the same for an earlier digest.

Cache behaviour, expected and not yet observed: the first build after this change rebuilds the
worker stage's dependency layer (its instructions changed) and reuses the export stage from
`worker-cache:cpu`; later builds whose `pyproject.toml`, `uv.lock` and export inputs are
unchanged rebuild only the source layers (megabytes), export only those to the cache and push
only those. Whether Artifact Registry lets the push reuse blobs already in the cache image
without copying them is not known until a build shows it.

Checked here without Docker or gcloud (neither is on this Mac): the step script parsed with
the build's substitutions for both paths (`bash -n`, every `$` escaped), the Dockerfile's
order, and the release script against a fake `gcloud` (failed, running, timed-out and
cancelled builds, a missing or malformed digest and a digest missing from the registry all
leave the job unchanged; a pre-10H build still works; rollback). `tests/test_worker_build.py`.

## 5. Checks

- pytest 993 passed, 2 skipped (one needs the dev API's worker stopped), with the emulator
  rules and backend tests; ruff clean. npm test 111, lint, tsc, build.
- Browser, emulator: default suite 9 passed; the 10F result review passed on the earlier seed
  (frames without copies) and on one seeded with this code (with copies);
  `e2e/loading_10h.spec.ts` (both kinds): the video waits for the first picture, nothing is
  put on the stage meanwhile, Play from seeks and plays, Previous / Next, 390 px, at most three
  full pictures with copies, no file fetched twice, and a copy is readable by its owner only
  (another account and no account: 403). The 10E coaching-card spec still expects 10E's
  "Recommendation 1 of 3" and fails on old and new code alike (superseded by 10F's sequence).

## 6. Needs a cloud run to verify

The build's duration and cache reuse, the push and digest output, the job update from the
step output, the first new analysis with filmstrip copies (worker), and the page timings on
the deployed site once the web app is deployed.
