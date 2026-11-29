// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState } from 'react';
import { X, Star, MessageSquarePlus, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { FeedbackCategory } from '../types';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FeedbackModal: React.FC<FeedbackModalProps> = ({ isOpen, onClose }) => {
  const { token } = useAuth();
  const { t } = useTranslation();

  const [rating, setRating] = useState<number>(5);
  const [category, setCategory] = useState<FeedbackCategory>('idea');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useBodyScrollLock(isOpen);

  if (!isOpen) return null;

  const categories: Array<{ id: FeedbackCategory; label: string }> = [
    { id: 'bug', label: t.feedbackCatBug },
    { id: 'idea', label: t.feedbackCatIdea },
    { id: 'praise', label: t.feedbackCatPraise },
    { id: 'other', label: t.feedbackCatOther },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const trimmed = note.trim();
    if (!trimmed) {
      setError(t.feedbackNotePlaceholder);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          rating,
          category,
          note: trimmed.slice(0, 500),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || t.feedbackErrorGeneric);
      } else {
        setSubmitted(true);
        setNote('');
      }
    } catch {
      setError(t.networkErrorRetry);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSubmitted(false);
    setError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in motion-reduce:animate-none"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquarePlus className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
            <h3 id="feedback-modal-title" className="text-base font-bold text-slate-900 dark:text-white truncate">
              {t.feedbackModalTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t.closeLabel}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
          {submitted ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-slate-900 dark:text-white">{t.feedbackSuccessTitle}</h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{t.feedbackSuccessDesc}</p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="w-full min-h-[44px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
              >
                {t.doneLabel}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block mb-2">
                  {t.feedbackRatingLabel}
                </span>
                <div className="flex items-center gap-2" role="radiogroup" aria-label={t.feedbackRatingLabel}>
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = star <= rating;
                    return (
                      <button
                        key={star}
                        type="button"
                        role="radio"
                        aria-checked={rating === star}
                        aria-label={`${star} / 5`}
                        onClick={() => setRating(star)}
                        className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition active:scale-95 ${
                          active
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-500'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400'
                        }`}
                      >
                        <Star className={`w-5 h-5 ${active ? 'fill-amber-400 text-amber-500' : ''}`} />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block mb-2">
                  {t.feedbackCategoryLabel}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                        category === cat.id
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="feedback-note-textarea" className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {t.feedbackNoteLabel}
                  </label>
                  <span className="text-[11px] font-mono text-slate-400">{note.length}/500</span>
                </div>
                <textarea
                  id="feedback-note-textarea"
                  rows={4}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t.feedbackNotePlaceholder}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-emerald-500"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex-1 min-h-[44px] py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition"
                >
                  {submitting ? t.submitting : t.feedbackSubmitBtn}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
