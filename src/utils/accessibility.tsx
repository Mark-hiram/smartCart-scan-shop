// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { createContext, useContext, useEffect, useState } from 'react';

export type TextSizeOption = 'normal' | 'large' | 'xlarge';

interface AccessibilityContextType {
  textSize: TextSizeOption;
  highContrast: boolean;
  setTextSize: (size: TextSizeOption) => void;
  setHighContrast: (enabled: boolean) => void;
  resetAccessibility: () => void;
}

const STORAGE_TEXT_SIZE_KEY = 'smartcart_a11y_text_size';
const STORAGE_HIGH_CONTRAST_KEY = 'smartcart_a11y_high_contrast';

const AccessibilityContext = createContext<AccessibilityContextType>({
  textSize: 'normal',
  highContrast: false,
  setTextSize: () => {},
  setHighContrast: () => {},
  resetAccessibility: () => {},
});

function readStoredTextSize(): TextSizeOption {
  try {
    if (typeof window === 'undefined') return 'normal';
    const raw = window.localStorage?.getItem(STORAGE_TEXT_SIZE_KEY);
    if (raw === 'large' || raw === 'xlarge') return raw;
  } catch {
    // Ignore storage read failures
  }
  return 'normal';
}

function readStoredHighContrast(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return window.localStorage?.getItem(STORAGE_HIGH_CONTRAST_KEY) === 'true';
  } catch {
    // Ignore storage read failures
  }
  return false;
}

export const AccessibilityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [textSize, setTextSizeState] = useState<TextSizeOption>(readStoredTextSize);
  const [highContrast, setHighContrastState] = useState<boolean>(readStoredHighContrast);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.remove('a11y-text-normal', 'a11y-text-large', 'a11y-text-xlarge');
    root.classList.add(`a11y-text-${textSize}`);
    root.classList.toggle('a11y-high-contrast', highContrast);
  }, [textSize, highContrast]);

  const setTextSize = (size: TextSizeOption) => {
    setTextSizeState(size);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage?.setItem(STORAGE_TEXT_SIZE_KEY, size);
      }
    } catch {
      // Ignore storage write failures
    }
  };

  const setHighContrast = (enabled: boolean) => {
    setHighContrastState(enabled);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage?.setItem(STORAGE_HIGH_CONTRAST_KEY, enabled ? 'true' : 'false');
      }
    } catch {
      // Ignore storage write failures
    }
  };

  const resetAccessibility = () => {
    setTextSize('normal');
    setHighContrast(false);
  };

  return (
    <AccessibilityContext.Provider
      value={{ textSize, highContrast, setTextSize, setHighContrast, resetAccessibility }}
    >
      {children}
    </AccessibilityContext.Provider>
  );
};

export const useAccessibility = () => useContext(AccessibilityContext);
