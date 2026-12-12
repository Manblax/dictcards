"use client";

import { tokenExpiresAt } from "./auth-token";
import { clearStoredPronunciations } from "./pronunciation-store";

const TOKEN_COOKIE_NAME = "token";
export const AUTH_STATE_CHANGE_EVENT = "auth-state-change";

export interface AuthUser {
  id: string;
  username: string;
  email: string;
}

function getCookieValue(name: string) {
  if (typeof document === "undefined") {
    return null;
  }

  const value = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${name}=`))
    ?.split("=")[1];

  return value || null;
}

function setTokenCookie(token: string, expiresAt: number) {
  document.cookie = `${TOKEN_COOKIE_NAME}=${encodeURIComponent(token)}; path=/; expires=${new Date(expiresAt).toUTCString()}; samesite=lax`;
}

function clearTokenCookie() {
  document.cookie = `${TOKEN_COOKIE_NAME}=; path=/; max-age=0; samesite=lax`;
}

function emitAuthStateChange(user: AuthUser | null) {
  window.dispatchEvent(
    new CustomEvent<AuthUser | null>(AUTH_STATE_CHANGE_EVENT, {
      detail: user,
    }),
  );
}

function readUser(): AuthUser | null {
  const storedUser = localStorage.getItem("user");

  if (!storedUser) {
    return null;
  }

  try {
    const user = JSON.parse(storedUser);
    if (typeof user?.id !== "string" || !user.id ||
        typeof user.username !== "string" || typeof user.email !== "string") {
      return null;
    }
    return user;
  } catch {
    return null;
  }
}

export function getStoredUser(): AuthUser | null {
  return tokenExpiresAt(localStorage.getItem("token")) > Date.now() ? readUser() : null;
}

export function persistAuthSession(token: string, user: AuthUser) {
  const expiresAt = tokenExpiresAt(token);
  if (expiresAt <= Date.now()) throw new Error("Invalid or expired session");

  const previous = readUser()?.id;
  if (previous && previous !== user.id) void clearStoredPronunciations(previous);
  localStorage.setItem("token", token);
  localStorage.setItem("user", JSON.stringify(user));
  setTokenCookie(token, expiresAt);
  emitAuthStateChange(user);
}

export function clearAuthSession() {
  const previous = readUser()?.id;
  if (previous) void clearStoredPronunciations(previous);
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  clearTokenCookie();
  emitAuthStateChange(null);
}

export function syncAuthCookieFromStorage() {
  const storedToken = localStorage.getItem("token");
  const cookieToken = getCookieValue(TOKEN_COOKIE_NAME);
  if (storedToken === null && !cookieToken && localStorage.getItem("user") === null) return false;

  const expiresAt = tokenExpiresAt(storedToken);

  if (!storedToken || expiresAt <= Date.now() || !readUser()) {
    clearAuthSession();
    return true;
  }

  if (cookieToken !== storedToken) {
    setTokenCookie(storedToken, expiresAt);
    return true;
  }

  return false;
}
