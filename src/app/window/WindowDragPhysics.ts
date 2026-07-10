export interface DragMovementSample {
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

export interface DragMovementAnalysis {
  readonly moved: boolean;
  readonly totalDistance: number;
  readonly releaseSpeed: number;
  readonly gravityEnabled: boolean;
}

export function analyzeDragMovement(
  samples: readonly DragMovementSample[],
  options: {
    readonly recentWindowMs?: number;
    readonly throwSpeedThreshold?: number;
    readonly throwDistanceThreshold?: number;
  } = {},
): DragMovementAnalysis {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) {
    return { moved: false, totalDistance: 0, releaseSpeed: 0, gravityEnabled: false };
  }
  const recentWindowMs = options.recentWindowMs ?? 220;
  const recent = samples.filter(sample => sample.at >= last.at - recentWindowMs);
  const velocityStart = recent[0] ?? first;
  const velocityEnd = recent[recent.length - 1] ?? last;
  const elapsedSeconds = Math.max(0.016, (velocityEnd.at - velocityStart.at) / 1_000);
  const releaseSpeed = distance(velocityStart, velocityEnd) / elapsedSeconds;
  const totalDistance = distance(first, last);
  const speedThreshold = options.throwSpeedThreshold ?? 950;
  const distanceThreshold = options.throwDistanceThreshold ?? 70;
  return {
    moved: totalDistance >= 2,
    totalDistance,
    releaseSpeed,
    gravityEnabled: releaseSpeed >= speedThreshold && totalDistance >= distanceThreshold,
  };
}

function distance(left: DragMovementSample, right: DragMovementSample): number {
  return Math.hypot(right.x - left.x, right.y - left.y);
}
