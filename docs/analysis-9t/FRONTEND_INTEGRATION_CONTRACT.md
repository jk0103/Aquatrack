# Analysis 9T: result contract for the frontend

What the analysis backend stores from engine 0.4.0 on, written for whoever builds the result
page. It describes the implemented schema on branch `feature/aquatrack-analysis-9t`
(`src/aquatrack/contracts.py`, `analysis/domains.py`, `analysis/advice_evidence.py`,
`analysis/advice_frames.py`), not a plan.

**Status.** Implemented and tested locally with synthetic swimmers and saved poses. **Not
deployed**: the Cloud Run worker still runs image `cpu-9q` (engine 0.3.0, advice 1.3), so no
stored result has these fields yet, and **no model has answered the new prompt**. Nothing in
the frontend was changed by this work.

Everything new is **additive**. A page written for the earlier documents keeps working on
the new ones, and the new fields are absent (not null, not empty strings of meaning) on
documents stored earlier. Section 9 lists the few places where the deployed page narrows
what it reads.

## 1. Documents and versions

| Document | Firestore path | Version field | Now | Before |
|---|---|---|---|---|
| Analysis | `videos/{videoId}/analyses/{analysisId}` | `schema_version` | `1.3` | `1.2` (0.3.0), `1.2` and earlier |
| Advice | `videos/{videoId}/advice/{adviceId}` | `advice_version` | `1.5` | `1.4` (never stored online), `1.3`, `1.2`, … |
| Frames | `videos/{videoId}/frames/advice-{adviceId}` | `frames_version` | `1.3` | `1.2`, `1.1`, `1.0` |
| Video | `videos/{videoId}` | n/a | `adviceSummary` gains two keys | |

Also on the analysis: `engine_version` `0.4.0`. Field names are snake_case as stored; the
deployed page maps them in `frontend/app/lib/analysisV1.ts`, `advice.ts`, `problemFrames.ts`.

The ids of the latest documents are on the video document, as before (`latestAnalysisId`,
`latestAdviceId`); the frames document id is `advice-` + the advice id.

## 2. Technique domains

Four, fixed, always in this order:

| `id` | `label` | Measurements (`metric_keys`, display order) |
|---|---|---|
| `body_position` | Body Position | `body_line_angle`, `head_height` |
| `arm_technique` | Arm Technique | `pull_depth`, `elbow_angle_min`, `catch_forearm_angle`, `pull_path_variation` |
| `kick_leg_position` | Kick & Leg Position | `leg_line_angle` |
| `stroke_rhythm` | Stroke Rhythm & Consistency | `stroke_rate`, `cycle_duration`, `cycle_count`, `rhythm_variation`, `cycle_time_change` |

The kick itself is not measured; the one leg measurement is where the legs lie against the
trunk line. Say "leg position", not "kick", for it.

### `analysis.domains` (required from 1.3; absent before)

An array of exactly four objects:

| Field | Type | |
|---|---|---|
| `id` | one of the four ids | required |
| `label` | string | required |
| `metric_keys` | string[] | required; the keys above, in order |
| `reliable`, `limited`, `unavailable` | int | required; they add up to `metric_keys.length` |
| `status` | `"measured"` \| `"limited"` \| `"unavailable"` | required. measured: at least one reliable measurement; limited: values, none reliable; unavailable: nothing could be measured |
| `note` | string | required; one sentence saying the same |

**For an analysis without `domains` (1.2 and earlier)** group `metrics` yourself with the
table above: the mapping is the same for every version, and a metric's own `status` gives
the counts.

## 3. The twelve measurements (`analysis.metrics`)

Unchanged in value, unit, status and meaning. One field is new.

| Field | Type | |
|---|---|---|
| `key` | string | required; one of the twelve |
| `label` | string | required; e.g. "Body line angle" |
| `unit` | string | required; see below |
| `description` | string | required; what the number means, one sentence |
| `status` | `"reliable"` \| `"limited"` \| `"unavailable"` | required |
| `value` | number \| null | null when unavailable |
| `low`, `high` | number \| null | 25th and 75th percentile over the cycles |
| `n_cycles` | int | cycles it rests on |
| `coverage_pct` | number \| null | share of the frames of those cycles in which its joints were usable |
| `side` | `"left"` \| `"right"` \| null | the arm, for arm measurements |
| `basis` | string | what it was measured from |
| `reason` | string | why it is limited or unavailable ("" when reliable) |
| `limitations` | string[] | what the number cannot say |
| `samples` | array | the value of each cycle (`t_s`, `value`, `start_s`, `end_s`) |
| `group` | string | as before (`timing`, `body`, `arm`, `consistency`); kept, not the same as `domain` |
| **`domain`** | string | **new in 1.3**: the domain id; absent or `""` before |

