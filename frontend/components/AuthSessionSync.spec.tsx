import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getModules, SessionRejectedError } from "@/lib/api";
import { getStoredUser, persistAuthSession } from "@/lib/auth";
import { testToken } from "@/test/auth-token";
import AuthSessionSync from "./AuthSessionSync";

const refresh = vi.fn();
const user = { id: "reader", username: "reader", email: "reader@example.com" };

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

describe("AuthSessionSync", () => {
  beforeEach(() => {
    refresh.mockClear();
  });

  it("refreshes the page when a valid session has lost its cookie", () => {
    const token = testToken();
    persistAuthSession(token, user);
    document.cookie = "token=; path=/; max-age=0";
    render(<AuthSessionSync />);

    expect(document.cookie).toContain(token);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("expires an open page and reschedules when the user signs in again", () => {
    vi.useFakeTimers();
    persistAuthSession(testToken(5), user);
    render(<AuthSessionSync />);
    expect(refresh).not.toHaveBeenCalled();

    act(() => persistAuthSession(testToken(20), user));
    act(() => vi.advanceTimersByTime(6000));
    expect(getStoredUser()).toEqual(user);
    expect(refresh).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(14000));
    expect(localStorage.getItem("user")).toBeNull();
    expect(localStorage.getItem("token")).toBeNull();
    expect(document.cookie).not.toContain("token=");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("cleans up on return from a suspended page even after the cookie disappears", () => {
    vi.useFakeTimers();
    persistAuthSession(testToken(10), user);
    render(<AuthSessionSync />);

    vi.setSystemTime(Date.now() + 20000);
    document.cookie = "token=; path=/; max-age=0";
    window.dispatchEvent(new Event("pageshow"));
    expect(localStorage.getItem("user")).toBeNull();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("refreshes for logout in another tab even when the shared cookie is already gone", () => {
    persistAuthSession(testToken(), user);
    render(<AuthSessionSync />);
    localStorage.clear();
    document.cookie = "token=; path=/; max-age=0";
    window.dispatchEvent(new StorageEvent("storage", { key: "token" }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("clears a session rejected by the API before its expiry", async () => {
    persistAuthSession(testToken(), user);
    render(<AuthSessionSync />);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    await expect(getModules()).rejects.toThrow(SessionRejectedError);
    expect(getStoredUser()).toBeNull();
    expect(document.cookie).not.toContain("token=");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("ignores a late rejection of a previous login", async () => {
    persistAuthSession(testToken(3600, "previous"), user);
    render(<AuthSessionSync />);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    const pending = getModules();
    persistAuthSession(testToken(3600, "next"), user);
    await expect(pending).rejects.toThrow(SessionRejectedError);
    expect(getStoredUser()).toEqual(user);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("retains the session for an empty library, a server error, and a network failure", async () => {
    persistAuthSession(testToken(), user);
    render(<AuthSessionSync />);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockRejectedValueOnce(new TypeError("offline")));
    await expect(getModules()).resolves.toEqual([]);
    await expect(getModules()).rejects.toThrow("Failed to fetch modules");
    await expect(getModules()).rejects.toThrow("offline");
    expect(getStoredUser()).toEqual(user);
    expect(refresh).not.toHaveBeenCalled();
  });
});
