# Phase 10B: advice 1.8 deployed (2026-12-01)

The worker and the web app now run the code of Phase 10A (`docs/PHASE_10A_CLAIM_EVIDENCE.md`).
Paid operations: one Cloud Build. No video was analysed, no model was called, no stored
document was written or migrated. Times are UTC.

## 1. What is deployed

| | |
|---|---|
| Source | `bb775f6` (`feature/aquatrack-production`) |
| Cloud Build | `ed7ea02a-d006-4d61-ad54-5f279768692c`, SUCCESS, 08:10:29 to 08:29:47 (19 min 18 s) |
| Worker image | `worker:cpu-10b`, `sha256:3cf75ba1517271095296849b74a5f6fb5e81e0ed9f82dc82804da4627270a9f1` |
| Job | `aquatrack-worker-cpu` at that digest; 4 vCPU, 16 GiB, CPU, 1 task, 0 retries, 5400 s, video limits 180 s and 5400 frames: unchanged. No execution since (the newest is `aquatrack-worker-cpu-zlqgz`, the 9Z run). |
| Rollback | `cpu-9z` `sha256:237079a1d48121fff501c2cd8699b88f93544ed3f29493ab6cbd1360ffdd7620` |
| Web | `aquatrack-1kq690n1d` at https://aquatrack-web-beta.vercel.app (before: `aquatrack-hmntbngit`) |
| API | not redeployed: the page reads the documents itself |

Before the web deployment the active deployment was `aquatrack-hmntbngit` (this project's
own, from 9Z); `feature/landing-page` was still at `b91584a` and had not been deployed to this
project. Nothing of the landing page was replaced, and the branch was not touched.

The next analysis will store advice 1.8 with prompt `2026.12-2`. No real model answer to
that prompt exists yet.

## 2. Checks before the release

`uv run pytest` 895 passed (emulator tests included; the test that rechecks the real 9Z
answer ran); ruff clean; `tsc`, ESLint, `npm test` (87) and the build clean. The stored 9Z
answer replayed under 1.8: three suggestions kept, none refused, one observation.

## 3. Stored results on the deployed page (read only)

`frontend/e2e/live_10b.spec.ts`, signed in as the QA account that owns them; nothing written.

- **9Z** (advice 1.7, stored as is): four cards (3 recommendations, 1 observation), four
  areas, twelve rows.
  - s1 (arm): the card leads with cycles 1 and 3 (176.8°, 171.9°); cycles 2 and 6 are listed
    after; no "Difference" and no cycle-6 tracking caveat. Six frames on the stage, the ones
    stored for it in 9Z (F01 F09 F12 F24 F33 F35): the 1.8 choice of the frames the text
    names applies only to new results.
  - s2 (rhythm): cycle 3, 0.83 s, its difference and its frames as stored.
  - s3 (body): shown as stored by 1.7, "seen and measured", with the leg line's values for
    cycles 1, 3 and 6 as its numbers and no certainty line (1.7 has none). The
    reclassification to "seen in the video" with the leg line as context was shown only in
    the local recheck; it is not applied to this stored document.
  - The observation keeps its drawn frames.
  - 390 px light and dark, 1440 dark: no overflow. No page error and no console error.
- **9X** (advice 1.6): three cards, the measured recommendation with its cycle-7
  comparison.
- **9Q** (advice 1.3): no card, four areas, twelve rows. The 403 seen in the console on this
  result in earlier phases did not occur this time.

Screenshots: `docs/private/validation/live_10b/` (private).

## 4. What is verified, and how

- Deployed and checked online: the page's reading of stored 1.7, 1.6 and 1.3 results,
  including the claim-cycle headline for 1.7.
- Checked only locally (Phase 10A recheck of the stored 9Z answer): the 1.8 checks: direct /
  context / unrelated links, the four-part assessment, s3 as seen-only, the frames named in
  the text shown first.
- Not verified: a 1.8 document written by the deployed worker, and any model answer to
  prompt `2026.12-2`. Both need one real analysis (not authorized in this phase).

## 5. Cost

One Cloud Build of 19.3 build-minutes on the default machine (within the monthly free
minutes if those are unused, otherwise a few US cents; an estimate, the billing page was not
read). No Cloud Run execution, no model call, two Vercel deployments of existing projects
(one in this phase).
