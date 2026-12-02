# Phase 10H release: web app, worker image, production timings (2026-12-02 UTC)

No GPT call, no job execution, no reanalysis, no production data written, rules and API
unchanged (the API only reads frame documents; frames are written by the worker).

## 1. What is deployed

| | |
|---|---|
| Web (`aquatrack-web`) | `aquatrack-2he4zhuzb` (dpl_3p4rUchamioPvZ378Gr7ottcffq4), source `2c663b4`. Earlier the same day `aquatrack-nupp5556n` (`cbf11e7`); before 10H `aquatrack-hnkrjndwj` |
| Worker image | `worker:cpu-10h`, `sha256:d3502e273b7e0521ac35740a6727592cd3ff453793302898b8541dd42124adfc` (frames 1.8: filmstrip copies). Image inputs (src, scripts, lock, Dockerfile) identical to `cbf11e7` |
| Job | `aquatrack-worker-cpu` at that digest, settings unchanged, not executed. Rollback: `sha256:c6808985f12878a7d1272f4a4d656a04a6944694dd60c7a0c726a7c2d430c8f1` (`ROLLBACK=… bash release_10g.sh rollback`) |
| API, Firestore and Storage rules | unchanged (`aquatrack-539u8kjv5`; ruleset `c17667bf…`) |

## 2. The builds

Two Cloud Builds were run; the second was needed because of a defect in the first.

**`20841bb3-506c-44e8-8602-297f8893ba5d`** (source `2c663b4`): FAILURE, 05:17:35 to 05:30:22
(12 min 47 s). The image was built, checked and pushed once (`worker:cpu-10h@sha256:17e3e02b…4220`);
the step then failed on its own registry check: `docker buildx imagetools inspect --format
'{{.Manifest.Digest}}'` printed the whole listing (Name / MediaType / Digest) for a single image
manifest instead of the digest, so the comparison failed. No digest was reported and the job was
not changed, as designed. Timings from its log:

- registry cache imported (`worker-cache:cpu`, 1.2 s); export stage steps 2 to 9 `CACHED`
- ONNX export (export 10/10): ran, 98.9 s (not taken from the cache; why is not known)
- worker stage: apt 18.2 s, user 3.9 s, `uv sync` 216.0 s (rebuilt once: its instructions
  changed in 10H), models 5.1 s, source 0.1 s, `uv pip install -e .` 1.5 s, `worker --check`
  10.8 s (passed); no `chown -R` step any more (98 s and a multi-GB layer in the previous build)
- export to the registry 476.8 s in all: compressing layers 423.3 s, pushing layers 53.1 s;
  cache export 45.7 s; no `--load`, no second push

Fix (`506bef8`): the step reads the first `Digest:` line of the plain listing; a new test runs
the step script against a fake `docker` that prints exactly what this build's printed (it fails
on the old line, passes on the new one).

**`aa5ef6db-4864-4bd7-bce6-c3b7a7b017e9`** (source `506bef8`): SUCCESS, 05:35:01 to 05:35:20
(19 s). Cache imported (1.2 s) and every step `CACHED`, the export and `worker --check`
included; image pushed, registry digest equal to the build's, step output
`digest=sha256:d3502e27…adfc`; `release_10g.sh job` (SUCCESS, digest reported, digest in Artifact
Registry) moved the job. Its manifest differs from the failed build's image only in the config
digest (the image's creation record); all 15 layers (4.44 GB compressed) are the same bytes, so
the `worker --check` that ran in the first build ran on these layers.

Against the previous cached build (32 min 59 s): 12 min 47 s for a build that rebuilt the
dependency layer, 19 s for a build where nothing changed. A source-only change has not been
built yet: it would rebuild the last few small layers; the remaining large cost when the
dependencies change is compressing the 4.4 GB image (about 7 minutes).

## 3. Results page on production (read only, `XRXNUYlSfLIIdU2RcoGm`, QA account)

`e2e/live_results_timing.spec.ts`, fresh browser context per run, 1440 px, three production
deployments alternated six times (old 10G web, first 10H web, 10H with the priority fix).
Medians in ms from navigation (range):

| | before 10H | 10H (`nupp5556n`) | 10H + priority (`2he4zhuzb`) |
|---|---|---|---|
| result on screen | 2380 (1263–2695) | 2445 (1610–3205) | 2514 (1295–2797) |
| first annotated frame | 4976 (4115–5306) | 4624 (3707–6113) | 4606 (3827–5363) |
| frame after the result is on screen | 2676 (2411–2900) | 2178 (2033–2908) | 2278 (1464–2950) |
| filmstrip complete | 5133 (4128–5802) | 4643 (3728–6143) | 5262 (4245–6079) |
| link lookups start, after the result | 669 | 256 | 310 |
| video's first media request | 2164 (before the frame) | 4632 (8 ms after the frame) | 4606 (0 ms after the frame) |
| stage picture's own download | 833–1547 | 994–1620 | 823–1567 (5 of 6 under 1010) |

The time to the result itself varies by more than a second between runs (auth, the Firestore
channel, the video document) and was not changed. The first frame arrives about 0.35 s sooner
on the median, within that variation; measured from the result appearing, 0.4 to 0.5 s sooner.
The video no longer starts before the frames (it still reads about 1.5 MB of metadata, after the
first frame). Frame bytes are unchanged for this result (615 KB: it has no filmstrip copies).

The priority fix: measured online, the stage picture was requested at the browser's Low
priority in every run before it (an SVG image cannot carry a fetch priority, and the filmstrip's
high-priority picture of the same file reused that request). It is now fetched as a
high-priority image first (High in 6 of 6 runs); the filmstrip completes later in exchange,
since its other pictures now wait behind the stage picture. No picture was downloaded twice
online (0 duplicates in 18 runs).

At 390 px (first 10H web, 3 runs): first frame 4580 to 5719, filmstrip 5181 to 5728. The
2026-11-29 result (`QpeSxAhc2BMomF9HDt4u`) reads on the new web app (first frame 3889 ms).

## 4. Filmstrip copies (frames 1.8)

Deployed in the worker (image inputs as `cbf11e7`: `problem_frames.write_thumb`, `thumb` in the
contract, Storage paths in the store); the web app uses `thumb` when present and the stored
picture otherwise. Checked on emulator data with the real 9Z result seeded with this code (256 px
copies, the stage keeps the full picture, at most three full pictures, owner-only access: other
account and no account 403) and on the earlier seed without copies (unchanged). No production
analysis has stored copies yet: production generation and its effect on loading are unverified
until the next analysis.

## 5. Regression checks

- pytest 993 passed, 2 skipped; ruff; npm test 111, lint, tsc, build (on `cbf11e7`; the later
  commits change one component and tests, rechecked: lint, tsc, npm test 111, build-step tests).
- Production, read only: the 10G result clicked through (four findings, Previous / Next, marks
  and callouts, View detail, markings, original video), History (3 logged swims, 5 cards), a
  logged swim's page, Progress, Home, Training at 1440 and 390 px, no page errors.
- Emulator: default browser suite 9 passed; 10F result review on both seeds; swim logging
  (`swims_10g`) passed; `loading_10h` on a production build against the emulator 5 of 6 runs (the
  sixth counted a picture downloaded again: the emulator sends no cache headers; not seen online).
  The 10E coaching-card spec still expects 10E's navigator text (superseded by 10F).
