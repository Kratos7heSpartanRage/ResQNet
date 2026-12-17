import { create } from 'zustand';
import type { CreateIncidentRequest } from '@samplewave-51bit/dispatch-core';

export type AppLanguage = 'en' | 'hi';
export type AppTheme = 'light' | 'dark' | 'high-contrast';
export type FontScale = 'sm' | 'base' | 'lg';

export interface ToastItem {
  id: string;
  variant: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  message?: string;
}

const PREF_KEY = 'resqnet_ui_prefs_v1';
const OFFLINE_SOS_KEY = 'resqnet_offline_sos_queue_v1';

interface SavedPrefs {
  language: AppLanguage;
  theme: AppTheme;
  fontScale: FontScale;
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw) return JSON.parse(raw) as SavedPrefs;
  } catch {
    // ignore storage errors
  }
  return { language: 'en', theme: 'light', fontScale: 'base' };
}

function savePrefs(prefs: SavedPrefs): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function loadOfflineQueue(): CreateIncidentRequest[] {
  try {
    const raw = localStorage.getItem(OFFLINE_SOS_KEY);
    return raw ? (JSON.parse(raw) as CreateIncidentRequest[]) : [];
  } catch {
    return [];
  }
}

interface UiState {
  language: AppLanguage;
  theme: AppTheme;
  fontScale: FontScale;
  toasts: ToastItem[];
  offlineSosQueue: CreateIncidentRequest[];
  setLanguage: (language: AppLanguage) => void;
  setTheme: (theme: AppTheme) => void;
  setFontScale: (fontScale: FontScale) => void;
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  enqueueOfflineSos: (payload: CreateIncidentRequest) => void;
  clearOfflineSosQueue: () => void;
}

const initialPrefs = loadPrefs();

export const useUiStore = create<UiState>((set, get) => ({
  language: initialPrefs.language,
  theme: initialPrefs.theme,
  fontScale: initialPrefs.fontScale,
  toasts: [],
  offlineSosQueue: loadOfflineQueue(),

  setLanguage: (language) => {
    const next = { language, theme: get().theme, fontScale: get().fontScale };
    savePrefs(next);
    set({ language });
  },

  setTheme: (theme) => {
    const next = { language: get().language, theme, fontScale: get().fontScale };
    savePrefs(next);
    set({ theme });
  },

  setFontScale: (fontScale) => {
    const next = { language: get().language, theme: get().theme, fontScale };
    savePrefs(next);
    set({ fontScale });
  },

  addToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 5000);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  enqueueOfflineSos: (payload) => {
    const updated = [...get().offlineSosQueue, payload];
    try {
      localStorage.setItem(OFFLINE_SOS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
    set({ offlineSosQueue: updated });
  },

  clearOfflineSosQueue: () => {
    try {
      localStorage.removeItem(OFFLINE_SOS_KEY);
    } catch {
      // ignore
    }
    set({ offlineSosQueue: [] });
  },
}));
