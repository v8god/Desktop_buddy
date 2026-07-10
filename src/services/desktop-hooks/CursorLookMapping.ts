export interface CursorLookWorldPoint {
  readonly x: number;
  readonly y: number;
}

/** Converts the tracker contract (-1..1, positive Y upward) into PIXI world space. */
export function normalizedCursorTargetToWorld(
  normalizedX: number,
  normalizedY: number,
  viewportWidth: number,
  viewportHeight: number,
): CursorLookWorldPoint {
  const x = clamp(normalizedX, -1, 1);
  const y = clamp(normalizedY, -1, 1);
  return {
    x: ((x + 1) / 2) * Math.max(1, viewportWidth),
    y: ((1 - y) / 2) * Math.max(1, viewportHeight),
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
