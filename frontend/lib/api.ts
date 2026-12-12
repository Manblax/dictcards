import type { Module, Term } from "@/types/module";
import { SESSION_REJECTED_EVENT, tokenExpiresAt } from "./auth-token";
import { getDictionarySourcePreference, type DictionarySourcePreference } from "@/lib/dictionary-settings";

const PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
const INTERNAL_API_URL = process.env.INTERNAL_API_URL || PUBLIC_API_URL;

export const API_URL = PUBLIC_API_URL;

export interface DictionaryDefinition {
  text: string;
  partOfSpeech?: string;
  guideWord?: string;
  cefr?: string;
  examples: string[];
  source: "cambridge" | "oxford";
}

export interface DictionaryLookupResult {
  word: string;
  normalizedWord: string;
  expiresAt?: string | null;
  suggestedDefinition: string | null;
  definitions: DictionaryDefinition[];
  ipa: {
    uk?: string;
    us?: string;
  };
  audio: {
    uk?: string;
    us?: string;
  };
  sources: {
    definitions?: "cambridge" | "oxford";
    ipa?: "cambridge" | "oxford";
    audio?: "cambridge" | "oxford";
  };
  cached: boolean;
}

function getApiBaseUrl() {
  return typeof window === "undefined" ? INTERNAL_API_URL : PUBLIC_API_URL;
}

function buildApiUrl(path: string, baseUrl = getApiBaseUrl()) {
  return new URL(path, `${baseUrl.replace(/\/$/, "")}/`).toString();
}

export function getPublicApiUrl(path = "") {
  return path ? buildApiUrl(path, PUBLIC_API_URL) : PUBLIC_API_URL;
}

interface RequestOptions {
  token?: string | null;
}

function resolveAuthToken(token?: string | null) {
  return token ?? getClientToken();
}

function getClientToken() {
  if (typeof window === "undefined") {
    return null;
  }

  const token = localStorage.getItem("token");
  return tokenExpiresAt(token) > Date.now() ? token : null;
}

export class SessionRejectedError extends Error {}

function isUnauthorized(response: Response) {
  return response.status === 401 || response.status === 403;
}

async function apiFetch(path: string, init: RequestInit = {}, token?: string | null) {
  const authToken = resolveAuthToken(token);
  const headers = new Headers(init.headers);
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);

  const response = await fetch(buildApiUrl(path), { ...init, headers });
  // A slow response from an earlier login must not clear a newer session.
  if (typeof window !== "undefined" && isUnauthorized(response) &&
      authToken && authToken === localStorage.getItem("token")) {
    window.dispatchEvent(new Event(SESSION_REJECTED_EVENT));
  }
  return response;
}

export function getGoogleAuthUrl() {
  return getPublicApiUrl("/auth/google");
}

export function getYandexAuthUrl() {
  return getPublicApiUrl("/auth/yandex");
}

export async function getModules(
  skip = 0,
  take = 20,
  options: RequestOptions & { query?: string } = {},
): Promise<Module[]> {
  const authToken = resolveAuthToken(options.token);

  if (!authToken) {
    return [];
  }

  const params = new URLSearchParams({ skip: String(skip), take: String(take) });
  if (options.query?.trim()) {
    params.set("q", options.query.trim());
  }

  const res = await apiFetch(`/dictcards?${params}`, {
    cache: "no-store",
  }, authToken);
  
  if (isUnauthorized(res)) throw new SessionRejectedError();

  if (!res.ok) {
    throw new Error("Failed to fetch modules");
  }
  
  return res.json();
}

export async function getModule(
  id: string,
  options: RequestOptions = {},
): Promise<Module | null> {
  const authToken = resolveAuthToken(options.token);

  if (!authToken) {
    return null;
  }

  const res = await apiFetch(`/dictcards/${id}`, {
    cache: "no-store",
  }, authToken);
  if (isUnauthorized(res)) throw new SessionRejectedError();
  
  if (!res.ok) {
    return null;
  }
  
  return res.json();
}

