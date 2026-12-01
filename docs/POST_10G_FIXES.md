# After the 10G release: labels, filmstrip, same-day swims, build cache (2026-12-02)

Local only: nothing deployed, built or analysed, no model called, no stored record changed.

## 1. Who placed what is drawn (frames 1.7)

- The page decides the label from what it draws on that frame (`problemFrames.drawnMarks`):
  the pose model's points only, the coaching model's points only, "hybrid" (both models' marks:
  a point or an outline), "region only" (only the coaching model's line or area, no body
  point), the code's fallback outline, or nothing. Stored records are read as they are; their
  stored label is no longer what the page shows.
- The line under the stage is per frame (`marksNote`): "Body points from the pose model", "Body
  points from the pose model; the outline from the AI coach", "Body points from the pose model
  and the AI coach", "The AI coach's outline; no body point could be placed", the fallback
  outline's line.
- The worker stores the same rule (`frame_annotations.drawn_source`): a drawing with only the
  coaching model's line or area is now `region_only` (before: `gpt_generated`). Frames version
  1.7. Provenance stays per point (`FrameJoint.source`), per area (`AnnotationRegion.source`)
  and in the checks. No measurement changed.
- The 10G "mislabel" was a misreading: that frame draws the coaching model's outline with the
  pose model's points (`docs/PHASE_10G_DEPLOYMENT.md`, section 5, corrected).

## 2. The filmstrip

Measured on the deployed result (read only, `e2e/live_frames_timing.spec.ts`): the Firestore
reads run one after another for about 3 s, the 16 Storage link lookups from 3.0 to 4.9 s, and
the 1280x720 pictures then arrive in a slow chain until about 10.5 s. The thumbnails are the
same files as the stage (no separate small file exists), but they were `loading="lazy"` in a
strip that scrolls sideways, so the browser fetched them late, one after another.

Changed: a finding's thumbnails load at once (a finding has at most a handful), the chosen frame
and its neighbours with high priority (the stage then finds its picture cached), the others low;
each thumbnail keeps its size with its time shown until the picture arrives and fades in;
`preconnect` to Firebase Storage. No extra download, same pictures, same quality. The gain online
is not measured until the web app is deployed.

## 3. Same-day swims on the pace chart

Swims of one day read "Dec 2 #1", "Dec 2 #2" under the chart (`swimLog.dayLabels`), each with its
own point, in the order they were added (`performance.build` now orders a day by when each swim
was saved, not by its id).

## 4. Build cache

- Export stage: copies only the two scripts and the four modules they import (manifest, base and
  their packages) instead of all of `src/` and `scripts/`. A code change elsewhere no longer
  redoes the RTMW-x export (`tests/test_worker_dockerfile.py` replays these COPY lines and
  imports both scripts from them).
- Worker stage: `uv sync --locked ... --no-install-project` from `pyproject.toml` and `uv.lock`
  alone, then the CPU/GPU swap, then `COPY src scripts` and `uv pip install --no-deps -e .` (the
  application installed editable from /app/src, as `uv sync` did). A code change no longer
  reinstalls PyTorch and the rest.
- Cloud Build (`worker/cloudbuild.yaml`): with `_CACHE` set, BuildKit (`docker buildx`, docker-
  container driver) reads and writes a registry cache in the image repository with `mode=max`,
  so the export stage's layers are cached too; `--load` keeps `images:` pushing the image and
  recording its digest as before. With `_CACHE` empty the build is the plain `docker build` used
  so far. `worker/release_10g.sh` passes `worker-cache:cpu` by default (`CACHE=` turns it off).
- Expected: the first cached build takes about as long as before plus the cache upload; later
  builds that change only application code skip the export and the dependency install. Model
  versions, locked packages and the image's content are unchanged. **Not verified: no build was
  run** (that `buildx` and the registry cache work in this Cloud Build environment, and the
  time saved).

## 5. Deployed revisions against `32ec66d`

- Web (`ff34c92`): no difference in `frontend/app`, configuration or packages.
- API (`c291036`): no difference in `src/`, `app.py`, `pyproject.toml`, `uv.lock`, `vercel.json`.
- Firestore rules (`ff34c92`): none. Storage rules: unchanged since before 10G.
- Worker (`ff34c92`): `src/aquatrack/performance.py` (the local-day date check). It is used only
  by the API's swim routes, so the worker misses nothing it runs.

## 6. To deploy these fixes (needs approval)

Web (labels, filmstrip, same-day labels) and API (same-day order); a worker build for frames 1.7
(`region_only`) and to try the cache. Order: web first (it reads `region_only`; the deployed web
would not draw an outline stored that way), then the worker.