| `key` | Label | Unit | Has a value per cycle |
|---|---|---|---|
| `body_line_angle` | Body line angle | deg | yes |
| `head_height` | Head against the trunk line | trunk lengths | yes |
| `pull_depth` | Pull depth | trunk lengths | yes |
| `elbow_angle_min` | Elbow bend in the pull (2D) | deg | yes |
| `catch_forearm_angle` | Forearm angle at the catch (2D) | deg | yes |
| `pull_path_variation` | Pull path variation | trunk lengths | no |
| `leg_line_angle` | Legs against the trunk line | deg | yes |
| `stroke_rate` | Stroke rate | cycles/min | yes |
| `cycle_duration` | Time per stroke cycle | s | yes |
| `cycle_count` | Stroke cycles counted | cycles | no |
| `rhythm_variation` | Rhythm variation | % | no |
| `cycle_time_change` | Cycle time, start to end | s | no |

All twelve are always in the array. A measurement that could not be made has
`status: "unavailable"`, `value: null` and a `reason`; show the reason, never a zero.

## 4. Findings (`advice`)

Three things, kept apart:

- **Measurements**: section 3. They exist whether or not anything is said about them.
- **Observations** (`advice.noted`): a measured difference between the swimmer's own stroke
  cycles, written entirely by code. Present with or without a model, with or without a
  recommendation. Never a fault, never an instruction.
- **Recommendations** (`advice.suggestions`): an AI suggestion that passed the checks. Only
  when `advice.source` is `"ai"`.

There may be none of either, one, or several, in any mix of domains. **No number is fixed**:
do not lay out for one, three or four. Two findings never describe the same underlying
measurement.

### `advice.findings` (required from 1.5; absent before)

The one list to drive the layout: every finding, in display order (recommendations as the
checks ordered them, then observations, strongest first).

| Field | Type | |
|---|---|---|
| `id` | string | required; `"s1"`, `"s2"`, … for recommendations, `"n1"`, `"n2"`, … for observations. Unique in the document. The same id is the finding's key in `suggestions` or `noted` and its group's `suggestion_id` in the frames document |
| `kind` | `"recommendation"` \| `"observation"` | required |
| `domain` | a domain id or `""` | required; `""` when it belongs to none of the four (rare: a suggestion that cites nothing with a domain) |
| `title` | string | required |
| `metric_keys` | string[] | required; which of the twelve it is about (may be empty: see "per-cycle feature" below) |
| `order` | int | required; 1-based |

For advice before 1.5 build the list from `suggestions` (kind recommendation, in order) and,
for 1.4, `noted` (kind observation); `domain` is then unknown.

### Observation: an item of `advice.noted`

| Field | Type | |
|---|---|---|
| `id` | string | required; `"n1"`… |
| `title` | string | required; "One left-arm reach-to-catch time was measured longer than the others" |
| `comparison` | Comparison | required; see below |
| `could_mean` | string | required; a possibility, worded as one, with the doubt when there is one |
| `conclusion` | string | required; "No technique change is recommended from this measurement alone." |
| `domain` | string | 1.5; `""` on 1.4 |
| `metric_key` | string | 1.5; the measurement it is about, `""` when it is a per-cycle feature |

Show it as an observation. It has no cue and no drill, and none should be composed for it.

### Recommendation: an item of `advice.suggestions`

Existing fields, unchanged: `id`, `title`, `category`, `noticed`, `why_it_may_matter`,
`try_this`, `drill_id`, `drill_name`, `drill_how`, `check_next_time`, `confidence`,
`cycles_supporting`, `evidence_refs`, `times_s`, `tentative`, `tentative_reasons`,
`evidence_basis` (`"measured"` \| `"exploratory"`), `comparison` (1.3; may be null).

New in 1.5:

| Field | Type | |
|---|---|---|
| `domain` | string | the technique domain (`""` when none) |
| `metric_keys` | string[] | which of the twelve it cites |
| `metric_status` | object | `{ metric key: "reliable" \| "limited" }` for those |

What the spec asks of a recommendation, and where it is: technique domain `domain`; body
part or movement `title`; measured evidence `comparison` (and `metric_keys`); explanation
`noticed`; possible significance `why_it_may_matter`; reliability and limits `tentative`,
`tentative_reasons`, `comparison.caveats`, `metric_status`, `evidence_basis`; frames: the
frames group with the same id; cue `try_this` (may be `""`); drill `drill_name`,
`drill_how` (may be `""`).

