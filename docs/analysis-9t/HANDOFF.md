# Analysis 9T: handoff to the UI developer

Branch `feature/aquatrack-analysis-9t` (from `feature/aquatrack-production` at `4b3629a`).
Backend only: no file under `frontend/` was changed, nothing was deployed, nothing was merged.

1. **Read** `docs/analysis-9t/FRONTEND_INTEGRATION_CONTRACT.md`. It is the implemented
   schema; sections 2 to 6 are what a page consumes, section 9 what the current page has to
   change.
2. **Build against** `docs/analysis-9t/fixtures/*.json` (seven cases; examples, not swimmer
   results). The table in section 8 of the contract says what each should render as.
3. **Compatibility.** Every new field is additive; the deployed page keeps working on new
   documents but shows at most three suggestions and one observation (contract, section 9).
4. **Until integration** the online worker stays on `cpu-9q`: no stored result has domains,
   multiple observations or the new frame ids. To see real documents in these shapes the
   worker has to be rebuilt from the merged code and a clip analysed once; that is one Cloud
   Build, one execution and one model call, deferred by the owner to the integration stage.
5. **Known limits.**
   - The kick is not measured. "Kick & Leg Position" has one measurement, the leg line.
   - Observations need a value per cycle. Four of the twelve measurements are one number
     for the clip (pull path variation, cycle count, rhythm variation, cycle time change)
     and can never be the subject of an observation; stroke rate is represented by the time
     per cycle, which is the same measurement.
   - An observation is a difference between a swimmer's own cycles. Whether it matters is
     not known, and a clip with few cycles has a "typical" value from two or three numbers.
   - What the model writes under the new prompt has not been seen.
6. **Merging.** Do not merge this branch into `feature/aquatrack-production` before the page
   reads the new fields; the owner coordinates the worker rebuild after both are integrated.
   Shared files touched: none of `CLAUDE.md`, lockfiles or root configuration.
