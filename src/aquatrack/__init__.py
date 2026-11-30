"""Aquatrack: swim technique analysis from video."""

# 0.2.0 (2026-11-30): half cycles between swapped arms are not trusted, frames with the
# swimmer partly outside the picture are not counted or measured, a count of fewer than
# three cycles is limited, and a clip where the box moved between people is held at limited.
# Results stored with 0.1.0 were made without these (docs/PHASE_9M_RELIABILITY.md).
# 0.3.0 (2026-11-30): tracking is graded on the swim window, not on the whole clip, and a
# change of the person followed holds the measurements back only when it lies inside the
# stroke cycles (docs/PHASE_9O_SWIM_WINDOW.md). 0.2.0 judged both over the whole clip.
# 0.4.0 (2026-11-30): results are reported in four technique domains (schema 1.3), and an
# analysis may carry any number of observations and recommendations (advice 1.5).
__version__ = "0.5.0"
