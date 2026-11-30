// How a measured value is written, everywhere on the result page. One rule, so that a card,
// a frame caption and a sentence never show the same measurement to different precision.
// It follows the backend's own sentences (analysis/advice_evidence.py, `fmt`): one decimal
// for an angle, two for a time or a body-relative distance.
//
// Pure. Tested in tests/measureFormat.test.ts.

// The units the backend stores: "deg" on a measurement, "°" on a comparison.
export function formatValue(value: number, unit: string): string {
  if (!Number.isFinite(value)) return "";
  const u = unit === "deg" ? "°" : unit;
  // "-0.0" is not a number anyone measured.
  const fixed = (digits: number) => {
    const text = value.toFixed(digits);
    return Number(text) === 0 ? (0).toFixed(digits) : text;
  };
  switch (u) {
    case "°":
      return `${fixed(1)}°`;
    case "s":
      return `${fixed(2)} s`;
    case "trunk lengths":
      return `${fixed(2)} trunk lengths`;
    case "cycles/min":
      return `${fixed(1)} /min`;
    case "%":
      return `${fixed(1)}%`;
    case "cycles":
      return `${Math.round(value)}`;
    default:
      return u ? `${fixed(2)} ${u}` : fixed(2);
  }
}

// The same, signed: for a difference between two values.
export function formatDifference(value: number, unit: string): string {
  const text = formatValue(Math.abs(value), unit);
  if (!text) return "";
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${text}`;
}

// What kind of number a unit is, in words a swimmer can read beside the value.
export function unitMeaning(unit: string): string {
  switch (unit === "deg" ? "°" : unit) {
    case "°":
      return "an angle in the picture";
    case "s":
      return "a time";
    case "trunk lengths":
      return "a distance, in lengths of your own trunk";
    case "cycles/min":
      return "full arm cycles per minute";
    case "%":
      return "a share";
    case "cycles":
      return "a count";
    default:
      return "";
  }
}
