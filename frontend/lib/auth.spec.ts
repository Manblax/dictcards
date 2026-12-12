import { describe, expect, it, vi } from "vitest";
import { testToken } from "../test/auth-token";
import { tokenExpiresAt } from "./auth-token";

import {
  AUTH_STATE_CHANGE_EVENT,
  AuthUser,
  clearAuthSession,
  getStoredUser,
  persistAuthSession,
  syncAuthCookieFromStorage,
} from "./auth";

const user: AuthUser = {
  id: "user-1",
  username: "demo",
  email: "demo@example.com",
};

describe("auth session utilities", () => {
  it("persists token, user, cookie, and emits an auth event", () => {
    const listener = vi.fn();
    window.addEventListener(AUTH_STATE_CHANGE_EVENT, listener);

    const token = testToken();
    persistAuthSession(token, user);

    expect(localStorage.getItem("token")).toBe(token);
    expect(getStoredUser()).toEqual(user);
    expect(document.cookie).toContain(`token=${token}`);
    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0][0]).toMatchObject({ detail: user });
  });

  it("clears token, user, cookie, and emits an auth event", () => {
    const listener = vi.fn();
    persistAuthSession(testToken(), user);
    window.addEventListener(AUTH_STATE_CHANGE_EVENT, listener);

    clearAuthSession();

    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("user")).toBeNull();
    expect(document.cookie).not.toContain("token=");
    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0][0]).toMatchObject({ detail: null });
  });

  it("removes invalid stored user data during sync", () => {
    localStorage.setItem("token", testToken());
    localStorage.setItem("user", "{invalid");

    expect(getStoredUser()).toBeNull();
    expect(syncAuthCookieFromStorage()).toBe(true);
    expect(localStorage.getItem("user")).toBeNull();
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("restores the cookie only for the remaining lifetime of the token", () => {
    const token = testToken(90);
    localStorage.setItem("token", token);
    localStorage.setItem("user", JSON.stringify(user));
    const cookie = vi.spyOn(document, "cookie", "set");

    expect(syncAuthCookieFromStorage()).toBe(true);
    expect(document.cookie).toContain(`token=${token}`);
    expect(cookie).toHaveBeenCalledWith(expect.stringContaining(
      `expires=${new Date(tokenExpiresAt(token)).toUTCString()}`,
    ));
    expect(syncAuthCookieFromStorage()).toBe(false);
  });

  it.each([testToken(0), testToken(-1), "invalid", "a.e30.b", "a.%.b"])(
    "never restores an expired or malformed token %s",
    (token) => {
      localStorage.setItem("token", token);
      localStorage.setItem("user", JSON.stringify(user));
      expect(getStoredUser()).toBeNull();
      expect(syncAuthCookieFromStorage()).toBe(true);
      expect(syncAuthCookieFromStorage()).toBe(false);
      expect(localStorage.getItem("token")).toBeNull();
      expect(localStorage.getItem("user")).toBeNull();
      expect(document.cookie).not.toContain("token=");
    },
  );

  it("does not replace an active session with an expired login response", () => {
    const token = testToken();
    persistAuthSession(token, user);
    expect(() => persistAuthSession(testToken(-1), user)).toThrow();
    expect(localStorage.getItem("token")).toBe(token);
  });

  it("clears a stale auth cookie when local storage has no token", () => {
    persistAuthSession(testToken(), user);
    localStorage.removeItem("token");

    expect(getStoredUser()).toBeNull();
    expect(syncAuthCookieFromStorage()).toBe(true);
    expect(document.cookie).not.toContain("token=");
  });
});
