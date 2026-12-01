# Phase 10G: deployment and end-to-end check (2026-12-01 UTC, 2026-12-02 in Korea)

Paid operations: one Cloud Build, one Cloud Run execution, one model call. Times are UTC.

## 1. What is deployed

| | |
|---|---|
| API (`aquatrack-api`) | `aquatrack-e71q8e8fq` at https://aquatrack-api.vercel.app, source `c291036` (before: `aquatrack-dei7t2hhv`) |
| Web (`aquatrack-web`) | `aquatrack-1whrbvcxs` at https://aquatrack-web-beta.vercel.app, source `ff34c92` (before: `aquatrack-1kq690n1d`) |
| Firestore rules (`aquaproject-ac6ab`) | ruleset `c17667bf-37dc-4960-a128-0cdeaf294e6e`, released 19:3x, identical to `firebase/firestore.rules` at `ff34c92`. Before: `2c213af7-7323-454c-94bf-b376c0320c3e`, which was identical to the repository's rules at `e988f31` (checked first); its text is kept in Cloud Shell `~/rules_before_10g.txt`. Storage rules unchanged. |
| Cloud Build | `2ba6f1e5-b367-4402-afae-a099e66cb6ed`, SUCCESS, 19:33:13 to 19:55:40 (22 min 27 s), source `ff34c92` (cloned in Cloud Shell from the public branch) |
| Worker image | `worker:cpu-10g`, `sha256:008d3ad7cc960308f20f17388798f909605dbf158cc3709ad06c60aac8393cc1` |
| Job | `aquatrack-worker-cpu` at that digest (settings unchanged). Rollback: `cpu-10b` `sha256:3cf75ba1517271095296849b74a5f6fb5e81e0ed9f82dc82804da4627270a9f1` |

The worker's analysis code is the same in `ff34c92` and `c291036` (the later commits change the
API's swim-log routes and tests only). Steps are in `worker/release_10g.sh` (run in Cloud
Shell; the Mac has no gcloud).

