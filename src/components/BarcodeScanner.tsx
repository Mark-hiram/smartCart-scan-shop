// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useRef, useEffect, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, Flashlight, FlashlightOff, Search, AlertCircle, CheckCircle2, RotateCw } from 'lucide-react';
import { validateBarcode } from '../utils/barcode';
import { useTranslation } from '../utils/i18n';

interface BarcodeScannerProps {
  onScan: (barcode: string) => void;
  isPriceCheckMode?: boolean;
  onTogglePriceCheckMode?: () => void;
  onOpenManualInput?: () => void;
  sampleBarcodes?: { name: string; barcode: string; price: number }[];
}

export const BarcodeScanner: React.FC<BarcodeScannerProps> = ({
  onScan,
  isPriceCheckMode = false,
  onTogglePriceCheckMode,
  onOpenManualInput,
  sampleBarcodes = [],
}) => {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const resetScanTimerRef = useRef<number | null>(null);
  const detectorRef = useRef<any>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastQrScanTsRef = useRef<number>(0);

  const [hasCamera, setHasCamera] = useState<boolean | null>(null);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [lastScanned, setLastScanned] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanningActive] = useState(true);
  const [focusState, setFocusState] = useState<'scanning' | 'locking' | 'locked'>('scanning');
  const [focusPulseKey, setFocusPulseKey] = useState(0);

  // Play audio beep upon successful barcode detection
  const playBeep = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1200, audioCtx.currentTime); // 1.2 kHz supermarket till beep
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.12);
    } catch {
      // AudioContext not allowed or muted
    }
  };

  const handleBarcodeDetected = (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;
    if (lastScanned === trimmed) return; // debounce same code in rapid succession

    if (focusTimerRef.current) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (resetScanTimerRef.current) {
      window.clearTimeout(resetScanTimerRef.current);
    }

    setFocusState('locked');
    setFocusPulseKey((k) => k + 1);
    setLastScanned(trimmed);
    playBeep();
    onScan(trimmed);

    // Reset last scanned after 2.5 seconds to allow rescanning the same item
    resetScanTimerRef.current = window.setTimeout(() => {
      setLastScanned(null);
      setFocusState('scanning');
      resetScanTimerRef.current = null;
    }, 2500);
  };

  // Trigger smooth optical focus lock on viewport tap
  const handleTapToFocus = async () => {
    if (!hasCamera || lastScanned) return;
    if (focusTimerRef.current) {
      window.clearTimeout(focusTimerRef.current);
    }
    setFocusState('locking');
    setFocusPulseKey((k) => k + 1);

    const track = streamRef.current?.getVideoTracks()[0];
    if (track && track.getCapabilities) {
      try {
        const caps = track.getCapabilities() as any;
        if (Array.isArray(caps?.focusMode) && caps.focusMode.includes('single-shot')) {
          await (track as any).applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
        } else if (Array.isArray(caps?.focusMode) && caps.focusMode.includes('continuous')) {
          await (track as any).applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
        }
      } catch {
        // Ignore unsupported camera focus constraint
      }
    }

    focusTimerRef.current = window.setTimeout(() => {
      setFocusState('locked');
      focusTimerRef.current = window.setTimeout(() => {
        setFocusState('scanning');
        focusTimerRef.current = null;
      }, 650);
    }, 280);
  };

  // Start camera stream with low-end Android fallback and explicit error classification
  const startCamera = async () => {
    setCameraError(null);
    try {
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        setHasCamera(false);
        setCameraError(
          'Camera scanning requires a secure HTTPS connection. Please open Smart Cart over HTTPS or enter the barcode manually below.'
        );
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setHasCamera(false);
        setCameraError(
          'Camera scanning is not supported in this browser. You can type the barcode manually below.'
        );
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (primaryErr: any) {
        // Low-end Android devices may reject 720p or ideal facingMode; retry with modest constraints
        if (
          primaryErr?.name === 'OverconstrainedError' ||
          primaryErr?.name === 'ConstraintNotSatisfiedError'
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: 'environment',
              width: { ideal: 640 },
              height: { ideal: 480 },
            },
            audio: false,
          });
        } else {
          throw primaryErr;
        }
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setHasCamera(true);

      // Check camera capabilities (torch + continuous autofocus)
      const track = stream.getVideoTracks()[0];
      const capabilities = (track.getCapabilities ? track.getCapabilities() : {}) as any;
      if (capabilities && capabilities.torch) {
        setTorchSupported(true);
      }
      if (Array.isArray(capabilities?.focusMode) && capabilities.focusMode.includes('continuous')) {
        try {
          await (track as any).applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
        } catch {
          // Ignore unsupported continuous focus constraint
        }
      }
    } catch (err: any) {
      console.warn('Camera access issue:', err);
      setHasCamera(false);
      const errName = String(err?.name || '');
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setCameraError(
          'Camera permission was denied. Please allow camera access in browser settings or type the barcode manually below.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError(
          'No camera was detected on this device. You can type the barcode manually below.'
        );
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError(
          'Your camera is currently in use by another app. Close other camera apps and tap Retry, or type the barcode below.'
        );
      } else if (errName === 'SecurityError') {
        setCameraError(
          'Camera access is blocked in this context. Open Smart Cart over HTTPS or type the barcode manually below.'
        );
      } else {
        setCameraError('Unable to start camera preview. You can enter or tap barcodes below.');
      }
    }
  };

  // Toggle flashlight / torch
  const toggleTorch = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!streamRef.current) return;
    const track = streamRef.current.getVideoTracks()[0];
    if (track && torchSupported) {
      try {
        const next = !torchEnabled;
        await (track as any).applyConstraints({
          advanced: [{ torch: next }],
        });
        setTorchEnabled(next);
      } catch (err) {
        console.warn('Failed to toggle torch:', err);
      }
    }
  };

  useEffect(() => {
    startCamera();

    return () => {
      if (focusTimerRef.current) {
        window.clearTimeout(focusTimerRef.current);
      }
      if (resetScanTimerRef.current) {
        window.clearTimeout(resetScanTimerRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Continuous frame barcode/QR detection loop (BarcodeDetector + jsQR cross-browser fallback)
  useEffect(() => {
    let animationFrameId: number;
    let isDetecting = false;

    const tryJsQrFallback = (video: HTMLVideoElement): string | null => {
      const now = performance.now();
      if (now - lastQrScanTsRef.current < 120) return null;
      lastQrScanTsRef.current = now;

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return null;

      const maxDim = 480;
      const scale = vw > maxDim ? maxDim / vw : 1;
      const w = Math.max(1, Math.round(vw * scale));
      const h = Math.max(1, Math.round(vh * scale));

      if (!qrCanvasRef.current) {
        qrCanvasRef.current = document.createElement('canvas');
      }
      const canvas = qrCanvasRef.current;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const qr = jsQR(imageData.data, w, h, { inversionAttempts: 'dontInvert' });
      return qr?.data ? qr.data : null;
    };

    const checkFrame = async () => {
      if (
        !isDetecting &&
        isScanningActive &&
        !lastScanned &&
        videoRef.current &&
        videoRef.current.readyState === videoRef.current.HAVE_ENOUGH_DATA
      ) {
        isDetecting = true;
        try {
          let detectedValue: string | null = null;
          if ('BarcodeDetector' in window) {
            if (!detectorRef.current) {
              detectorRef.current = new (window as any).BarcodeDetector({
                formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'],
              });
            }
            const barcodes = await detectorRef.current.detect(videoRef.current);
            if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
              detectedValue = barcodes[0].rawValue;
            }
          }
          if (!detectedValue) {
            detectedValue = tryJsQrFallback(videoRef.current);
          }
          if (detectedValue) {
            handleBarcodeDetected(detectedValue);
          }
        } catch {
          // Frame detection transient error
        } finally {
          isDetecting = false;
        }
      }

      animationFrameId = requestAnimationFrame(checkFrame);
    };

    if (hasCamera) {
      animationFrameId = requestAnimationFrame(checkFrame);
    }

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [hasCamera, isScanningActive, lastScanned]);

  const isLocked = focusState === 'locked';
  const isLocking = focusState === 'locking';

  const cornerBorderColor = isPriceCheckMode
    ? isLocked
      ? 'border-amber-300'
      : 'border-amber-400'
    : isLocked
    ? 'border-emerald-300'
    : 'border-emerald-400';

  const reticleFrameColor = isPriceCheckMode
    ? isLocked
      ? 'border-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.45),0_0_0_9999px_rgba(0,0,0,0.52)]'
      : 'border-amber-400/75 shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]'
    : isLocked
    ? 'border-emerald-300 shadow-[0_0_24px_rgba(52,211,153,0.45),0_0_0_9999px_rgba(0,0,0,0.52)]'
    : 'border-emerald-400/75 shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]';

  const cornerPulseClass =
    focusState === 'scanning' ? 'animate-reticle-corner-pulse motion-reduce:animate-none' : '';

  const cornerOffsetClass = isLocked
    ? 'translate-x-1 translate-y-1'
    : isLocking
    ? 'translate-x-0.5 translate-y-0.5'
    : '';

  return (
    <div className="flex flex-col items-center w-full max-w-md mx-auto">
      {/* Mode Switcher Banner: Add to Cart vs Price Check Mode */}
      <div className="w-full mb-3 flex items-center justify-between p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
        <button
          onClick={() => isPriceCheckMode && onTogglePriceCheckMode?.()}
          className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
            !isPriceCheckMode
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
          }`}
        >
          {t.addToCart}
        </button>
        <button
          onClick={() => !isPriceCheckMode && onTogglePriceCheckMode?.()}
          className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
            isPriceCheckMode
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
          }`}
        >
          {t.priceCheckMode}
        </button>
      </div>

      {/* Camera Viewport Container (tap to refocus reticle) */}
      <div
        onClick={() => void handleTapToFocus()}
        className="relative w-full aspect-4/3 rounded-2xl overflow-hidden bg-slate-950 shadow-md border border-slate-200 dark:border-slate-800 flex items-center justify-center cursor-pointer"
      >
        {/* Video Element */}
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-full object-cover ${hasCamera ? 'block' : 'hidden'}`}
        />

        {/* Viewport Overlay & Reticle */}
        {hasCamera && (
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            {/* Darkened mask around target reticle with smooth focus lock contraction */}
            <div
              data-testid="scanner-reticle"
              data-focus-state={focusState}
              className={`relative w-64 h-36 border-2 rounded-xl flex items-center justify-center transition-all duration-300 ease-out motion-reduce:transition-none ${reticleFrameColor} ${
                isLocked ? 'scale-[0.94]' : isLocking ? 'scale-[0.97]' : 'scale-100'
              }`}
            >
              {/* Focus lock ripple ring */}
              {focusPulseKey > 0 && (
                <div
                  key={focusPulseKey}
                  aria-hidden="true"
                  className={`absolute inset-1 rounded-lg border-2 ${
                    isPriceCheckMode ? 'border-amber-300/80' : 'border-emerald-300/80'
                  } animate-reticle-focus-ring motion-reduce:hidden`}
                />
              )}

              {/* Pulsing Corner Brackets */}
              <div
                aria-hidden="true"
                className={`absolute -top-1 -left-1 w-5 h-5 border-t-4 border-l-4 rounded-tl-sm transition-transform duration-300 ease-out motion-reduce:transition-none ${cornerBorderColor} ${cornerPulseClass} ${cornerOffsetClass}`}
              />
              <div
                aria-hidden="true"
                className={`absolute -top-1 -right-1 w-5 h-5 border-t-4 border-r-4 rounded-tr-sm transition-transform duration-300 ease-out motion-reduce:transition-none ${cornerBorderColor} ${cornerPulseClass} ${
                  isLocked ? '-translate-x-1 translate-y-1' : isLocking ? '-translate-x-0.5 translate-y-0.5' : ''
                }`}
              />
              <div
                aria-hidden="true"
                className={`absolute -bottom-1 -left-1 w-5 h-5 border-b-4 border-l-4 rounded-bl-sm transition-transform duration-300 ease-out motion-reduce:transition-none ${cornerBorderColor} ${cornerPulseClass} ${
                  isLocked ? 'translate-x-1 -translate-y-1' : isLocking ? 'translate-x-0.5 -translate-y-0.5' : ''
                }`}
              />
              <div
                aria-hidden="true"
                className={`absolute -bottom-1 -right-1 w-5 h-5 border-b-4 border-r-4 rounded-br-sm transition-transform duration-300 ease-out motion-reduce:transition-none ${cornerBorderColor} ${cornerPulseClass} ${
                  isLocked ? '-translate-x-1 -translate-y-1' : isLocking ? '-translate-x-0.5 -translate-y-0.5' : ''
                }`}
              />

              {/* Subtle center alignment tick */}
              <div
                aria-hidden="true"
                className={`w-4 h-4 rounded-sm border transition-all duration-300 ${
                  isLocked
                    ? isPriceCheckMode
                      ? 'border-amber-300 scale-90 bg-amber-400/15'
                      : 'border-emerald-300 scale-90 bg-emerald-400/15'
                    : 'border-white/30 scale-100'
                }`}
              />

              {/* Animated laser scan line */}
              <div
                className={`absolute left-2 right-2 h-0.5 transition-opacity duration-200 ${
                  isPriceCheckMode
                    ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
                    : 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                } ${isLocked ? 'opacity-90' : 'animate-scanline motion-reduce:animate-none'}`}
              />
            </div>

            {/* Instruction bar */}
            <div className="absolute bottom-3.5 bg-slate-950/80 backdrop-blur-xs text-white text-[11px] font-medium px-3 py-1 rounded-lg border border-white/10">
              {t.pointCamera}
            </div>
          </div>
        )}

        {/* Camera Fallback State (when camera access is unavailable) */}
        {!hasCamera && (
          <div className="p-6 text-center text-slate-300 flex flex-col items-center">
            <div className="w-12 h-12 rounded-2xl bg-slate-800 flex items-center justify-center mb-3">
              <Camera className="w-6 h-6 text-emerald-400" />
            </div>
            <p className="text-sm font-semibold text-white mb-1">
              {t.cameraScanner}
            </p>
            <p className="text-xs text-slate-400 max-w-[280px] mb-4">
              {cameraError || t.pointCamera}
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void startCamera();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-xs text-emerald-300 rounded-lg transition"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Retry Camera</span>
            </button>
          </div>
        )}

        {/* Torch / Flashlight Button */}
        {torchSupported && hasCamera && (
          <button
            type="button"
            onClick={(e) => void toggleTorch(e)}
            className="absolute top-3 right-3 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-black/60 text-white hover:bg-black/80 transition active:scale-90"
            title={torchEnabled ? t.flashOff : t.flashOn}
          >
            {torchEnabled ? (
              <FlashlightOff className="w-4 h-4 text-amber-400" />
            ) : (
              <Flashlight className="w-4 h-4" />
            )}
          </button>
        )}

        {/* Success Scan Feedback Overlay */}
        {lastScanned && (
          <div className="absolute inset-0 bg-emerald-600/30 backdrop-blur-xs flex items-center justify-center animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xl border border-emerald-500 flex items-center gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {isPriceCheckMode ? t.priceCheckSuccess : t.scanSuccess}
                </p>
                <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {lastScanned}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Manual Input & Search Trigger */}
      <div className="w-full mt-3 flex gap-2">
        <button
          onClick={onOpenManualInput}
          className="flex-1 h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium text-xs flex items-center justify-center gap-2 shadow-xs active:scale-98 transition"
        >
          <Search className="w-4 h-4 text-emerald-600" />
          <span>{t.typeBarcodeManually}</span>
        </button>
      </div>

      {/* Branch Quick-Tap Shelf: Tap-to-Scan Active Store Products */}
      {sampleBarcodes.length > 0 && (
        <div className="w-full mt-4 p-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Store Shelf Quick-Tap (Tap item to scan):
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
            {sampleBarcodes.slice(0, 6).map((item) => (
              <button
                key={item.barcode}
                onClick={() => handleBarcodeDetected(item.barcode)}
                className="flex flex-col text-left p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-xs transition active:scale-95"
              >
                <span className="font-semibold text-slate-900 dark:text-white truncate">
                  {item.name}
                </span>
                <div className="flex items-center justify-between text-[10px] text-slate-500 mt-0.5">
                  <span className="font-mono tabular-nums">{item.barcode}</span>
                  <span className="font-bold text-emerald-600">KES {item.price}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
