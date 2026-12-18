// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  X,
  Camera,
  CameraOff,
  ScanLine,
  ShoppingBag,
  ListChecks,
  Tag,
  Gift,
  ReceiptText,
  ShieldCheck,
  Package,
  BarChart3,
  Building2,
  Users,
  AlertTriangle,
  Activity,
  FileText,
  Settings,
  LogOut,
  Hand,
} from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { usePrefersReducedMotion } from '../hooks/useAnalyticsMotion';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  GestureMenuIconKey,
  GestureMenuItem,
  CameraErrorCode,
  classifyCameraError,
} from '../utils/gestureMenuConfig';
import {
  AdaptiveFpsController,
  CAMERA_RESOLUTION_LOW,
  CAMERA_RESOLUTION_STANDARD,
  CursorSmoother,
  HAND_CONNECTIONS,
  LANDMARK_INDEX_TIP,
  LANDMARK_THUMB_TIP,
  NormalizedPoint,
  PinchHoldTracker,
  ResolutionPreset,
  evaluatePinch,
} from '../utils/gestureMath';

interface GestureMenuOverlayProps {
  isOpen: boolean;
  items: GestureMenuItem[];
  deployedByClap?: boolean;
  onSelectItem: (item: GestureMenuItem) => void;
  onClose: () => void;
}

type OverlayPhase = 'loading' | 'active' | 'error';

const HOLD_CONFIRM_MS = 420;
const MEDIAPIPE_WASM_PATH = '/mediapipe/wasm';
const MEDIAPIPE_MODEL_PATH = '/mediapipe/hand_landmarker.task';

function renderMenuIcon(icon: GestureMenuIconKey) {
  const cls = 'w-5 h-5 shrink-0';
  switch (icon) {
    case 'scan':
      return <ScanLine className={cls} aria-hidden="true" />;
    case 'cart':
      return <ShoppingBag className={cls} aria-hidden="true" />;
    case 'lists':
      return <ListChecks className={cls} aria-hidden="true" />;
    case 'price_check':
    case 'promotions':
      return <Tag className={cls} aria-hidden="true" />;
    case 'rewards':
      return <Gift className={cls} aria-hidden="true" />;
    case 'history':
      return <ReceiptText className={cls} aria-hidden="true" />;
    case 'till':
      return <ShieldCheck className={cls} aria-hidden="true" />;
    case 'stock':
    case 'catalogue':
      return <Package className={cls} aria-hidden="true" />;
    case 'reports':
    case 'metrics':
    case 'analytics':
      return <BarChart3 className={cls} aria-hidden="true" />;
    case 'branches':
    case 'supermarkets':
      return <Building2 className={cls} aria-hidden="true" />;
    case 'staff':
    case 'users':
      return <Users className={cls} aria-hidden="true" />;
    case 'issues':
      return <AlertTriangle className={cls} aria-hidden="true" />;
    case 'health':
      return <Activity className={cls} aria-hidden="true" />;
    case 'audit':
      return <FileText className={cls} aria-hidden="true" />;
    case 'settings':
      return <Settings className={cls} aria-hidden="true" />;
    case 'exit':
      return <LogOut className={cls} aria-hidden="true" />;
  }
}

