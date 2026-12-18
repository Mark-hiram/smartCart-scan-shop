// Copyright (c) 2026 SmartCart Owner. All rights reserved.

export interface NormalizedPoint {
  x: number;
  y: number;
  z?: number;
}

/**
 * Standard 21-point hand skeleton bone connections (MediaPipe Hand Landmarker indices).
 */
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // Thumb
  [0, 1], [1, 2], [2, 3], [3, 4],
  // Index finger
  [0, 5], [5, 6], [6, 7], [7, 8],
  // Middle finger
  [0, 9], [9, 10], [10, 11], [11, 12],
  // Ring finger
  [0, 13], [13, 14], [14, 15], [15, 16],
  // Pinky finger
  [0, 17], [17, 18], [18, 19], [19, 20],
  // Palm bridge
  [5, 9], [9, 13], [13, 17],
];

export const LANDMARK_WRIST = 0;
export const LANDMARK_THUMB_TIP = 4;
export const LANDMARK_INDEX_MCP = 5;
export const LANDMARK_INDEX_TIP = 8;
export const LANDMARK_MIDDLE_MCP = 9;
export const LANDMARK_PINKY_MCP = 17;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

export function distance2D(a: NormalizedPoint, b: NormalizedPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Computes a scale-invariant reference hand size using wrist-to-middle-MCP
 * distance (with palm width as a floor for extreme hand angles).
 */
export function computeHandScale(landmarks: ReadonlyArray<NormalizedPoint>): number {
  if (landmarks.length <= LANDMARK_PINKY_MCP) return 0;
  const wristToMiddle = distance2D(landmarks[LANDMARK_WRIST], landmarks[LANDMARK_MIDDLE_MCP]);
  const palmWidth = distance2D(landmarks[LANDMARK_INDEX_MCP], landmarks[LANDMARK_PINKY_MCP]);
  return Math.max(wristToMiddle, palmWidth * 0.9);
}

export interface PinchEvaluationOptions {
  /** Ratio of thumb-index distance to hand scale below which pinch activates. */
  enterRatio?: number;
  /** Ratio above which an active pinch releases (hysteresis prevents flicker). */
  exitRatio?: number;
  /** Minimum detectable hand scale to reject degenerate/far noise. */
  minHandScale?: number;
}

export interface PinchEvaluationResult {
  isPinching: boolean;
  pinchRatio: number;
  handScale: number;
  thumbTip: NormalizedPoint | null;
  indexTip: NormalizedPoint | null;
}

/**
 * Evaluates thumb-tip to index-tip pinch relative to the detected hand's size,
 * using hysteresis so small jitter near the threshold does not chatter.
 */
export function evaluatePinch(
  landmarks: ReadonlyArray<NormalizedPoint>,
  wasPinching: boolean,
  options: PinchEvaluationOptions = {}
): PinchEvaluationResult {
  const enterRatio = options.enterRatio ?? 0.36;
  const exitRatio = options.exitRatio ?? 0.48;
  const minHandScale = options.minHandScale ?? 0.04;

  if (landmarks.length <= LANDMARK_PINKY_MCP) {
    return {
      isPinching: false,
      pinchRatio: Number.POSITIVE_INFINITY,
      handScale: 0,
      thumbTip: null,
      indexTip: null,
    };
  }

  const thumbTip = landmarks[LANDMARK_THUMB_TIP];
  const indexTip = landmarks[LANDMARK_INDEX_TIP];
  const handScale = computeHandScale(landmarks);

  if (handScale < minHandScale) {
    return {
      isPinching: false,
      pinchRatio: Number.POSITIVE_INFINITY,
      handScale,
      thumbTip,
      indexTip,
    };
  }

  const tipDistance = distance2D(thumbTip, indexTip);
  const pinchRatio = tipDistance / handScale;
  const threshold = wasPinching ? exitRatio : enterRatio;

  return {
    isPinching: pinchRatio <= threshold,
    pinchRatio,
    handScale,
    thumbTip,
    indexTip,
  };
}

export interface CursorSmootherOptions {
  /** Low-pass filter weight (0 < alpha <= 1). Lower = smoother, higher = faster. */
  alpha?: number;
  /** Ignore tiny raw movements smaller than this normalized distance to eliminate jitter. */
  deadzone?: number;
  /** Mirror X axis (1 - x) for natural self-view webcam navigation. */
  mirrorX?: boolean;
}

/**
 * Low-pass exponential smoothing filter for the index fingertip cursor.
 */
export class CursorSmoother {
  private readonly alpha: number;
  private readonly deadzone: number;
  private readonly mirrorX: boolean;
  private current: NormalizedPoint | null = null;

  constructor(options: CursorSmootherOptions = {}) {
    this.alpha = Math.min(1, Math.max(0.05, options.alpha ?? 0.32));
    this.deadzone = Math.max(0, options.deadzone ?? 0.0025);
    this.mirrorX = options.mirrorX ?? true;
  }

  public update(rawPoint: NormalizedPoint): NormalizedPoint {
    const mappedX = clamp01(this.mirrorX ? 1 - rawPoint.x : rawPoint.x);
    const mappedY = clamp01(rawPoint.y);

    if (!this.current) {
      this.current = { x: mappedX, y: mappedY };
      return { ...this.current };
    }

    const delta = Math.hypot(mappedX - this.current.x, mappedY - this.current.y);
    if (delta < this.deadzone) {
      return { ...this.current };
    }

    this.current = {
      x: clamp01(this.current.x + this.alpha * (mappedX - this.current.x)),
      y: clamp01(this.current.y + this.alpha * (mappedY - this.current.y)),
    };
    return { ...this.current };
  }

  public getPosition(): NormalizedPoint | null {
    return this.current ? { ...this.current } : null;
  }

  public reset(): void {
    this.current = null;
  }
}

export interface PinchHoldState {
  targetId: string | null;
  progress: number;
  confirmedId: string | null;
}

/**
 * Short hold-to-confirm state machine so accidental brief pinches do not trigger navigation.
 */
export class PinchHoldTracker {
  private readonly holdDurationMs: number;
  private activeTargetId: string | null = null;
  private holdStartMs: number | null = null;
  private latchedUntilRelease = false;

  constructor(holdDurationMs = 420) {
    this.holdDurationMs = Math.max(100, holdDurationMs);
  }

  public update(
    hoveredTargetId: string | null,
    isPinching: boolean,
    nowMs: number
  ): PinchHoldState {
    if (!isPinching) {
      this.activeTargetId = null;
      this.holdStartMs = null;
      this.latchedUntilRelease = false;
      return { targetId: null, progress: 0, confirmedId: null };
    }

    if (this.latchedUntilRelease) {
      return { targetId: hoveredTargetId, progress: 1, confirmedId: null };
    }

    if (!hoveredTargetId) {
      this.activeTargetId = null;
      this.holdStartMs = null;
      return { targetId: null, progress: 0, confirmedId: null };
    }

    if (this.activeTargetId !== hoveredTargetId || this.holdStartMs === null) {
      this.activeTargetId = hoveredTargetId;
      this.holdStartMs = nowMs;
      return { targetId: hoveredTargetId, progress: 0, confirmedId: null };
    }

    const elapsed = Math.max(0, nowMs - this.holdStartMs);
    const progress = Math.min(1, elapsed / this.holdDurationMs);

    if (progress >= 1) {
      this.latchedUntilRelease = true;
      return {
        targetId: hoveredTargetId,
        progress: 1,
        confirmedId: hoveredTargetId,
      };
    }

    return {
      targetId: hoveredTargetId,
      progress,
      confirmedId: null,
    };
  }

  public reset(): void {
    this.activeTargetId = null;
    this.holdStartMs = null;
    this.latchedUntilRelease = false;
  }
}

export interface ResolutionPreset {
  width: number;
  height: number;
  frameRate: number;
  tier: 'standard' | 'low';
}

export const CAMERA_RESOLUTION_STANDARD: ResolutionPreset = {
  width: 640,
  height: 480,
  frameRate: 30,
  tier: 'standard',
};

export const CAMERA_RESOLUTION_LOW: ResolutionPreset = {
  width: 320,
  height: 240,
  frameRate: 30,
  tier: 'low',
};

/**
 * Monitors rolling frame times and recommends dropping to lower camera resolution
 * if frame rate falls below a smooth interactive threshold.
 */
export class AdaptiveFpsController {
  private readonly samples: number[] = [];
  private readonly maxSamples = 24;
  private readonly lowFpsThreshold: number;
  private hasDowngraded = false;

  constructor(lowFpsThreshold = 16) {
    this.lowFpsThreshold = lowFpsThreshold;
  }

  public recordFrameDelta(deltaMs: number): { fps: number; shouldDowngrade: boolean } {
    if (deltaMs > 0 && deltaMs < 1000) {
      this.samples.push(deltaMs);
      if (this.samples.length > this.maxSamples) {
        this.samples.shift();
      }
    }

    const avgMs =
      this.samples.length > 0
        ? this.samples.reduce((sum, v) => sum + v, 0) / this.samples.length
        : 33.3;
    const fps = avgMs > 0 ? 1000 / avgMs : 30;

    if (!this.hasDowngraded && this.samples.length >= this.maxSamples && fps < this.lowFpsThreshold) {
      this.hasDowngraded = true;
      return { fps: Math.round(fps), shouldDowngrade: true };
    }

    return { fps: Math.round(fps), shouldDowngrade: false };
  }

  public reset(): void {
    this.samples.length = 0;
    this.hasDowngraded = false;
  }
}
