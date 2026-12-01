# Post-10G fixes deployed (2026-12-01 UTC, 2026-12-02 in Korea)

Source `98b4bed`. Paid operations: one Cloud Build. No analysis, no model call, no rules change,
no stored record written (every production check below was read-only). Times are UTC.

## 1. What is deployed

| | |
|---|---|
| Web | `aquatrack-hnkrjndwj` (before: `aquatrack-1whrbvcxs`), 21:05:54 |
| API | `aquatrack-539u8kjv5` (before: `aquatrack-e71q8e8fq`); the staged `src/` was compared file for file with the repository |
| Cloud Build | `ad87be49-ebe5-4458-a2d2-665b8d2bcc68`, SUCCESS, 21:07:48 to 21:40:47 (32 min 59 s), cache enabled |
| Worker image | `worker:cpu-post10g`, `sha256:c6808985f12878a7d1272f4a4d656a04a6944694dd60c7a0c726a7c2d430c8f1` |
| Job | `aquatrack-worker-cpu` at that digest (settings unchanged; no execution since). Rollback: `cpu-10g` `sha256:008d3ad7cc960308f20f17388798f909605dbf158cc3709ad06c60aac8393cc1` |
| Rules | not touched |

Order: web (it reads `region_only`), API, then the worker (frames 1.7).

## 2. The first cache-enabled build

From the build's own log (Cloud Logging, read in Cloud Shell):

- `docker buildx` with the docker-container driver worked ("building with aqcache instance").
- No cache existed yet, so every step ran. With BuildKit the two stages ran side by side:
  export-stage PyTorch install 134 s, worker-stage `uv sync --no-install-project` 187 s, RTMW-x
  export 93 s, `useradd`/`chown` 98 s, `python -m aquatrack.worker --check` 11.6 s (passed: the
  model files, manifest, ONNX contract and application imports of the built image). The image was
  complete at 21:14:16, 6.5 min after the start.
- Then: `--load` into the local Docker ("exporting to docker image format") 852.8 s, the
  registry cache export 176.6 s (cache manifest written; `worker-cache:cpu` listed in Artifact
  Registry, created 21:31:25), and the push of the image by `images:` 9 min 13 s.
- So the build took longer than before (33 min against 22.5) although the image itself was
  built in 6.5 min: `--load` and the second push of the same layers are the cost. Whether the
  next build reuses the cache is not measured yet.

Proposed (not done in this release): build with `--push` instead of `--load` and drop `images:`,
taking the digest from `docker buildx build --metadata-file` or from Artifact Registry. That
removes the 14-minute load and one of the two uploads.

## 3. Production checks (read-only, QA account)

- Labels on the real 10G result (`XRXNUYlSfLIIdU2RcoGm`), all 18 frames: pose-only frames say
  "Body points from the pose model"; the s2 frame with the coach's outline says "Body points from
  the pose model; the outline from the AI coach" (one outline drawn); the three s3 frames with
  the coach's hand point say "Body points from the pose model and the AI coach" (one
  `gpt_generated` point drawn); the observation's frames keep the tracked note. GPT-only,
  region-only and the fallback outline do not occur in any stored production result: they are
  checked locally (unit tests and the hand-placed fixture), not online.
- The 2026-11-29 result (`QpeSxAhc2BMomF9HDt4u`, earlier advice) reads: four areas.
- Previous / Next across the four findings, View detail (opens and scrolls to the detail),
  markings off and on, Play from (the video plays), Home (no replay on hover), Training,
  History (3 logged swims and the videos), a logged swim's page, Progress: no page error, no
  sideways scroll at 1440 and 390 px.
- Same-day swims: the pace chart reads "Dec 2 #1", "Dec 2 #2", "Dec 2 #3" for the three 50 m
  swims of that day, in the order they were added (two logged, then the video).
- Filmstrip: all six thumbnails eager and loaded, no missing picture.

## 4. Filmstrip timing (same result, 1440 px, two runs each)

| | Links resolved | Six frames of the opened finding | Last Storage download |
|---|---|---|---|
| Before (lazy) | 5.1 s / 4.8 s | 6.6 s / 6.0 s (6th end) | 10.7 s / 10.5 s |
| After (eager, priority) | 4.7 s / 4.6 s | 6.1 s / 5.8 s | 9.6 s / 10.8 s |

The last download, the "about 10.5 s" of the 10G report, is the original video (a 200 MB file
read in range requests by the player), not a frame: a third run that recorded the file names
shows the six frames starting together at 5.4 s and finishing between 6.7 and 7.3 s. The frames
were not the slow part and the change makes no clear difference to them (within the variation of
two runs). What costs time is before the frames: Firestore reads one after another (about 3 s),
the 16 Storage link lookups (about 1.9 s), then full 1280x720 frames for 112 px thumbnails (about
1.5 s each, in parallel) while the video competes for the connection.

## 5. Not verified

Cache reuse on a later build; GPT-only, region-only and fallback labels on a real stored result
(none exists); a job execution on the new image (none was allowed).