Order, so that no two live versions conflict: API (adds routes only) → web (sends the new upload
fields, which the old rules allowed) → rules (now require them) → worker image. History reads
logged swims through `GET /swims`, so it never depended on the rules' order. A tab still open
on the previous web app cannot upload after the rules change (it doesn't send the swim fields);
a reload fixes it.

## 2. Build cache (inspected, not changed)

Each Cloud Build starts on a fresh machine without `--cache-from`, so nothing is reused; and the
Dockerfile copies `src/` before both heavy steps (the RTMW-x ONNX export in stage 1, `uv sync`
with PyTorch in stage 2), so any code change reruns them. Follow-up, not done here to avoid
delaying the release: install dependencies before copying `src/` (`uv sync --no-install-project`,
then the project), make the export stage depend only on its script, and build with BuildKit and a
registry cache (`--cache-from` / `--cache-to` on the image repository). A code-only build should
then take minutes instead of about 20.

## 3. Pre-deployment checks

pytest 974 passed / 1 skipped (the running local API's embedded worker took that job) plus the
rules tests (20, after one test-isolation fix), ruff clean, npm test 108, lint, tsc, build, the
default browser suite (9 passed), the 10F result review and the 10G local flow. Earlier records
stay readable (no migration; earlier uploads have no swim entry and are not in pace). The new
rules only add a condition to `create` of a video and a read-only `swim_logs` match.

A production bug found and fixed during the check: the API compared a logged swim's date with
the server's UTC day, so a swim logged in Korea after midnight was refused as "in the future".
The API now accepts the swimmer's local day up to one day ahead of UTC (`c291036`, tested).

## 4. Manual logging on the deployed site (`e2e/live_10g.spec.ts`)

QA account; every record has "QA 10G test record" in its notes.

- Add a swim: both tabs; empty Save refused ("Enter both the distance and the time."); the API
  refuses 50 m in 5.00 s (422) even without the form.
- 50 m in 48.20 s saved; shows "Pace 1:36.4 / 100m"; in History as "Swim Record · No Video";
  the record page shows 50 m, 48.20 s, 1:36.4, no player and no coaching; an edit of the notes
  persisted after reload.
- Three more: 50 m 47.60 s with 44 strokes, 50 m sprint 40.10 s, 400 m endurance 7:05.00.
- Progress: "50 m · Freestyle" with the two 50 m swims (1:36.4, 1:35.2; distance per stroke 1.14
  for the counted one only); the sprint and the 400 m are separate groups in Change; no rhythm on
  any logged swim.
- The account's video count was the same before and after (1); no job execution between the
  logging and the video run.
- A second QA account: `GET/PUT/DELETE /swims/{id}` 404, Firestore read and write 403, its own
  list without the record; the owner's direct Firestore write 403 too.
- The 400 m record deleted: gone from History, `/performance` and `GET /swims/{id}` (404).

## 5. The real video analysis

| | |
|---|---|
| Clip | `myswim1.mp4`, sha256 `bb6d1744…e25d` (the 9Z pool clip), 26.5 s |
| Swim entry | 50 m / 47.00 s typed **as form-test values** (the swim's real distance and time are not known); the video's notes say so. Not a performance result. |
| Video / execution | `XRXNUYlSfLIIdU2RcoGm` / `aquatrack-worker-cpu-hkqrx` on `008d3ad7…`, 20:03:31 to 20:18:07, succeeded, no retry |
| Stored | analysis 1.4, engine 0.5.0, advice 1.10, frames 1.6, prompt `2026.12-4` |
| Model | `gpt-6.2-astra`, reasoning high, one call |
| Tokens | input 36,522; output 5,837 (1,876 reasoning) |
| Estimated cost | about 0.53 USD for the call (at 8 / 40 USD per million input / output tokens, the rates recorded in 10C; not read from the bill) |

The answer: three suggestions kept, none refused, one measured observation.

- s1 Arm Technique: "Your left arm looks nearly straight under your shoulder." Six frames, pose
  model's points, callouts from the finding and the model.
- s2 Body Position: "Your hips dip slightly during the long reach." Three frames, one marked
  hybrid.
- s3 Stroke Rhythm: "One left reach lasts longer before the catch." 0.38 s typical against 0.83 s
  in cycle 3; six frames, three hybrid (the model's hand point where the pose had none).
- n1 (observation): pull depth 0.78 typical against 0.53 in cycle 6, three frames, "Look for".

Marks: the model gave seven annotations; every generated point passed the joint checks
(usable); no conflict between the two sources occurred, so no outlined area and no callout
pointing nowhere appeared on this real answer (those paths remain checked only on synthetic and
hand-placed data). One frame of s2 is labelled "hybrid": its points are all the pose model's,
and the coaching model's dashed outline ("Outline through the waist") is drawn with them, so the
label was right. This record first called it a mislabel, which was a misreading (it counted
only points). The page now names what each frame draws, line by line (frames 1.7,
`docs/POST_10G_FIXES.md`).

## 6. Not verified, and issues

- A real completed-swim distance and time with a video: the run used form-test values.
- Region and callout fallbacks on a real model answer (none was needed).
- Two swims on the same day both read "Dec 2" under the pace chart (fixed after the release,
  not deployed: `docs/POST_10G_FIXES.md`).
- Several filmstrip pictures of a finding load slowly the first time (same).
- The QA account keeps three logged test swims and the test video (labelled).
- Build cache: section 2.

## 7. Cost

One Cloud Build of 22.5 minutes, one Cloud Run execution of 14.6 minutes (4 vCPU, 16 GiB; about
0.15 to 0.20 USD before free allowances, an estimate), one model call (about 0.53 USD), six
Vercel deployments of existing projects (two of them failed builds that were never live). No
other paid operation.
