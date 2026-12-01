// Callouts on the frames of a finding (frames 1.5): how the sentence is broken into lines and
// where its box goes so that it does not cover the body part it is about. Pure functions.

// Words into lines of at most `max` characters (a longer word gets its own line).
export function wrapWords(text: string, max: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

// Where a callout box goes in the visible part of the picture: above or below the marked
// body (whichever has more room), so it does not cover what it is about; centred on the
// point it names and kept inside the view. Pure, so it can be tested.
export function placeCallout(
  view: { x: number; y: number; w: number; h: number },
  body: { y0: number; y1: number },
  anchor: [number, number],
  size: { w: number; h: number },
  gap: number,
): { x: number; y: number; above: boolean } {
  const room = { above: body.y0 - view.y, below: view.y + view.h - body.y1 };
  const above = room.above >= size.h + gap || room.above >= room.below;
  const raw = above ? body.y0 - gap - size.h : body.y1 + gap;
  const y = Math.min(Math.max(raw, view.y + gap / 2), view.y + view.h - size.h - gap / 2);
  const x = Math.min(
    Math.max(anchor[0] - size.w / 2, view.x + gap / 2),
    view.x + view.w - size.w - gap / 2,
  );
  return { x, y, above };
}
