# Phase 9I: open access and the frontend redesign (2026-11-30)

Owner's direction: a student development and QA project, not a product awaiting launch.
Access is to be uncomplicated; the result page's layout is approved and kept; every other
page was "too verbose, too button-heavy, not visual enough".

## 1. Access

| | Before | Now |
| --- | --- | --- |
| Web project `aquatrack-web` | Vercel Authentication on every deployment | none (`ssoProtection: null`); no password protection, no trusted IPs |
| API `aquatrack-api` | `AQUATRACK_ACCESS=restricted`, `AQUATRACK_ALLOWED_UIDS` | both variables removed; `/health/ready` reports `access: open` |
| Web setting | `NEXT_PUBLIC_AQUATRACK_ACCESS=restricted` | removed: the sign-up page is the ordinary form |
| Firebase rules | `firebase/restricted/*.rules` (access claim required) | `firebase/firestore.rules` (sha256 `bb2ba9e1a7dd…`), `firebase/storage.rules` (`62b6a077269e…`): any signed-in account, own data only |

No code path was removed: the restricted mode stays for the school demonstration and is not
configured here. Checked on the deployed site: the production and a deployment address
answer 200 with no sign-in; a new account was registered through the sign-up page (no
claim on its token) and reached the app; `/me`, `/access`, `/progress` 200; an upload into
its own folder 200; against another account's stored data: Firestore video, analyses,
advice, profile and a write 403, Storage listings and a write into the other folder 403,
`compare` and `DELETE` 404; a write into its own `analysis/` folder 403 (backend only). An
existing account still sees its own upload. Local tests: `tests/test_demo_access.py` (a
real project needs no list; open registration does not open other people's videos).

## 2. What changed in the app

Shared system (`frontend/app/components/kit.tsx`, `globals.css` "AquaTrack surfaces and
motion"): white panels, one deep pool-blue panel with lane lines per page, a pale tint
panel; `PageIntro`, `Disclosure`, `EmptyState`, `Metric`, `Segmented`, `TrendChart`,
`BarStrip`; panels settle in from above one after another, disclosures open smoothly,
chart lines draw, clickable cards lift; all of it off under `prefers-reduced-motion`.

- **Home**: greeting, the one "Analyze a swim" action, the latest real analysis, a stroke-
  rate line over comparable swims (from `GET /progress`, so a sprint and an easy swim are
  never joined), the real training week. New account: three steps and the same one action.
- **Analyze a swim**: the dropzone is the page; requirements in one line; filming guidance
  in one collapsed panel with a small diagram; one compact details card; one button.
- **Training / Calendar**: the week as a strip with a completion ring (sessions the swimmer
  marked done), session and activity cards with a category diagram and step chips, details
  on opening, secondary actions in a menu, explanations and limits folded.
- **Progress**: the former example layout, now the real page: overview, measurements per
  swim, a chart per measurement with a switch between the measurements and comparable
  groups that exist, tiles, a table, checkpoints. Zero, one and several analyses each have a
  designed state. Sources: `GET /progress` for every series, state word and checkpoint;
  the videos' stored `analysisSummary` for tracking and measurement counts; the profile for
  times the swimmer typed in.
- **History**: one card per upload (the whole card opens the result) with the stored stroke
  rate and tracking; filters only when uploads differ; compare as a mode.
- **Profile**: account with real counts, the swimming profile, goals, account deletion.
- **Sign-in, sign-up, onboarding**: same system; no invitation wording in open mode.
- **Result page**: layout untouched. Its heading settles in like the other pages; a dead
  link to the removed example page was taken out of the waiting state.

Removed: `lib/mock.ts`, the `/feedback/[id]` example route, the example sections of Home,
Progress, History and Profile, `ExampleNote`, the drawn example swimmer and the hero
photograph. No page shows example or sample content; with no data there is a starting state
with one action.

## 3. What was checked, and how

- Local browser tests against the emulators: the eight journeys (updated for the new
  controls, and now asserting that no page shows example, sample or invitation wording), the
  seven result-page reviews, the training flow end to end, the Progress states: all passed.
- Screenshots at 1440, 1280, 768 and 390 px of every redesigned page for an account with
  stored analyses and for a new account, with no horizontal overflow reported; reviewed by
  eye, with one correction pass (the shared chart's axis no longer exaggerates differences
  of a frame; 40 px switches).
- On the deployed site, at desktop width: Home, History, Progress, Training, Profile and
  the result page with a real account's one stored analysis, and Home and Progress for a
  new account. Mobile widths were checked locally only.
- Not checked: upload in progress and the over-180-second warning on the new Analyze page
  (no upload was made); queued, analysing and failed cards on Home and History; analysis-
  based plans and the plan-conflict panels on Training; dark mode beyond a few pages. No
  analysis and no model call were made in this phase.

## 4. Phase 9J: visual and state QA on the deployed site (2026-11-30)

Looked at on the deployed site itself (Playwright against the live address, read-only,
signed in as QA accounts; `frontend/e2e/deployed_shots.spec.ts`): Home, Analyze, Training,
Calendar, Progress, History, Profile and a stored result at 1440, 1280, 768 and 390 px in
light and dark, an account with one real analysis and an account with none, and the
sign-in pages. Found there and fixed:

- **Home threw a hydration error on every load** (React #418): the week strip drew today's
  date while rendering, and the prerendered page carried the build day. Besides the error,
  the recovery dropped the dark theme, so Home alone stayed light in dark mode. The date is
  now read after hydration; the same pattern on the Analyze date field was fixed too.
- **The result page said "No frames were saved for this suggestion" while its frames were
  still loading**, for several seconds: the image links were asked for one after another.
  They are now asked for together and nothing is said about frames until they are read.
- No horizontal overflow, server error or page error in the final pass at any width or theme.

Fixed from local browser work (emulators; fixtures labelled as such in the specs):

- Training and Calendar: every expanding part closes as smoothly as it opens; a card keeps
  its place when opened; touch targets of 42 px or more; conflict panels in one sentence
  with their choices as buttons; Skip, Cancel, Delete, complete, undo, move and add checked
  through the UI with the ring, strip, badges and calendar dots compared after each step
  (`e2e/training_shots.spec.ts`).
- Upload and analysis states (`e2e/states.spec.ts`): a clip over 180 seconds is refused
  before it is uploaded (it used to upload and fail); clearer messages for a wrong type, a
  file over 500 MB and sign-in and sign-up errors; Home and History cards follow a queued
  or running analysis without a reload and show a failed upload; queued, running, failed
  and cancelled cards were seen for the first time and their notes corrected.
- History and Home show the swimmer's own first stored coaching frame as the card picture
  where one exists (one document read and one image per card on screen, cached); otherwise
  the metadata tile. Seen on the deployed site with the real analysis.
- Home and History count the same things in the same words.

Not checked on the deployed site: uploads and analysis states (no upload was made there),
Training with a saved plan, several coaching topics. Not checked anywhere: Safari and
Firefox, analysis-based training plans.
