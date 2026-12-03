# QA demonstration account (Phase 10L, 2026-12-03)

Owner's approval of 2026-12-03: every Firebase user of `aquaproject-ac6ab` is a test account, and
a QA demonstration account may be filled in the real project from stored test data. This file says
how it was built and how to undo it. The password, the account's uid, the source accounts and
videos, and the full manifests are private (`docs/private/qa_demo/`, ignored by git).

## What the account holds

- Account `qa.demo@aquatrack.test`, display name "QA Demo Swimmer", made with the app's own e-mail
  sign-up (no e-mail is sent). Profile: fictional settings (hobby level, 3 sessions a week of 45
  minutes on Tue / Thu / Sat, goals stroke consistency (main), body alignment and endurance, a
  100 Free target); its note says it is a QA demo account with fictional settings and times.
- Three result pages, copies of stored analyses (engine 0.5.0, analysis schema 1.4, advice 1.10,
  prompt 2026.12-4, real pose inference): `qademo-v1` and `qademo-v3` are two separate stored
  runs of the same clip; `qademo-v2` is a different clip. Measurements, statuses, confidences,
  advice, frames and versions are as stored; only the owner, the video id and the Storage paths
  were moved, and each record was given a fictional swim (date, 25 m, time, Technique practice,
  stroke count). Identical values on two copies of one clip are not a change and not progress.
- 15 logged swims (fictional times, notes say so): 7 in 25 m · Freestyle · Technique practice
  (with the three videos), 5 in 100 m · Freestyle · Endurance, 3 in 50 m · Freestyle · Sprint;
  some with a stroke count. Logged swims carry no technique values.
- 10 training sessions written as the swimmer's own sessions (no plan, no analysis basis):
  4 completed (one linked to the Dec 1 video), 1 skipped, 5 planned (today to Dec 12).

## Tools (they run nothing: no job, no model, no AI call)

- `scripts/qa_demo_seed.py` (admin, run in Cloud Shell with its own Google login, never a key
  file; `AQUATRACK_QA_SEED=1` and the project and bucket named outright):
  `survey` (read only), `copy --plan plan.json > manifest.json` (fixed copy ids: running it again
  rewrites the same copies), `clean --manifest manifest.json` (removes exactly what it wrote).
- `scripts/qa_demo_account.py` (the account's own paths only: Firebase e-mail sign-in / sign-up,
  the profile through its Firestore rules, the API's `/swims` and `/training/sessions`): signs in
  or signs up, writes the profile, adds the swims and sessions that are not there yet (by date,
  distance and time; by date and title) and applies their status. The password is read from or
  saved to the private account file and never printed.
- `frontend/e2e/live_10l.spec.ts`: the read-only check of the deployed pages with this account.

## Undo

1. In Cloud Shell: `python3 seed.py clean $P --manifest ~/qa10l/manifest.json` (the three videos,
   their documents and Storage objects).
2. Signed in as the account: Profile → delete the account (backend deletion of everything it
   owns), or delete the swims and sessions listed in `docs/private/qa_demo/manifest_account.json`.
