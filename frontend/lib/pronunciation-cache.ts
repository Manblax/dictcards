"use client";

import { getPublicApiUrl, lookupDictionary, synthesizeSpeech, type DictionaryLookupResult } from "./api";
import { AUTH_STATE_CHANGE_EVENT, getStoredUser } from "./auth";
import { getDictionarySourcePreference, type DictionarySourcePreference } from "./dictionary-settings";
import {
  readPronunciation,
  removePronunciation,
  writePronunciation,
  type Pronunciation,
  type PronunciationKey,
} from "./pronunciation-store";
import type { PronunciationVariant } from "./pronunciation-settings";

const LOOKUP_TTL = 7 * 24 * 60 * 60 * 1000;
const EMPTY_TTL = 5 * 60 * 1000;

export class MissingDictionaryAudioError extends Error {}

export interface CachedAudio {
  url: string;
  invalidate: () => void;
}

interface CacheEntry<T> {
  request: Promise<T>;
  expiresAt?: number;
}

const dictionaries = new Map<string, CacheEntry<Pronunciation>>();
const audio = new Map<string, CacheEntry<CachedAudio>>();
const urls = new Set<string>();
const resetListeners = new Set<() => void>();
let generation = 0;
let listening = false;
let account: string | null = null;

function currentAccount() {
  const token = localStorage.getItem("token");
  return token ? getStoredUser()?.id ?? token : null;
}

function syncAccount() {
  const next = currentAccount();
  if (next !== account || next === null) clearPronunciationCache();
  account = next;
}

function ensureBrowserCache() {
  if (typeof window === "undefined") {
    throw new Error("Pronunciation caching is only available in the browser");
  }
  if (!listening) {
    account = currentAccount();
    window.addEventListener(AUTH_STATE_CHANGE_EVENT, syncAccount);
    window.addEventListener("storage", (event) => {
      if (event.storageArea === localStorage &&
          (event.key === null || event.key === "token" || event.key === "user")) {
        syncAccount();
      }
    });
    listening = true;
  } else if (currentAccount() !== account) {
    syncAccount();
  }
}

// Reset tab state. The auth helpers also clear persistent data on account changes.
export function clearPronunciationCache() {
  generation++;
  dictionaries.clear();
  audio.clear();
  resetListeners.forEach((listener) => listener());
  urls.forEach((url) => URL.revokeObjectURL(url));
  urls.clear();
}

export function onPronunciationCacheReset(listener: () => void) {
  resetListeners.add(listener);
  return () => { resetListeners.delete(listener); };
}

function getOrLoad<T, Result>(
  cache: Map<string, CacheEntry<Result>>,
  key: string,
  load: (checkActive: () => void) => Promise<T>,
  prepare: (value: T, entry: CacheEntry<Result>) => Result,
): Promise<Result> {
  ensureBrowserCache();
  const existing = cache.get(key);
  if (existing && (existing.expiresAt === undefined || existing.expiresAt > Date.now())) {
    return existing.request;
  }
  const started = generation;
  const checkActive = () => {
    ensureBrowserCache();
    if (started !== generation || cache.get(key) !== entry) {
      throw new DOMException("Cache cleared", "AbortError");
    }
  };
  const entry: CacheEntry<Result> = {
    request: Promise.resolve().then(async () => {
      checkActive();
      const value = await load(checkActive);
      checkActive();
      return prepare(value, entry);
    }),
  };
  cache.set(key, entry);
  void entry.request.catch(() => {
    // An old rejection must not remove a newer request after a reset.
    if (cache.get(key) === entry) cache.delete(key);
  });
  return entry.request;
}

function dictionaryKeys(word: string, source: DictionarySourcePreference) {
  const normalized = word.trim().toLowerCase().replace(/\s+/g, " ");
  const id = typeof window !== "undefined" && localStorage.getItem("token") && getStoredUser()?.id;
  // The token-only fallback used for tab identity must never reach IndexedDB.
  const persistent: PronunciationKey | undefined =
    typeof id === "string" && id ? [id, source, normalized] : undefined;
  return { normalized, persistent, key: JSON.stringify([normalized, source]) };
}

function lookupDeadline(result: DictionaryLookupResult) {
  const present = result.definitions?.length || result.ipa?.uk || result.ipa?.us ||
    result.audio?.uk || result.audio?.us;
  const local = Date.now() + (present ? LOOKUP_TTL : EMPTY_TTL);
  if (result.expiresAt == null) return local;
  const server = Date.parse(result.expiresAt);
  return Number.isFinite(server) ? Math.min(local, server) : 0;
}

export function getCachedDictionary(
  word: string,
  source: DictionarySourcePreference = getDictionarySourcePreference(),
  { skipStored = false } = {},
) {
  const { normalized, persistent, key } = dictionaryKeys(word, source);
  return getOrLoad(
    dictionaries,
    key,
    async checkActive => {
      if (persistent && !skipStored) {
        const saved = await readPronunciation(persistent);
        if (saved) return { result: saved, expiresAt: saved.expiresAt, persist: false };
        checkActive();
      }
      const result = await lookupDictionary(normalized, { source });
      return { result, expiresAt: lookupDeadline(result), persist: result.expiresAt !== undefined };
    },
    ({ result, expiresAt, persist }, entry) => {
      entry.expiresAt = expiresAt;
      const { ipa, audio } = result;
      // Older API responses without a deadline stay in this tab only.
      if (persistent && persist) void writePronunciation(persistent, { ipa, audio, expiresAt });
      return { ipa, audio };
    },
  );
}

export function invalidateDictionary(word: string, source: DictionarySourcePreference) {
  const { key, persistent } = dictionaryKeys(word, source);
  dictionaries.delete(key);
  if (persistent) return removePronunciation(persistent);
}

function getAudio(key: string, load: () => Promise<Blob>) {
  return getOrLoad(audio, key, load, (blob, entry) => {
    if (!blob.size) throw new Error("Empty audio response");
    const url = URL.createObjectURL(blob);
    urls.add(url);
    return {
      url,
      invalidate: () => {
        if (audio.get(key) === entry) audio.delete(key);
        if (urls.delete(url)) URL.revokeObjectURL(url);
      },
    };
  });
}

export function getCachedDictionaryAudio(path: string) {
  const url = getPublicApiUrl(path);
  return getAudio(JSON.stringify(["dictionary", url]), async () => {
    const response = await fetch(url);
    if (response.status === 404 || response.status === 410) {
      throw new MissingDictionaryAudioError("Dictionary recording no longer available");
    }
    if (!response.ok) throw new Error("Audio download failed");
    return response.blob();
  });
}

export function getCachedSpeech(text: string, variant: PronunciationVariant) {
  const trimmed = text.trim();
  return getAudio(JSON.stringify(["speech", trimmed, variant]), () => synthesizeSpeech(trimmed, variant));
}
