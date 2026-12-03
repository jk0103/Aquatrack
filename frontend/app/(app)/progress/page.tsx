"use client";

import { PageIntro } from "@/app/components/kit";
import { ProgressPanel } from "@/app/components/ProgressPanel";
import { TrainingProgress } from "@/app/components/training/TrainingSummary";

// Everything on this page is the swimmer's own stored data. Phase 10K: one section for their
// swims, grouped by swim distance, stroke and purpose, with pace (from the distance and time they
// entered, with or without a video) and the technique measured in analysed videos side by side;
// then the practice they recorded, kept apart.
export default function ProgressPage() {
  return (
    <div className="aq-stagger space-y-5">
      <PageIntro title="Progress" />
      <h2 className="sr-only">Your swims by group</h2>
      <ProgressPanel />
      <TrainingProgress />
    </div>
  );
}
