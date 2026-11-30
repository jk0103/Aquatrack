"""Aquatrack: swim technique analysis from video."""

# 0.2.0 (2026-11-30): half cycles between swapped arms are not trusted, frames with the
# swimmer partly outside the picture are not counted or measured, a count of fewer than
# three cycles is limited, and a clip where the box moved between people is held at limited.
# Results stored with 0.1.0 were made without these (docs/PHASE_9M_RELIABILITY.md).
__version__ = "0.2.0"
