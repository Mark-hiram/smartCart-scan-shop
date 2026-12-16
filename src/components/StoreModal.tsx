// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState, useEffect } from 'react';
import { X, MapPin, Navigation, Store, Check, Compass, Search, ExternalLink, Sparkles, Lock, Clock } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Supermarket, Branch } from '../types';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { StoreInfoModal } from './StoreInfoModal';

interface MapsPlaceResult {
  title: string;
  uri: string;
  reviewSnippets?: string[];
}

interface StoreModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const StoreModal: React.FC<StoreModalProps> = ({ isOpen, onClose }) => {
  const { branch: currentBranch, setBranch, user, token } = useAuth();
  const { t, language } = useTranslation();

  useBodyScrollLock(isOpen);

  const [supermarkets, setSupermarkets] = useState<Supermarket[]>([]);
  const [selectedSupermarketId, setSelectedSupermarketId] = useState<string>('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [isLocating, setIsLocating] = useState(false);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  const [mapsQuery, setMapsQuery] = useState('');
  const [isSearchingMaps, setIsSearchingMaps] = useState(false);
  const [mapsText, setMapsText] = useState<string | null>(null);
  const [mapsPlaces, setMapsPlaces] = useState<MapsPlaceResult[]>([]);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [infoModalBranch, setInfoModalBranch] = useState<Branch | null>(null);

  // Fetch supermarkets on mount
  useEffect(() => {
    if (isOpen) {
      fetch('/api/supermarkets')
        .then((r) => (r.ok ? r.json() : []))
        .then((data) => {
          if (!Array.isArray(data)) return;
          setSupermarkets(data);
          if (data.length > 0 && !selectedSupermarketId) {
            setSelectedSupermarketId(data[0].id);
          }
        })
        .catch((e) => console.error(e));
    }
  }, [isOpen]);

  // Request GPS Location only when shopper taps "Find nearest branch" (never stored on server)
  const detectNearestBranch = () => {
    setGeoMessage(null);
    if (!navigator.geolocation) {
      setGeoMessage(t.nearestBranchSkippedHint);
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setIsLocating(false);
      },
      () => {
        setGeoMessage(t.nearestBranchSkippedHint);
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleMapsSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = mapsQuery.trim();
    if (!trimmed) return;
    if (!user || !token) {
      setMapsError(t.aiSignInRequired);
      return;
    }
    setIsSearchingMaps(true);
    setMapsError(null);
    try {
      const res = await fetch('/api/ai/maps-grounding', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          query: trimmed.slice(0, 1000),
          lat: userCoords?.lat,
          lng: userCoords?.lng,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMapsError(data.error || 'Could not retrieve Google Maps results.');
      } else {
        setMapsText(data.text || '');
        setMapsPlaces(data.places || []);
      }
    } catch {
      setMapsError('Network error while searching Google Maps.');
    } finally {
      setIsSearchingMaps(false);
    }
  };

  // Fetch branches whenever supermarket or coords change
  useEffect(() => {
    if (!isOpen || !selectedSupermarketId) return;

    let url = `/api/branches?supermarketId=${selectedSupermarketId}`;
    if (userCoords) {
      url += `&lat=${userCoords.lat}&lng=${userCoords.lng}`;
    }

    fetch(url)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setBranches(data);
      })
      .catch((e) => console.error(e));
  }, [isOpen, selectedSupermarketId, userCoords]);

  if (!isOpen) return null;