### Comparison (on an observation, and on a recommendation when it has one)

| Field | Type | |
|---|---|---|
| `feature` | string | required; what is compared: a measurement key or a per-cycle feature such as `front_phase_s` |
| `label` | string | required; "Reach to catch", "Body line angle" |
| `unit` | string | required; `"s"`, `"°"`, `"trunk lengths"` |
| `kind` | `"elapsed"` \| `"angle"` \| `"distance"` | required. **`elapsed` is a time between two moments of the stroke, never a video time** |
| `arm` | string | `"left"`, `"right"` or `""` |
| `values` | array of `{cycle, value, start_s, end_s, flagged}` | required, two or more. `start_s`/`end_s` are video times of the two moments (or of the cycle) |
| `typical` | number | required; the median of the other cycles when one is flagged, else of all |
| `flagged_cycle`, `flagged_value`, `difference` | number \| null | all null when no cycle stands out. Always set on an observation |
| `caveats` | string[] | reasons from the tracking or the measurement's status to doubt the flagged value; show them with the value |
| `summary` | string | the comparison as one stored sentence |
| `metric_key` | string | 1.5; the measurement, `""` for a per-cycle feature |
| `status` | string | 1.5; that measurement's `"reliable"` or `"limited"`; `""` for a per-cycle feature |
| `domain` | string | 1.5 |

A *per-cycle feature* is a timing between the events of one pull (reach to catch, catch to
mid-pull, mid-pull to the end of the followed pull) or the reach: values no measurement of
the twelve covers. They have a domain and no `metric_key`.

Do not compute a comparison in the browser. A document without one has none.

### Other parts of `advice` (unchanged)

`source` (`"ai"` \| `"deterministic"`), `fallback_reason`, `summary`, `data_quality`,
`observations` and `consistent` (the model's own plain statements, each with
`evidence_refs`; not the same thing as `noted`), `rejected` (what the checks dropped, with
reasons: not for the swimmer), `general_practice`, `limitations`, `model`,
`reasoning_effort`, `prompt_version`, `trusted_cycles`, `created_at`.

## 5. Frames (`frames`, document `advice-{adviceId}`)

`suggestions` is an array of **groups, one per finding that has an entry**, in the order of
`advice.findings`. The document exists when the advice has at least one finding; a finding
with no group has no frames stored (earlier versions) and should say so.

Group:

| Field | Type | |
|---|---|---|
| `suggestion_id` | string | required; **the finding id** (`"s1"`, `"n1"`). The name is historical |
| `kind` | `"recommendation"` \| `"observation"` \| `""` | 1.3; `""` or absent before |
| `domain` | string | 1.3 |
| `metric_key` | string | 1.3 |
| `feature` | string | what the frames picture |
| `shows` | string | one stored sentence on what the frames show and which cycle is which |
| `evidence` | `"tracked"` \| `"estimated"` \| `"exploratory"` | how far the drawn joints can be relied on |
| `frames` | Frame[] | at most three |
| `empty_reason` | `""` \| `"no_frame_rule"` \| `"no_cycles"` \| `"no_trusted_frame"` | set when `frames` is empty: what it cites cannot be shown in a still frame; no measured cycle; no frame passed the checks |

Frame (existing fields unchanged: `item_id`, `t_s`, `frame_index`, `cycle_index`,
`cycle_start_s`, `cycle_end_s`, `image`, `width`, `height`, `arrows`, `skeleton`,
`joint_confidence`, `caption`, `role`), plus:

| Field | Type | |
|---|---|---|
| `measure` | string | 1.1; the measured value this frame stands for, in words that say its kind: "0.83 s after reach", "Body line angle: 24.0°". `""` on the frame that only starts an interval. **Never a video time: that is `t_s`** |
| `stands_out` | bool | 1.1; this frame's cycle is `comparison.flagged_cycle` |
| `frame_id` | string | 1.3; `"<finding id>-<frame_index>"`, unique in the document |

Relationships:

```
advice.findings[i].id
   == advice.suggestions[j].id      (kind recommendation)
   == advice.noted[k].id            (kind observation)
   == frames.suggestions[g].suggestion_id
   == frames.suggestions[g].frames[f].item_id
frames…frames[f].cycle_index  ==  comparison.values[v].cycle     (the same cycle)
frames…frames[f].stands_out   <=> cycle_index == comparison.flagged_cycle
```

`image` is a Storage path. Two findings may use the same video frame: it is stored once and
both frames carry the same `image` with different `frame_id`.

