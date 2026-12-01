"use client";

import { PageIntro } from "@/app/components/kit";
import { PerformanceProgress } from "@/app/components/progress/PerformanceProgress";
import { ProgressPanel } from "@/app/components/ProgressPanel";
import { TrainingProgress } from "@/app/components/training/TrainingSummary";

// Everything on this page is the swimmer's own stored data: their swims over time first (pace
// from the distance and time they entered, with or without a video; Phase 10G), then the
// technique measured in their videos, then the practice they recorded, kept apart.
export default function ProgressPage() {
  return (
    <div className="aq-stagger space-y-5">
      <PageIntro title="Progress" />
      <PerformanceProgress />
      <h2 className="pt-2 text-lg font-semibold text-slate-900">Technique from your videos</h2>
      <ProgressPanel />
      <TrainingProgress />
    </div>
  );
}
