"use client";

import { PageIntro } from "@/app/components/kit";
import { ProgressPanel } from "@/app/components/ProgressPanel";
import { TrainingProgress } from "@/app/components/training/TrainingSummary";

// Everything on this page is the swimmer's own stored data: measured progress first, then
// the practice they recorded, kept apart from it.
export default function ProgressPage() {
  return (
    <div className="aq-stagger space-y-5">
      <PageIntro title="Progress" />
      <ProgressPanel />
      <TrainingProgress />
    </div>
  );
}
