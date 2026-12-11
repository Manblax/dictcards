import type { DictionaryLookupResult } from "./api";
import type { DictionarySourcePreference } from "./dictionary-settings";

export type Pronunciation = Pick<DictionaryLookupResult, "ipa" | "audio">;
export type PronunciationKey = [userId: string, source: DictionarySourcePreference, word: string];
export type StoredPronunciation = Pronunciation & { expiresAt: number };

const STORE = "pronunciations";
let connection: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("dictcards-pronunciation", 1);
    let abandoned = false;
    const giveUp = () => {
      abandoned = true;
      clearTimeout(timer);
      reject(new Error("Pronunciation storage unavailable"));
    };
    // A browser waiting indefinitely for storage must not stall all visible cards.
    const timer = setTimeout(giveUp, 1500);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE).createIndex("expiresAt", "expiresAt");
    };
    request.onerror = request.onblocked = giveUp;
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      if (abandoned) {
        db.close();
        return;
      }
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      db.onclose = () => { connection = undefined; };
      resolve(db);

      // Reclaim expired words even if they are never requested again.
      const store = db.transaction(STORE, "readwrite").objectStore(STORE);
      const expired = store.index("expiresAt").openKeyCursor(IDBKeyRange.upperBound(Date.now()));
      expired.onsuccess = () => {
        const cursor = expired.result;
        if (!cursor) return;
        store.delete(cursor.primaryKey);
        cursor.continue();
      };
    };
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  try {
    if (typeof indexedDB === "undefined") return;
    const db = await openDatabase();
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = operation(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // Private browsing, disabled storage and quota failures must not block playback.
    return undefined;
  }
}

function isPronunciation(value: StoredPronunciation | undefined): value is StoredPronunciation {
  return !!value?.ipa && typeof value.ipa === "object" &&
    !!value.audio && typeof value.audio === "object" && Number.isFinite(value.expiresAt) &&
    (["uk", "us"] as const).every(accent => {
      const ipa = value.ipa[accent];
      const url = value.audio[accent];
      return (ipa === undefined || typeof ipa === "string") &&
        (url === undefined || (typeof url === "string" && /^\/dictionary\/audio\/[a-zA-Z0-9_-]+$/.test(url)));
    });
}

export async function readPronunciation(key: PronunciationKey) {
  const saved = await run<StoredPronunciation>("readonly", store => store.get(key));
  if (isPronunciation(saved) && saved.expiresAt > Date.now()) return saved;
}

export function writePronunciation(key: PronunciationKey, value: StoredPronunciation) {
  if (isPronunciation(value) && value.expiresAt > Date.now()) {
    const { ipa, audio, expiresAt } = value;
    return run("readwrite", store => store.put({
      ipa: { uk: ipa.uk, us: ipa.us },
      audio: { uk: audio.uk, us: audio.us },
      expiresAt,
    }, key));
  }
}

export function removePronunciation(key: PronunciationKey) {
  return run("readwrite", store => store.delete(key));
}

export function clearStoredPronunciations(userId: string) {
  // All source strings sort below the array at the upper end of this key range.
  return run("readwrite", store => store.delete(IDBKeyRange.bound([userId], [userId, []])));
}