  const handleSelectBranch = (b: Branch) => {
    setBranch(b);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      } else {
        const guestId = localStorage.getItem('smartcart_guest_id') || '';
        if (guestId) headers['x-guest-id'] = guestId;
      }
      void fetch('/api/shopper/select-branch', {
        method: 'POST',
        headers,
        body: JSON.stringify({ branchId: b.id }),
      }).catch(() => {
        // Offline or transient error — branch selection still works locally
      });
    } catch {
      // Ignore storage errors
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in motion-reduce:animate-none">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Store className="w-5 h-5 text-emerald-600" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t.selectSupermarket} &amp; {t.selectBranch}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4">
          {/* GPS Nearest Branch Action Button */}
          <button
            type="button"
            onClick={detectNearestBranch}
            disabled={isLocating}
            className="w-full min-h-11 py-2.5 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-emerald-100 transition active:scale-98 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <Navigation className={`w-4 h-4 text-emerald-600 ${isLocating ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            <span>{isLocating ? t.detectingLocation : t.findNearestBranchBtn}</span>
          </button>

          {/* Supermarket Chain Selector */}
          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 block">
              1. {t.selectSupermarket}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {supermarkets.length === 0 && (
                <div className="col-span-2 p-3 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 text-center">
                  No active supermarkets registered yet. Store owners can apply from the Management Portal.
                </div>
              )}
              {supermarkets.map((sm) => {
                const isSelected = selectedSupermarketId === sm.id;
                return (
                  <button
                    key={sm.id}
                    type="button"
                    onClick={() => setSelectedSupermarketId(sm.id)}
                    className={`p-3 rounded-2xl border text-left transition flex flex-col justify-between ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <span className="font-bold text-xs text-slate-900 dark:text-white">
                      {sm.name}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono mt-1">
                      {sm.code} Chain
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Branch List */}
          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between gap-2">
              <span>2. {t.selectBranch}</span>
              {userCoords && (
                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 text-right">
                  <Compass className="w-3 h-3 shrink-0" /> {t.nearestBranchesSortedHint}
                </span>
              )}
            </label>

            <div className="space-y-2">
              {branches.map((b, idx) => {
                const isCurrent = currentBranch?.id === b.id;
                const hasDist = typeof b.distanceKm === 'number' && Number.isFinite(b.distanceKm);
                const isNearest = idx === 0 && userCoords && hasDist;
                const displayAddress = b.streetAddress
                  ? `${b.streetAddress}, ${b.city}`
                  : b.address
                  ? `${b.address}, ${b.city}`
                  : b.city;
                return (
                  <div
                    key={b.id}
                    onClick={() => handleSelectBranch(b)}
                    className={`p-3 rounded-2xl border cursor-pointer transition flex items-center justify-between ${
                      isCurrent
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 hover:border-emerald-400'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {b.name}
                        </span>
                        {isNearest && (
                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100 dark:bg-emerald-900/60 px-1.5 py-0.5 rounded">
                            Nearest
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{displayAddress}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInfoModalBranch(b);
                        }}
                        aria-label={`${t.storeInfoBtn} — ${b.name}`}
                        className="min-h-[44px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 transition"
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{t.storeInfoBtn}</span>
                      </button>

                      <div className="text-right shrink-0">
                        {hasDist ? (
                          <span className="text-xs font-mono font-bold text-emerald-600 tabular-nums">
                            {b.distanceKm} {t.distanceAway}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400 font-mono">
                            {b.code}
                          </span>
                        )}
                        {isCurrent && (
                          <div className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center ml-auto mt-1">
                            <Check className="w-3 h-3" />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {geoMessage && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 text-center bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-2">
              {geoMessage}
            </p>
          )}

          {/* Live Google Maps Grounding Supermarket Finder */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t.mapsFinderTitle}</span>
            </label>
            {!user || !token ? (
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{t.aiSignInRequired}</span>
              </div>
            ) : (
              <form onSubmit={handleMapsSearch} className="flex gap-2">
                <input
                  type="text"
                  maxLength={1000}
                  value={mapsQuery}
                  onChange={(e) => setMapsQuery(e.target.value)}
                  placeholder={t.mapsFinderPlaceholder}
                  className="flex-1 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={isSearchingMaps || !mapsQuery.trim()}
                  className="px-3 h-9 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{isSearchingMaps ? '...' : t.mapsSearchBtn}</span>
                </button>
              </form>
            )}

            {mapsError && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400">{mapsError}</p>
            )}

            {mapsText && (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 prose prose-xs dark:prose-invert max-w-none">
                <ReactMarkdown>{mapsText}</ReactMarkdown>
              </div>
            )}

            {mapsPlaces.length > 0 && (
              <div className="space-y-1.5">
                {mapsPlaces.map((pl, idx) => (
                  <a
                    key={idx}
                    href={pl.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 hover:bg-emerald-100 transition"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      <span className="truncate">{pl.title}</span>
                      <span className="text-[10px] font-semibold flex items-center gap-1 shrink-0">
                        {t.mapsViewOnGoogle}
                        <ExternalLink className="w-3 h-3" />
                      </span>
                    </div>
                    {pl.reviewSnippets && pl.reviewSnippets[0] && (
                      <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                        “{pl.reviewSnippets[0]}”
                      </p>
                    )}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <StoreInfoModal
        isOpen={Boolean(infoModalBranch)}
        onClose={() => setInfoModalBranch(null)}
        initialBranch={infoModalBranch}
        supermarketName={
          supermarkets.find((sm) => sm.id === infoModalBranch?.supermarketId)?.name
        }
        branchesSameSupermarket={branches}
        authHeaders={token ? { Authorization: `Bearer ${token}` } : undefined}
        onSelectBranch={(selected) => {
          setInfoModalBranch(null);
          handleSelectBranch(selected);
        }}
      />
    </div>
  );
};
