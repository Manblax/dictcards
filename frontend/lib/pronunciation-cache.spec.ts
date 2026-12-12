import { testToken } from "../test/auth-token";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAuthSession, persistAuthSession } from "./auth";
import { DICTIONARY_SOURCE_SETTING_KEY } from "./dictionary-settings";
import * as store from "./pronunciation-store";
import {
  clearPronunciationCache,
  getCachedDictionary,
  getCachedDictionaryAudio,
  getCachedSpeech,
} from "./pronunciation-cache";

const user = { id: "one", username: "one", email: "one@example.com" };
const entry = { ipa: { uk: "/wɜːk/" }, audio: { uk: "/dictionary/audio/work" } };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe("tab pronunciation cache", () => {
  beforeEach(() => {
    clearPronunciationCache();
    persistAuthSession(testToken(8 * 86400, "token-one"), user);
    let id = 0;
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = vi.fn(() => `blob:clip-${++id}`);
      static revokeObjectURL = vi.fn();
    });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/dictionary/lookup")
      ? Response.json(entry)
      : new Response("audio", { headers: { "Content-Type": "audio/mpeg" } })));
  });
  afterEach(() => clearPronunciationCache());

  it("deduplicates normalized lookups and captures the source before starting the request", async () => {
    const first = getCachedDictionary("  Carry   ON ");
    const second = getCachedDictionary("carry on");
    expect(first).toBe(second);
    localStorage.setItem(DICTIONARY_SOURCE_SETTING_KEY, "oxford");
    expect(await first).toEqual(entry);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain("source=cambridge");
    await getCachedDictionary("carry on");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(vi.mocked(fetch).mock.calls[1][0]).toContain("source=oxford");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("stores only pronunciation data for the current user, word and dictionary", async () => {
    vi.useFakeTimers();
    const save = vi.spyOn(store, "writePronunciation");
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({
      ...entry, expiresAt: null, definitions: [{ text: "an activity" }], suggestedDefinition: "an activity",
    }));
    await getCachedDictionary("  WORK ", "oxford");
    const deadline = Date.now() + 7 * 86400000;
    expect(save).toHaveBeenCalledExactlyOnceWith(["one", "oxford", "work"], { ...entry, expiresAt: deadline });
    vi.setSystemTime(deadline - 1);
    await getCachedDictionary("work", "oxford");
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(deadline);
    await getCachedDictionary("work", "oxford");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("caps memory and persistent storage at the server deadline", async () => {
    vi.useFakeTimers();
    const expiresAt = Date.now() + 15000;
    const save = vi.spyOn(store, "writePronunciation");
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({
      ...entry, expiresAt: new Date(expiresAt).toISOString(),
    }));
    await getCachedDictionary("work");
    expect(save).toHaveBeenCalledWith(["one", "cambridge", "work"], { ...entry, expiresAt });
    vi.setSystemTime(expiresAt);
    await getCachedDictionary("work");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("expires empty results in five minutes and does not extend saved entries on read", async () => {
    vi.useFakeTimers();
    const empty = { ipa: {}, audio: {} };
    const expiresAt = Date.now() + 300000;
    const save = vi.spyOn(store, "writePronunciation");
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...empty, expiresAt: null }));
    await getCachedDictionary("work");
    expect(save).toHaveBeenCalledWith(["one", "cambridge", "work"], { ...empty, expiresAt });
    clearPronunciationCache();
    vi.setSystemTime(expiresAt - 1000);
    vi.spyOn(store, "readPronunciation").mockResolvedValueOnce({ ...empty, expiresAt });
    expect(await getCachedDictionary("work")).toEqual(empty);
    expect(save).toHaveBeenCalledTimes(1);
    vi.setSystemTime(expiresAt);
    expect(await getCachedDictionary("work")).toEqual(entry);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("never persists a token as a user key and works if IndexedDB is unavailable", async () => {
    const open = vi.fn(() => { throw new DOMException("Disabled", "SecurityError"); });
    vi.stubGlobal("indexedDB", { open });
    const save = vi.spyOn(store, "writePronunciation");
    vi.mocked(fetch).mockImplementation(async () => Response.json({ ...entry, expiresAt: null }));
    localStorage.removeItem("user");
    expect(await getCachedDictionary("work")).toEqual(entry);
    expect(open).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    persistAuthSession(testToken(3600, "token-one"), user);
    expect(await getCachedDictionary("work")).toEqual(entry);
    expect(open).toHaveBeenCalled();
    expect(await getCachedDictionary("work")).toEqual(entry);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("purges the previous account on logout and switch, retaining it on token refresh", async () => {
    const purge = vi.spyOn(store, "clearStoredPronunciations");
    persistAuthSession(testToken(3600, "refreshed"), user);
    expect(purge).not.toHaveBeenCalled();
    persistAuthSession(testToken(3600, "new"), { ...user, id: "two" });
    clearAuthSession();
    expect(purge.mock.calls).toEqual([["one"], ["two"]]);
  });

  it("does not start a lookup after logout during an IndexedDB read", async () => {
    const pending = deferred<undefined>();
    const read = vi.spyOn(store, "readPronunciation").mockReturnValueOnce(pending.promise);
    const lookup = getCachedDictionary("work");
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    clearAuthSession();
    pending.resolve(undefined);
    await expect(lookup).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("deduplicates pending downloads by absolute audio URL", async () => {
    const pending = deferred<Response>();
    vi.mocked(fetch).mockReturnValue(pending.promise);
    const first = getCachedDictionaryAudio("/dictionary/audio/work");
    const second = getCachedDictionaryAudio("http://localhost:3001/dictionary/audio/work");
    expect(first).toBe(second);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    pending.resolve(new Response("audio"));
    const clip = await first;
    expect(await getCachedDictionaryAudio("/dictionary/audio/work")).toBe(clip);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("shares TTS across dictionary preferences but preserves accent and text case", async () => {
    const first = getCachedSpeech(" Work ", "uk");
    expect(getCachedSpeech("Work", "uk")).toBe(first);
    await first;
    localStorage.setItem(DICTIONARY_SOURCE_SETTING_KEY, "oxford");
    expect(await getCachedSpeech("Work", "uk")).toBe(await first);
    await getCachedSpeech("Work", "us");
    await getCachedSpeech("work", "uk");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(init!.body as string))).toEqual([
      { text: "Work", variant: "uk" }, { text: "Work", variant: "us" }, { text: "work", variant: "uk" },
    ]);
  });

  it("retries failed lookups and downloads, including empty audio", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 502 }));
    await expect(getCachedDictionary("work")).rejects.toThrow();
    await expect(getCachedDictionary("work")).resolves.toEqual(entry);
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 502 }));
    await expect(getCachedDictionaryAudio("/work")).rejects.toThrow();
    vi.mocked(fetch).mockResolvedValueOnce(new Response(""));
    await expect(getCachedDictionaryAudio("/work")).rejects.toThrow("Empty audio");
    await getCachedDictionaryAudio("/work");
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("keeps entries on same-account token refresh and clears them on account change and logout", async () => {
    const first = await getCachedSpeech("work", "uk");
    persistAuthSession(testToken(3600, "refreshed-token"), user);
    expect(await getCachedSpeech("work", "uk")).toBe(first);
    expect(fetch).toHaveBeenCalledTimes(1);
    persistAuthSession(testToken(3600, "token-two"), { ...user, id: "two" });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(first.url);
    const second = await getCachedSpeech("work", "uk");
    expect(second.url).not.toBe(first.url);
    clearAuthSession();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(second.url);
    persistAuthSession(testToken(3600, "token-two"), { ...user, id: "two" });
    await getCachedSpeech("work", "uk");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("clears audio when another tab logs out", async () => {
    const clip = await getCachedSpeech("work", "uk");
    localStorage.removeItem("token");
    window.dispatchEvent(new StorageEvent("storage", { key: "token", storageArea: localStorage }));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(clip.url);
  });

  it("rejects late dictionary and audio responses after logout without replacing newer entries", async () => {
    const dictionary = deferred<Response>();
    const recording = deferred<Response>();
    const delay = (url: RequestInfo | URL) => String(url).includes("/dictionary/lookup")
      ? dictionary.promise : recording.promise;
    vi.mocked(fetch).mockImplementationOnce(delay).mockImplementationOnce(delay);
    const save = vi.spyOn(store, "writePronunciation");
    const pending = Promise.allSettled([getCachedDictionary("work"), getCachedSpeech("work", "uk")]);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    clearAuthSession();
    persistAuthSession(testToken(3600, "new-token"), { ...user, id: "two" });
    const newEntry = await getCachedDictionary("work");
    const newClip = await getCachedSpeech("work", "uk");
    dictionary.resolve(Response.json({ ...entry, expiresAt: null }));
    recording.resolve(new Response("old audio"));
    expect(await pending).toEqual([
      { status: "rejected", reason: expect.objectContaining({ name: "AbortError" }) },
      { status: "rejected", reason: expect.objectContaining({ name: "AbortError" }) },
    ]);
    expect(await getCachedDictionary("work")).toBe(newEntry);
    expect(await getCachedSpeech("work", "uk")).toBe(newClip);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(save).not.toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("does not start queued requests after reset", async () => {
    const pending = getCachedSpeech("work", "uk");
    clearPronunciationCache();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("releases invalid clips once and leaves replacement clips intact", async () => {
    const first = await getCachedDictionaryAudio("/work");
    first.invalidate();
    const second = await getCachedDictionaryAudio("/work");
    first.invalidate();
    expect(await getCachedDictionaryAudio("/work")).toBe(second);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith(first.url);
  });

  it("does not store data during server rendering", () => {
    vi.stubGlobal("window", undefined);
    expect(() => getCachedDictionary("work")).toThrow("only available in the browser");
    expect(fetch).not.toHaveBeenCalled();
  });
});