export async function createModule(
  data: any,
  options: RequestOptions = {},
): Promise<Module> {
  const res = await apiFetch("/dictcards", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }, options.token);
  
  if (!res.ok) {
    throw new Error("Failed to create module");
  }
  
  return res.json();
}

export async function updateModule(
  id: string,
  data: any,
  options: RequestOptions = {},
): Promise<Module> {
  const res = await apiFetch(`/dictcards/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }, options.token);
  
  if (!res.ok) {
    throw new Error("Failed to update module");
  }
  
  return res.json();
}

export async function deleteModule(id: string, options: RequestOptions = {}) {
  const res = await apiFetch(`/dictcards/${id}`, {
    method: "DELETE",
  }, options.token);
  
  if (!res.ok) {
    throw new Error("Failed to delete module");
  }
  
  return res.json();
}

export interface UpdateTermInput {
  term: string;
  definition: string;
  image?: string | null;
}

export async function updateTerm(
  moduleId: string,
  termId: string,
  data: UpdateTermInput,
  options: RequestOptions = {},
): Promise<Term> {
  const res = await apiFetch(
    `/dictcards/${encodeURIComponent(moduleId)}/terms/${encodeURIComponent(termId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
    options.token,
  );

  if (!res.ok) {
    throw new Error("Failed to update term");
  }

  const saved = await res.json();
  return { ...saved, image: saved.image ?? undefined };
}

export async function setTermFavorite(
  moduleId: string,
  termId: string,
  isFavorite: boolean,
  options: RequestOptions = {},
): Promise<Term> {
  const res = await apiFetch(
    `/dictcards/${encodeURIComponent(moduleId)}/terms/${encodeURIComponent(termId)}/favorite`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isFavorite }),
    },
    options.token,
  );

  if (!res.ok) throw new Error("Failed to update favorite");
  const saved = await res.json();
  return { ...saved, image: saved.image ?? undefined };
}

export async function lookupDictionary(
  word: string,
  options: RequestOptions & { source?: DictionarySourcePreference } = {},
): Promise<DictionaryLookupResult> {
  const source = options.source ?? getDictionarySourcePreference();
  const query = new URLSearchParams({
    word,
    source,
  });
  const res = await apiFetch(
    `/dictionary/lookup?${query.toString()}`,
    {
      cache: "no-store",
    },
    options.token,
  );

  if (!res.ok) {
    throw new AudioRequestError(res.status, "Failed to lookup dictionary word");
  }

  return res.json();
}

export async function uploadFile(file: File, options: RequestOptions = {}) {
  const formData = new FormData();
  formData.append("file", file);

  const res = await apiFetch("/upload", {
    method: "POST",
    body: formData,
  }, options.token);

  if (!res.ok) {
    throw new Error("Failed to upload file");
  }

  return res.json();
}

export async function register(data: any) {
  const res = await fetch(getPublicApiUrl("/auth/register"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  
  if (!res.ok) {
    const errorData = await res.json();
    throw new Error(errorData.message || "Registration failed");
  }
  
  return res.json();
}

export async function login(data: any) {
  const res = await fetch(getPublicApiUrl("/auth/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  
  if (!res.ok) {
    const errorData = await res.json();
    throw new Error(errorData.message || "Login failed");
  }
  
  return res.json();
}

export class PasswordResetError extends Error {
  constructor(public readonly status: number) {
    super("Password reset request failed");
  }
}

async function postPasswordReset(path: string, data: Record<string, string>) {
  const res = await fetch(getPublicApiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  if (!res.ok) throw new PasswordResetError(res.status);
}

export function requestPasswordReset(email: string) {
  return postPasswordReset("/auth/forgot-password", { email });
}

export function resetPassword(token: string, password: string) {
  return postPasswordReset("/auth/reset-password", { token, password });
}

export class AudioRequestError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export async function synthesizeSpeech(text: string, variant: "uk" | "us"): Promise<Blob> {
  const res = await apiFetch("/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, variant }),
  });
  if (!res.ok) throw new AudioRequestError(res.status, "Speech unavailable");
  return res.blob();
}
