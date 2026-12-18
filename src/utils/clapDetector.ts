// Copyright (c) 2026 SmartCart Owner. All rights reserved.

export type ClapEventState = 'idle' | 'first_clap' | 'deployed';

export interface ClapAnalyzerOptions {
  /** Number of sharp claps required to deploy the gesture menu (default: 2 for double-clap). */
  requiredClaps?: 1 | 2;
  /** Minimum normalized peak amplitude (0..1) for a clap transient. */
  minPeak?: number;
  /** Peak must exceed the ambient rolling RMS baseline by this multiplier. */
  spikeRatio?: number;
  /** Minimum gap (ms) between distinct claps to ignore room echo/reverb. */
  refractoryMs?: number;
  /** Maximum gap (ms) between clap 1 and clap 2 for a valid double-clap. */
  doubleClapWindowMs?: number;
  /** Cooldown (ms) after deploying so the menu cannot immediately re-trigger. */
  deployCooldownMs?: number;
  /** Minimum ratio of mid/high-band energy (0..1) when spectral info is supplied. */
  minHighBandRatio?: number;
}

export interface AudioFrameMetrics {
  /** Max absolute sample amplitude in [0, 1]. */
  peak: number;
  /** Frame RMS energy in [0, 1]. */
  rms: number;
  /** Optional fraction of spectral energy above ~1 kHz in [0, 1]. Claps are crisp & broadband. */
  highBandRatio?: number;
}

export interface ClapAnalysisResult {
  state: ClapEventState;
  clapDetected: boolean;
  deployed: boolean;
  clapCount: number;
}

/**
 * Pure on-device clap-pattern detector.
 * Distinguishes crisp hand-clap transients from steady background noise or normal speech
 * using an adaptive ambient noise floor, refractory echo guard, and double-clap timing window.
 */
export class ClapPatternAnalyzer {
  private readonly requiredClaps: 1 | 2;
  private readonly minPeak: number;
  private readonly spikeRatio: number;
  private readonly refractoryMs: number;
  private readonly doubleClapWindowMs: number;
  private readonly deployCooldownMs: number;
  private readonly minHighBandRatio: number;

  private baselineRms = 0.025;
  private lastClapMs = -10_000;
  private lastDeployMs = -10_000;
  private pendingClaps = 0;
  private firstClapMs: number | null = null;

  constructor(options: ClapAnalyzerOptions = {}) {
    this.requiredClaps = options.requiredClaps ?? 2;
    this.minPeak = options.minPeak ?? 0.24;
    this.spikeRatio = options.spikeRatio ?? 3.2;
    this.refractoryMs = options.refractoryMs ?? 150;
    this.doubleClapWindowMs = options.doubleClapWindowMs ?? 900;
    this.deployCooldownMs = options.deployCooldownMs ?? 1800;
    this.minHighBandRatio = options.minHighBandRatio ?? 0.25;
  }

  public processFrame(metrics: AudioFrameMetrics, nowMs: number): ClapAnalysisResult {
    // Expire a stale first clap if the double-clap window has passed
    if (
      this.pendingClaps > 0 &&
      this.firstClapMs !== null &&
      nowMs - this.firstClapMs > this.doubleClapWindowMs
    ) {
      this.pendingClaps = 0;
      this.firstClapMs = null;
    }

    const peak = Math.max(0, Math.min(1, Number.isFinite(metrics.peak) ? metrics.peak : 0));
    const rms = Math.max(0, Math.min(1, Number.isFinite(metrics.rms) ? metrics.rms : 0));
    const highBandOk =
      metrics.highBandRatio === undefined ? true : metrics.highBandRatio >= this.minHighBandRatio;

    const effectiveBaseline = Math.max(0.015, this.baselineRms);
    const crestFactor = rms > 0.0001 ? peak / rms : 0;
    const isSharpTransient =
      peak >= this.minPeak &&
      peak >= effectiveBaseline * this.spikeRatio &&
      crestFactor >= 1.6 &&
      highBandOk;

    // Update ambient baseline slowly only on non-clap frames so claps don't poison the floor
    if (!isSharpTransient) {
      this.baselineRms = this.baselineRms * 0.92 + rms * 0.08;
    }

    // Ignore triggers during post-deploy cooldown or echo refractory guard
    if (
      !isSharpTransient ||
      nowMs - this.lastDeployMs < this.deployCooldownMs ||
      nowMs - this.lastClapMs < this.refractoryMs
    ) {
      return {
        state: this.pendingClaps > 0 ? 'first_clap' : 'idle',
        clapDetected: false,
        deployed: false,
        clapCount: this.pendingClaps,
      };
    }

    this.lastClapMs = nowMs;

    if (this.requiredClaps === 1) {
      this.pendingClaps = 0;
      this.firstClapMs = null;
      this.lastDeployMs = nowMs;
      return {
        state: 'deployed',
        clapDetected: true,
        deployed: true,
        clapCount: 1,
      };
    }

    if (this.pendingClaps === 0) {
      this.pendingClaps = 1;
      this.firstClapMs = nowMs;
      return {
        state: 'first_clap',
        clapDetected: true,
        deployed: false,
        clapCount: 1,
      };
    }

    // Second clap within window -> deploy!
    this.pendingClaps = 0;
    this.firstClapMs = null;
    this.lastDeployMs = nowMs;
    return {
      state: 'deployed',
      clapDetected: true,
      deployed: true,
      clapCount: 2,
    };
  }