Which pictures a finding gets: the body line and the leg line as the shoulder, hip and ankle
line at the same moment of different cycles; the head against the trunk; the arm at reach,
at the catch, under the shoulder or at its most bent; a cycle's start for a cycle time. For
a flagged comparison: the cycle that stands out and the cycle closest to typical. A joint
the analysis does not verify is marked (`skeleton.joints[].verified: false`) and must be
drawn as an estimate.

## 6. States

| State | How to tell | Show |
|---|---|---|
| No findings | `findings` is `[]` (1.5) | the conclusion; nothing to list. Not an error |
| Observations only | every finding has `kind: "observation"` | the observations; state that nothing is recommended (`noted[].conclusion`) |
| Recommendations and observations | mixed | both, grouped by `domain` or in `order` |
| A domain without findings | no finding has that `domain` | the domain with its measurements; no finding |
| A domain not measured | `domains[].status == "unavailable"` | the domain, its `note`, each metric's `reason` |
| Frames missing for a finding | its group has `frames: []` and an `empty_reason`, or there is no group | the finding without pictures and the reason |
| No model used | `advice.source == "deterministic"` | observations may still be there; `fallback_reason` says why no model answer |
| Coaching still being written | as today (`latestAdviceId` not yet set) | as today |
| Older document | version fields below those in section 1 | section 7 |

## 7. Backward compatibility

- Analysis 1.2 and earlier: no `domains`, no `Metric.domain`. Group with section 2.
- Advice 1.3: `suggestions[].comparison` may be there; no `noted`, no `findings`, no
  `domain`. Advice 1.2 and earlier: no `comparison` either.
- Frames 1.0 to 1.2: groups without `kind`, `domain`, `metric_key`; frames without
  `frame_id` (1.0: without `measure`, `stands_out`).
- Nothing stored is rewritten, and nothing should be derived for an old record in the
  browser. An old record shows what it has.

## 8. Example documents

`docs/analysis-9t/fixtures/` (JSON; each has `analysis` (versions, `domains`, the twelve
`metrics` without their per-cycle samples, coverage counts), `advice` and `frames` or
`null`). **Examples, not swimmer results**: a synthetic swimmer through the real pipeline,
per-cycle values put in by hand, a fake model answer where recommendations are needed. Each
file says so in `_example`. They are produced by `tests/analysis_9t_examples.py` and checked
against the code by `tests/test_analysis_9t.py`, so they cannot drift from the schema. They
are not loaded by the application.

| File | Case | Expected rendering |
|---|---|---|
| `01_zero_findings.json` | no model, nothing stands out | four domains with measurements; no findings; no frames document |
| `02_one_finding.json` | one observation (arm technique) with three frames | one observation in Arm Technique, comparison, frames; "no technique change" |
| `03_multiple_findings_across_domains.json` | two recommendations (body position, arm technique) and one observation (kick & leg position), each with frames | three findings in three domains, recommendations first |
| `04_multiple_observations_no_recommendations.json` | the model suggested nothing; three observations in three domains | three observations; nothing recommended |
| `05_missing_evidence_frames.json` | the same findings, every frame group empty with `no_trusted_frame` | the findings without pictures, with the reason |
| `06_unavailable_measurements.json` | too little usable video | all four domains unavailable, twelve reasons, no findings |
| `07_older_versions.json` | analysis 1.2, advice 1.2, frames 1.0 (hand-written to those shapes) | as today |

## 9. What the deployed page will need to change

Found by reading the frontend; nothing there was edited.

1. `frontend/app/lib/advice.ts`: `parseAdvice` keeps at most three suggestions
   (`.slice(0, 3)`) and `noted` is typed for one. Both limits have to go.
2. `frontend/app/lib/stageTopics.ts`: topics are built from priorities, suggestions and
   `noted` and have no domain. Build them from `advice.findings` (or carry `domain` through)
   to group by domain.
3. `frontend/app/lib/advice.ts`, `formatMeasure`: rounds angles to whole degrees. The
   backend's sentences and captions use one decimal ("24.0°", "19.5° more"); use one decimal
   for the figures too, or the figures will not add up with the sentences.
4. `frontend/app/lib/analysisV1.ts`: reads `metrics[].group`; add `domain` and `domains`.
   It accepts any `schema_version` beginning with `1.`, so 1.3 documents already load.
5. The page loads the frames document when there are suggestions or `noted`: unchanged.
6. `adviceSummary` on the video document gains `observations` (int) and `findingsByDomain`
   (`{ domain id: count }`) for lists; both absent on earlier records.

## 10. Not in this contract

- Deployment. The worker image, the API and the web app are as they were.
- The model's behaviour under the new prompt (`2026.11-5`): never run.
- Any change to how the twelve measurements are computed or labelled reliable.
