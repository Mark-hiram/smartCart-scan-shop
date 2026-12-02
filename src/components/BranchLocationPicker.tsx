// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState } from 'react';
import {
  MapPin,
  Navigation,
  RefreshCw,
  Trash2,
  ExternalLink,
  AlertTriangle,
  Edit3,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { LocationSource } from '../types';
import {
  buildOpenStreetMapUrl,
  getOsmTileCoords,
  roundCoordinate6,
} from '../utils/supermarketValidation';

export interface BranchLocationValue {
  city: string;
  streetAddress: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  source: LocationSource | null;
  timestamp: string | null;
}

interface BranchLocationPickerProps {
  value: BranchLocationValue;
  onChange: (next: BranchLocationValue) => void;
  requireCity?: boolean;
  cityLabel?: string;
}

export const BranchLocationPicker: React.FC<BranchLocationPickerProps> = ({
  value,
  onChange,
  requireCity = false,
  cityLabel,
}) => {
  const { t, language } = useTranslation();
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [manualLat, setManualLat] = useState(
    value.latitude !== null ? String(value.latitude) : ''
  );
  const [manualLng, setManualLng] = useState(
    value.longitude !== null ? String(value.longitude) : ''
  );
  const [tileFailed, setTileFailed] = useState(false);

  const hasCoords =
    typeof value.latitude === 'number' &&
    Number.isFinite(value.latitude) &&
    typeof value.longitude === 'number' &&
    Number.isFinite(value.longitude);

  const lowAccuracy =
    hasCoords && typeof value.accuracy === 'number' && value.accuracy > 200;

  const handleUseCurrentLocation = () => {
    setGeoError(null);
    setTileFailed(false);

    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      const isLocal = host === 'localhost' || host === '127.0.0.1';
      if (!window.isSecureContext && !isLocal) {
        setGeoError(t.locationInsecureErr);
        return;
      }
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError(t.locationUnsupportedErr);
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = roundCoordinate6(pos.coords.latitude);
        const lng = roundCoordinate6(pos.coords.longitude);
        const acc =
          typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null;
        const capturedAt = new Date().toISOString();

        setManualLat(String(lat));
        setManualLng(String(lng));

        let nextCity = value.city;
        let nextStreet = value.streetAddress;

        // Reverse geocode via free OpenStreetMap Nominatim only on explicit button tap
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 5000);
          const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
            lat
          )}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
          const res = await fetch(url, {
            headers: {
              Accept: 'application/json',
              'Accept-Language': language === 'sw' ? 'sw,en' : 'en',
            },
            signal: controller.signal,
          });
          window.clearTimeout(timer);
          if (res.ok) {
            const json = await res.json();
            const addr = json?.address || {};
            const detectedCity =
              addr.city ||
              addr.town ||
              addr.municipality ||
              addr.county ||
              addr.state_district ||
              addr.state ||
              '';
            const streetParts = [
              addr.road || addr.pedestrian || addr.footway,
              addr.neighbourhood || addr.suburb || addr.quarter || addr.village,
            ].filter(Boolean);
            const detectedStreet = streetParts.join(', ');

            if (detectedCity && typeof detectedCity === 'string') {
              nextCity = detectedCity.trim();
            }
            if (detectedStreet) {
              nextStreet = detectedStreet.trim();
            }
          }
        } catch {
          // Offline or geocoding failed: leave fields editable and never block submission
        }

        setLocating(false);
        onChange({
          city: nextCity,
          streetAddress: nextStreet,
          latitude: lat,
          longitude: lng,
          accuracy: acc,
          source: 'device',
          timestamp: capturedAt,
        });
      },
      (err) => {
        setLocating(false);
        if (err.code === 1) {
          setGeoError(t.locationPermissionDeniedErr);
        } else if (err.code === 3) {
          setGeoError(t.locationTimeoutErr);
        } else {
          setGeoError(t.locationUnavailableErr);
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  };

  const handleClearLocation = () => {
    setGeoError(null);
    setManualLat('');
    setManualLng('');
    setTileFailed(false);
    onChange({
      ...value,
      latitude: null,
      longitude: null,
      accuracy: null,
      source: null,
      timestamp: null,
    });
  };

  const handleApplyManualCoords = (latStr: string, lngStr: string) => {
    setManualLat(latStr);
    setManualLng(lngStr);
    setGeoError(null);
    setTileFailed(false);

    if (!latStr.trim() && !lngStr.trim()) {
      onChange({
        ...value,
        latitude: null,
        longitude: null,
        accuracy: null,
        source: null,
        timestamp: null,
      });
      return;
    }

    const parsedLat = Number(latStr);
    const parsedLng = Number(lngStr);
    if (
      /^-?\d+(\.\d+)?$/.test(latStr.trim()) &&
      /^-?\d+(\.\d+)?$/.test(lngStr.trim()) &&
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng) &&
      parsedLat >= -90 &&
      parsedLat <= 90 &&
      parsedLng >= -180 &&
      parsedLng <= 180
    ) {
      onChange({
        ...value,
        latitude: roundCoordinate6(parsedLat),
        longitude: roundCoordinate6(parsedLng),
        accuracy: null,
        source: 'manual',
        timestamp: new Date().toISOString(),
      });
    }
  };

  const tile = hasCoords
    ? getOsmTileCoords(value.latitude as number, value.longitude as number, 16)
    : null;

  return (
    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
            {t.branchLocationTitle}
          </h3>
        </div>
        {hasCoords ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
            <CheckCircle2 className="w-3 h-3" />
            {t.locationVerifiedBadge}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-bold">
            {t.locationNotVerifiedLabel}
          </span>
        )}
      </div>

      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
        {t.locationShopOnlyNote}
      </p>

      {/* Primary Action Bar — 44px touch targets */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          className="min-h-11 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 transition motion-reduce:transition-none shadow-xs"
        >
          {locating ? (
            <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none" />
          ) : (
            <Navigation className="w-4 h-4" />
          )}
          <span>{locating ? t.locatingPositionBtn : t.useMyCurrentLocationBtn}</span>
        </button>

        {hasCoords && (
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={locating}
            className="min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition motion-reduce:transition-none"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t.retryLocationBtn}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setManualMode((m) => !m)}
          className="min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition motion-reduce:transition-none"
        >
          <Edit3 className="w-3.5 h-3.5" />
          <span>{t.enterManuallyBtn}</span>
        </button>

        {hasCoords && (
          <button
            type="button"
            onClick={handleClearLocation}
            className="min-h-11 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition motion-reduce:transition-none"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t.clearLocationBtn}</span>
          </button>
        )}
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-1.5 leading-relaxed">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
        <span>{t.locationMappingPrivacyNote}</span>
      </p>

      {/* Error & Low Accuracy Feedback */}
      {geoError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{geoError}</span>
        </div>
      )}

      {lowAccuracy && (
        <div
          role="status"
          className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {t.locationLowAccuracyWarning} (±{value.accuracy}m)
          </span>
        </div>
      )}

      {/* Read-only Detected Location summary + Map Preview */}
      {hasCoords && (
        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.detectedLocationLabel}
            </p>
            <p className="text-xs font-mono font-semibold text-slate-900 dark:text-white mt-0.5 select-all">
              {value.latitude}, {value.longitude}
              {typeof value.accuracy === 'number' ? ` (±${value.accuracy} m)` : ''}
              {value.source ? ` · ${value.source}` : ''}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            {tile && !tileFailed && (
              <div className="relative w-full sm:w-44 h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0">
                <img
                  src={`https://tile.openstreetmap.org/${tile.z}/${tile.x}/${tile.y}.png`}
                  alt={t.locationMapPreviewAlt}
                  loading="lazy"
                  onError={() => setTileFailed(true)}
                  className="w-full h-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 flex items-center justify-center pointer-events-none"
                >
                  <div className="w-4 h-4 rounded-full bg-emerald-600 border-2 border-white shadow-md" />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <a
                href={buildOpenStreetMapUrl(value.latitude as number, value.longitude as number)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-10 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-emerald-700 dark:text-emerald-400 transition motion-reduce:transition-none"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t.viewOnMapLink}</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Manual Coordinate Fields */}
      {manualMode && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
          <div>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
              {t.latitudeLabel}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={manualLat}
              onChange={(e) => handleApplyManualCoords(e.target.value, manualLng)}
              placeholder="-1.286389"
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
              {t.longitudeLabel}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={manualLng}
              onChange={(e) => handleApplyManualCoords(manualLat, e.target.value)}
              placeholder="36.817223"
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white font-mono"
            />
          </div>
        </div>
      )}

      {/* Editable City & Street/Area */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
            {cityLabel || t.cityRegionFirstBranchLabel}
            {requireCity ? ' *' : ''}
          </label>
          <input
            type="text"
            value={value.city}
            onChange={(e) => onChange({ ...value, city: e.target.value })}
            placeholder="e.g. Nairobi"
            required={requireCity}
            className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
            {t.streetAreaLabel}
          </label>
          <input
            type="text"
            value={value.streetAddress}
            onChange={(e) => onChange({ ...value, streetAddress: e.target.value })}
            placeholder={t.streetAreaPlaceholder}
            className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
          />
        </div>
      </div>
    </div>
  );
};
