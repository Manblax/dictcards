"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AUTH_STATE_CHANGE_EVENT, clearAuthSession, syncAuthCookieFromStorage } from "@/lib/auth";
import { SESSION_REJECTED_EVENT, tokenExpiresAt } from "@/lib/auth-token";

export default function AuthSessionSync() {
  const router = useRouter();

  useEffect(() => {
    let timer: number | undefined;
    let lastToken = localStorage.getItem("token");

    function scheduleExpiry() {
      window.clearTimeout(timer);
      lastToken = localStorage.getItem("token");
      if (lastToken) {
        const remaining = tokenExpiresAt(lastToken) - Date.now();
        timer = window.setTimeout(sync, Math.min(remaining, 2_147_483_647));
      }
    }

    function sync() {
      const sessionChanged = lastToken !== localStorage.getItem("token");
      const cookieChanged = syncAuthCookieFromStorage();
      scheduleExpiry();
      if (cookieChanged || sessionChanged) router.refresh();
    }

    function onStorage(event: StorageEvent) {
      if (!event.key || event.key === "token" || event.key === "user") sync();
    }

    function onVisible() {
      if (!document.hidden) sync();
    }

    function onRejection() {
      clearAuthSession();
      router.refresh();
    }

    sync();
    window.addEventListener(AUTH_STATE_CHANGE_EVENT, scheduleExpiry);
    window.addEventListener(SESSION_REJECTED_EVENT, onRejection);
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(AUTH_STATE_CHANGE_EVENT, scheduleExpiry);
      window.removeEventListener(SESSION_REJECTED_EVENT, onRejection);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  return null;
}