  public reset(): void {
    this.baselineRms = 0.025;
    this.lastClapMs = -10_000;
    this.lastDeployMs = -10_000;
    this.pendingClaps = 0;
    this.firstClapMs = null;
  }
}

/**
 * Extracts normalized peak, RMS, and high-frequency ratio from Web Audio analyser buffers.
 */
export function computeAudioFrameMetrics(
  timeDomainData: Uint8Array,
  frequencyData?: Uint8Array
): AudioFrameMetrics {
  let peak = 0;
  let sumSq = 0;

  for (let i = 0; i < timeDomainData.length; i++) {
    const sample = (timeDomainData[i] - 128) / 128;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    sumSq += sample * sample;
  }

  const rms = timeDomainData.length > 0 ? Math.sqrt(sumSq / timeDomainData.length) : 0;

  if (!frequencyData || frequencyData.length === 0) {
    return { peak, rms };
  }

  // Split spectrum roughly at lower 18% (low rumble/hum) vs upper 82% (clap transient)
  const splitIdx = Math.max(1, Math.floor(frequencyData.length * 0.18));
  let totalEnergy = 0;
  let highEnergy = 0;
  for (let i = 0; i < frequencyData.length; i++) {
    const val = frequencyData[i];
    totalEnergy += val;
    if (i >= splitIdx) highEnergy += val;
  }

  const highBandRatio = totalEnergy > 0 ? highEnergy / totalEnergy : 0;
  return { peak, rms, highBandRatio };
}

export interface ClapMicCallbacks {
  onFirstClap?: () => void;
  onDeploy: () => void;
  onError?: (code: 'denied' | 'no_mic' | 'unsupported' | 'unknown') => void;
}

/**
 * Live browser microphone controller for on-device clap-to-deploy listening.
 * Never records, stores, or transmits any audio data.
 */
export class ClapMicController {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;
  private isRunning = false;
  private readonly analyzer: ClapPatternAnalyzer;

  constructor(options?: ClapAnalyzerOptions) {
    this.analyzer = new ClapPatternAnalyzer(options);
  }

  public async start(callbacks: ClapMicCallbacks): Promise<boolean> {
    this.stop();

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      callbacks.onError?.('unsupported');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
        },
        video: false,
      });

      const AudioCtxCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) {
        stream.getTracks().forEach((track) => track.stop());
        callbacks.onError?.('unsupported');
        return false;
      }

      const audioCtx = new AudioCtxCtor();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => undefined);
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.15;
      source.connect(analyser);

      this.stream = stream;
      this.audioCtx = audioCtx;
      this.analyser = analyser;
      this.analyzer.reset();
      this.isRunning = true;

      const timeData = new Uint8Array(analyser.fftSize);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!this.isRunning || !this.analyser) return;
        this.analyser.getByteTimeDomainData(timeData);
        this.analyser.getByteFrequencyData(freqData);
        const metrics = computeAudioFrameMetrics(timeData, freqData);
        const result = this.analyzer.processFrame(metrics, performance.now());
        if (result.deployed) {
          callbacks.onDeploy();
        } else if (result.clapDetected && result.state === 'first_clap') {
          callbacks.onFirstClap?.();
        }
        this.rafId = window.requestAnimationFrame(tick);
      };

      this.rafId = window.requestAnimationFrame(tick);
      return true;
    } catch (err: unknown) {
      this.stop();
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        callbacks.onError?.('denied');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        callbacks.onError?.('no_mic');
      } else {
        callbacks.onError?.('unknown');
      }
      return false;
    }
  }

  public stop(): void {
    this.isRunning = false;
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track stop errors
        }
      });
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    this.analyser = null;
    this.analyzer.reset();
  }

  public get active(): boolean {
    return this.isRunning;
  }
}