export const GestureMenuOverlay: React.FC<GestureMenuOverlayProps> = ({
  isOpen,
  items,
  deployedByClap = false,
  onSelectItem,
  onClose,
}) => {
  const { t } = useTranslation();
  const reducedMotion = usePrefersReducedMotion();
  useBodyScrollLock(isOpen);

  const [phase, setPhase] = useState<OverlayPhase>('loading');
  const [errorCode, setErrorCode] = useState<CameraErrorCode | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [handDetected, setHandDetected] = useState(false);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const [isPinching, setIsPinching] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const [resolutionTier, setResolutionTier] = useState<'standard' | 'low'>('standard');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<{
    detectForVideo: (
      video: HTMLVideoElement,
      timestampMs: number
    ) => { landmarks?: NormalizedPoint[][] };
    close?: () => void;
  } | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const lastFrameTsRef = useRef<number>(0);
  const wasPinchingRef = useRef<boolean>(false);
  const isClosingRef = useRef<boolean>(false);
  const smootherRef = useRef<CursorSmoother>(new CursorSmoother({ alpha: 0.34, deadzone: 0.0025, mirrorX: true }));
  const holdTrackerRef = useRef<PinchHoldTracker>(new PinchHoldTracker(HOLD_CONFIRM_MS));
  const fpsControllerRef = useRef<AdaptiveFpsController>(new AdaptiveFpsController(16));

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onSelectRef = useRef(onSelectItem);
  onSelectRef.current = onSelectItem;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const stopCameraAndLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      } catch {
        // ignore video detach errors
      }
    }
    setCameraActive(false);
    setHandDetected(false);
    setHoveredItemId(null);
    setIsPinching(false);
    setHoldProgress(0);
    wasPinchingRef.current = false;
    smootherRef.current.reset();
    holdTrackerRef.current.reset();
    fpsControllerRef.current.reset();
  }, []);

  const handleClose = useCallback(() => {
    isClosingRef.current = true;
    stopCameraAndLoop();
    onCloseRef.current();
  }, [stopCameraAndLoop]);

  // Keyboard shortcuts: Esc or Q closes immediately
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  // Stop camera immediately if the browser tab is hidden
  useEffect(() => {
    if (!isOpen) return;
    const handleVisibility = () => {
      if (document.hidden) {
        handleClose();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isOpen, handleClose]);

  const startCameraStream = useCallback(async (preset: ResolutionPreset): Promise<MediaStream> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const err = new Error('MediaDevices unsupported');
      err.name = 'UnsupportedBrowser';
      throw err;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: preset.width },
        height: { ideal: preset.height },
        frameRate: { ideal: preset.frameRate, max: 30 },
      },
      audio: false,
    });
    return stream;
  }, []);

  // Main lifecycle: lazy-load MediaPipe HandLandmarker + open webcam + run tracking loop
  useEffect(() => {
    if (!isOpen) {
      stopCameraAndLoop();
      return;
    }

    let cancelled = false;
    isClosingRef.current = false;
    setPhase('loading');
    setErrorCode(null);
    setResolutionTier('standard');

    const hitTestMenuButton = (screenX: number, screenY: number): string | null => {
      for (const item of itemsRef.current) {
        const el = buttonRefs.current[item.id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (
          screenX >= rect.left &&
          screenX <= rect.right &&
          screenY >= rect.top &&
          screenY <= rect.bottom
        ) {
          return item.id;
        }
      }
      return null;
    };

    const drawHudCanvas = (
      landmarks: NormalizedPoint[] | null,
      cursorNorm: NormalizedPoint | null,
      pinching: boolean,
      confirmProgress: number
    ) => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width <= 0 || height <= 0) return;

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);

      if (!landmarks || landmarks.length === 0) return;

      // Map normalized video landmarks onto mirrored full-bleed cover coordinates
      const video = videoRef.current;
      let scale = 1;
      let offsetX = 0;
      let offsetY = 0;
      if (video && video.videoWidth > 0 && video.videoHeight > 0) {
        scale = Math.max(width / video.videoWidth, height / video.videoHeight);
        const drawW = video.videoWidth * scale;
        const drawH = video.videoHeight * scale;
        offsetX = (width - drawW) / 2;
        offsetY = (height - drawH) / 2;
      }

      const toCanvasPoint = (pt: NormalizedPoint) => {
        if (video && video.videoWidth > 0 && video.videoHeight > 0) {
          return {
            x: offsetX + (1 - pt.x) * video.videoWidth * scale,
            y: offsetY + pt.y * video.videoHeight * scale,
          };
        }
        return { x: (1 - pt.x) * width, y: pt.y * height };
      };

      // Draw hand skeleton lines
      ctx.save();
      ctx.strokeStyle = pinching ? 'rgba(52, 211, 153, 0.92)' : 'rgba(45, 212, 191, 0.78)';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
        const a = landmarks[startIdx];
        const b = landmarks[endIdx];
        if (!a || !b) continue;
        const pa = toCanvasPoint(a);
        const pb = toCanvasPoint(b);
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();

      // Draw 21 joint dots
      for (let i = 0; i < landmarks.length; i++) {
        const pt = toCanvasPoint(landmarks[i]);
        const isKeyTip = i === LANDMARK_INDEX_TIP || i === LANDMARK_THUMB_TIP;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isKeyTip ? 6 : 3.8, 0, Math.PI * 2);
        ctx.fillStyle = isKeyTip
          ? pinching
            ? '#34d399'
            : '#5eead4'
          : '#f8fafc';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#042f2e';
        ctx.stroke();
      }

      // Draw glowing cursor at smoothed index fingertip + hold-to-confirm progress ring
      if (cursorNorm) {
        const cx = cursorNorm.x * width;
        const cy = cursorNorm.y * height;

        // Soft holographic halo
        const grad = ctx.createRadialGradient(cx, cy, 3, cx, cy, pinching ? 34 : 26);
        grad.addColorStop(0, pinching ? 'rgba(52, 211, 153, 0.9)' : 'rgba(45, 212, 191, 0.85)');
        grad.addColorStop(0.55, pinching ? 'rgba(16, 185, 129, 0.35)' : 'rgba(20, 184, 166, 0.28)');
        grad.addColorStop(1, 'rgba(20, 184, 166, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, pinching ? 34 : 26, 0, Math.PI * 2);
        ctx.fill();

        // Crisp center cursor dot
        ctx.beginPath();
        ctx.arc(cx, cy, pinching ? 8 : 6.5, 0, Math.PI * 2);
        ctx.fillStyle = pinching ? '#34d399' : '#f0fdfa';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#064e3b';
        ctx.stroke();

        // Hold-to-confirm ring
        if (confirmProgress > 0) {
          ctx.beginPath();
          ctx.arc(cx, cy, 24, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
          ctx.lineWidth = 4;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(
            cx,
            cy,
            24,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * Math.min(1, confirmProgress)
          );
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 4.5;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    const downgradeCameraResolution = async () => {
      if (cancelled || isClosingRef.current) return;
      try {
        const nextStream = await startCameraStream(CAMERA_RESOLUTION_LOW);
        if (cancelled || isClosingRef.current) {
          nextStream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        const prev = streamRef.current;
        streamRef.current = nextStream;
        if (videoRef.current) {
          videoRef.current.srcObject = nextStream;
          await videoRef.current.play().catch(() => undefined);
        }
        prev?.getTracks().forEach((tr) => tr.stop());
        setResolutionTier('low');
      } catch {
        // Keep current stream if fallback fails
      }
    };

    const boot = async () => {
      try {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
          setErrorCode('unsupported');
          setPhase('error');
          return;
        }

        // Start camera stream and lazy-load MediaPipe HandLandmarker in parallel
        const [stream, visionModule] = await Promise.all([
          startCameraStream(CAMERA_RESOLUTION_STANDARD),
          import('@mediapipe/tasks-vision'),
        ]);

        if (cancelled || isClosingRef.current) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }

        streamRef.current = stream;
        setCameraActive(true);

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }

        // Load WASM + model strictly from the app's own local build (no CDN!)
        if (!landmarkerRef.current) {
          const filesetResolver = await visionModule.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);
          try {
            landmarkerRef.current = await visionModule.HandLandmarker.createFromOptions(filesetResolver, {
              baseOptions: {
                modelAssetPath: MEDIAPIPE_MODEL_PATH,
                delegate: 'GPU',
              },
              runningMode: 'VIDEO',
              numHands: 1,
              minHandDetectionConfidence: 0.55,
              minHandPresenceConfidence: 0.55,
              minTrackingConfidence: 0.55,
            });
          } catch {
            // Fallback gracefully to CPU delegate on devices without WebGL2 GPU delegate
            landmarkerRef.current = await visionModule.HandLandmarker.createFromOptions(filesetResolver, {
              baseOptions: {
                modelAssetPath: MEDIAPIPE_MODEL_PATH,
                delegate: 'CPU',
              },
              runningMode: 'VIDEO',
              numHands: 1,
              minHandDetectionConfidence: 0.55,
              minHandPresenceConfidence: 0.55,
              minTrackingConfidence: 0.55,
            });
          }
        }

        if (cancelled || isClosingRef.current) {
          stopCameraAndLoop();
          return;
        }

        setPhase('active');
        lastVideoTimeRef.current = -1;
        lastFrameTsRef.current = performance.now();

        const loop = (nowMs: number) => {
          if (cancelled || isClosingRef.current) return;

          const videoEl = videoRef.current;
          const landmarker = landmarkerRef.current;
          const containerEl = containerRef.current;

          if (
            videoEl &&
            landmarker &&
            containerEl &&
            videoEl.readyState >= 2 &&
            videoEl.currentTime !== lastVideoTimeRef.current
          ) {
            const deltaMs = nowMs - lastFrameTsRef.current;
            lastFrameTsRef.current = nowMs;
            lastVideoTimeRef.current = videoEl.currentTime;

            const fpsStatus = fpsControllerRef.current.recordFrameDelta(deltaMs);
            if (fpsStatus.shouldDowngrade) {
              void downgradeCameraResolution();
            }

            let primaryHand: NormalizedPoint[] | null = null;
            try {
              const detection = landmarker.detectForVideo(videoEl, nowMs);
              if (detection.landmarks && detection.landmarks.length > 0) {
                primaryHand = detection.landmarks[0];
              }
            } catch {
              primaryHand = null;
            }

            if (primaryHand && primaryHand.length > LANDMARK_INDEX_TIP) {
              setHandDetected(true);
              const indexTip = primaryHand[LANDMARK_INDEX_TIP];
              const smoothed = smootherRef.current.update(indexTip);
              const pinchEval = evaluatePinch(primaryHand, wasPinchingRef.current);
              wasPinchingRef.current = pinchEval.isPinching;
              setIsPinching(pinchEval.isPinching);

              const containerRect = containerEl.getBoundingClientRect();
              const screenX = containerRect.left + smoothed.x * containerRect.width;
              const screenY = containerRect.top + smoothed.y * containerRect.height;
              const hoveredId = hitTestMenuButton(screenX, screenY);
              setHoveredItemId(hoveredId);

              const holdState = holdTrackerRef.current.update(
                hoveredId,
                pinchEval.isPinching,
                nowMs
              );
              setHoldProgress(holdState.progress);

              drawHudCanvas(primaryHand, smoothed, pinchEval.isPinching, holdState.progress);

              if (holdState.confirmedId) {
                const chosen = itemsRef.current.find((it) => it.id === holdState.confirmedId);
                if (chosen) {
                  isClosingRef.current = true;
                  stopCameraAndLoop();
                  if (chosen.kind === 'exit') {
                    onCloseRef.current();
                  } else {
                    onSelectRef.current(chosen);
                  }
                  return;
                }
              }
            } else {
              setHandDetected(false);
              setHoveredItemId(null);
              setIsPinching(false);
              setHoldProgress(0);
              wasPinchingRef.current = false;
              smootherRef.current.reset();
              holdTrackerRef.current.reset();
              drawHudCanvas(null, null, false, 0);
            }
          }

          rafRef.current = window.requestAnimationFrame(loop);
        };

        rafRef.current = window.requestAnimationFrame(loop);
      } catch (err: unknown) {
        if (cancelled) return;
        stopCameraAndLoop();
        const code =
          err instanceof Error && err.name === 'UnsupportedBrowser'
            ? 'unsupported'
            : classifyCameraError(err);
        setErrorCode(code === 'unknown' ? 'model_failed' : code);
        setPhase('error');
      }
    };

    void boot();

    return () => {
      cancelled = true;
      stopCameraAndLoop();
    };
  }, [isOpen, startCameraStream, stopCameraAndLoop]);

  // Dispose MediaPipe instance on full component unmount
  useEffect(() => {
    return () => {
      try {
        landmarkerRef.current?.close?.();
      } catch {
        // ignore close errors
      }
      landmarkerRef.current = null;
    };
  }, []);

  if (!isOpen) return null;

  const hoveredItem = hoveredItemId ? items.find((it) => it.id === hoveredItemId) || null : null;

  const statusLineText = hoveredItem
    ? `${t.gestureStatusSelectedPrefix} ${hoveredItem.label.toUpperCase()}`
    : handDetected
    ? t.gestureStatusPointAndPinch
    : t.gestureStatusShowHand;

  const errorMessage =
    errorCode === 'denied'
      ? t.gestureErrDenied
      : errorCode === 'no_camera'
      ? t.gestureErrNoCamera
      : errorCode === 'unsupported'
      ? t.gestureErrUnsupported
      : errorCode === 'in_use'
      ? t.gestureErrInUse
      : t.gestureErrGeneric;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.gestureOverlayTitle}
      className="fixed inset-0 z-50 bg-[#04101d] text-slate-50 overflow-hidden select-none flex flex-col"
    >
      {/* Subtle Navy/Teal ICT Circuit Backdrop (removed/static when prefers-reduced-motion) */}
      {!reducedMotion && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-0 opacity-25 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, rgba(20, 184, 166, 0.25), transparent 48%), radial-gradient(circle at 80% 75%, rgba(14, 116, 144, 0.28), transparent 52%)',
          }}
        >
          <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="smartcart-ict-circuit" width="96" height="96" patternUnits="userSpaceOnUse">
                <path
                  d="M0 48 H32 L44 36 H72 M48 0 V24 L60 36 M24 96 V68 L36 56 H96"
                  fill="none"
                  stroke="#14b8a6"
                  strokeWidth="1"
                  strokeOpacity="0.45"
                />
                <circle cx="32" cy="48" r="2.5" fill="#2dd4bf" fillOpacity="0.65" />
                <circle cx="72" cy="36" r="2.5" fill="#2dd4bf" fillOpacity="0.65" />
                <circle cx="24" cy="68" r="2.5" fill="#38bdf8" fillOpacity="0.55" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#smartcart-ict-circuit)" />
          </svg>
        </div>
      )}

      {/* Mirrored Live Webcam Video Layer */}
      <video
        ref={videoRef}
        playsInline
        muted
        aria-hidden="true"
        className="absolute inset-0 z-0 w-full h-full object-cover opacity-55 pointer-events-none"
        style={{ transform: 'scaleX(-1)' }}
      />

      {/* Holographic Navy/Teal Scrim for WCAG AA contrast across all lighting conditions */}
      <div
        aria-hidden="true"
        className="absolute inset-0 z-10 pointer-events-none bg-gradient-to-r from-[#04101d]/92 via-[#06182c]/72 to-[#04101d]/55"
      />

      {/* Hand Skeleton & Fingertip Cursor Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 z-30 pointer-events-none w-full h-full"
      />

      {/* Top Status & Camera-On HUD Bar */}
      <div className="relative z-40 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-[#04101d]/90 border-b border-teal-500/35">
        <div className="flex items-center gap-3 min-w-0">
          {cameraActive ? (
            <div
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-950/90 border border-emerald-400/60 text-emerald-200 text-xs font-bold shrink-0"
              role="status"
            >
              <span
                className={`w-2.5 h-2.5 rounded-full bg-emerald-400 ${
                  reducedMotion ? '' : 'animate-pulse'
                }`}
                aria-hidden="true"
              />
              <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.gestureCameraOnLabel}</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 text-xs font-semibold shrink-0">
              <CameraOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.gestureCameraOffLabel}</span>
            </div>
          )}

          {deployedByClap && (
            <span className="hidden md:inline text-xs font-medium text-teal-200 truncate">
              {t.gestureDeployedByClapBadge}
            </span>
          )}
        </div>

        {/* Center Status Line */}
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-1.5 rounded-xl bg-[#082038] border border-teal-400/50 text-center max-w-md truncate"
        >
          <span className="text-xs sm:text-sm font-bold tracking-wide text-white font-mono">
            {statusLineText}
          </span>
        </div>

        {/* Close Button */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden lg:inline text-[11px] text-slate-300 font-mono">
            {resolutionTier === 'low' ? '320×240' : '640×480'} · Q / Esc
          </span>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t.closeLabel}
            className="flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-teal-400/50 text-white text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            <span>{t.closeLabel}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area: Vertical Hologram Menu or Loading / Fallback */}
      <div className="relative z-40 flex-1 flex flex-col md:flex-row items-stretch justify-between px-4 sm:px-8 py-5 gap-6 overflow-y-auto">
        {phase === 'error' ? (
          <div className="m-auto w-full max-w-md rounded-3xl bg-[#071a2f]/95 border border-teal-500/40 p-6 shadow-2xl space-y-4 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center">
              <CameraOff className="w-6 h-6 text-amber-300" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-bold text-white">{t.gestureFallbackTitle}</h2>
            <p className="text-sm text-slate-200 leading-relaxed">{errorMessage}</p>
            <p className="text-xs text-slate-300">{t.gestureFallbackHint}</p>
            <button
              type="button"
              onClick={handleClose}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {t.gestureFallbackButton}
            </button>
          </div>
        ) : (
          <>
            {/* Vertical Role-Scoped Menu */}
            <nav
              aria-label={t.gestureOverlayTitle}
              className="w-full max-w-xs sm:max-w-sm flex flex-col justify-center gap-2.5 my-auto"
            >
              {items.map((item) => {
                const isHovered = hoveredItemId === item.id;
                const showHoldBar = isHovered && isPinching && holdProgress > 0;
                const isExit = item.kind === 'exit';

                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      buttonRefs.current[item.id] = el;
                    }}
                    type="button"
                    onClick={() => {
                      if (isExit) {
                        handleClose();
                      } else {
                        isClosingRef.current = true;
                        stopCameraAndLoop();
                        onSelectItem(item);
                      }
                    }}
                    className={`relative overflow-hidden w-full min-h-[54px] px-4 py-3 rounded-2xl border-2 text-left flex items-center justify-between gap-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      isHovered
                        ? 'bg-[#0b3536]/95 border-emerald-400 ring-2 ring-emerald-400/70 text-white shadow-lg shadow-emerald-500/20'
                        : isExit
                        ? 'bg-[#091c30]/90 border-slate-500/70 hover:border-emerald-400 text-slate-100'
                        : 'bg-[#071b30]/90 border-teal-500/45 hover:border-emerald-400 text-slate-50'
                    }`}
                  >
                    {/* Hold-to-confirm progress sweep */}
                    {showHoldBar && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 bg-emerald-500/30 pointer-events-none"
                        style={{ width: `${Math.round(holdProgress * 100)}%` }}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isHovered
                            ? 'bg-emerald-400 text-slate-950'
                            : 'bg-teal-500/20 text-teal-200 border border-teal-400/35'
                        }`}
                      >
                        {renderMenuIcon(item.icon)}
                      </span>
                      <span className="text-sm sm:text-base font-bold tracking-tight truncate">
                        {item.label}
                      </span>
                    </span>
                    <span className="relative z-10 text-xs font-semibold text-teal-200 shrink-0">
                      {isHovered
                        ? isPinching
                          ? `${Math.round(holdProgress * 100)}%`
                          : t.gesturePinchToSelectShort
                        : ''}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right-Side Guidance Card (compact, non-obstructive) */}
            <div className="hidden md:flex flex-col justify-end items-end flex-1 pointer-events-none pb-2">
              <div className="max-w-xs rounded-2xl bg-[#06182c]/90 border border-teal-500/35 px-4 py-3.5 text-slate-100 space-y-1.5 pointer-events-auto">
                <div className="flex items-center gap-2 text-xs font-bold text-teal-200">
                  <Hand className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{phase === 'loading' ? t.gestureLoadingModel : t.gestureHowToUseTitle}</span>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">
                  {phase === 'loading' ? t.gestureLoadingDesc : t.gestureHowToUseDesc}
                </p>
                <p className="text-[11px] text-slate-300">{t.gestureOnDevicePrivacyFooter}</p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
