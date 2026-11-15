"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, RefObject } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getPublicApiUrl, setTermFavorite, updateTerm, uploadFile } from "@/lib/api";
import type { Term } from "@/types/module";
import PronunciationButton from "./PronunciationButton";
import ModuleStudyModes from "./ModuleStudyModes";

interface ModuleTermListProps {
  moduleId: string;
  initialTerms: Term[];
}

interface EditableValues {
  term: string;
  definition: string;
  image: string | null;
}

interface Draft {
  id: string;
  original: EditableValues;
  values: EditableValues;
}

type SavedContent = Pick<Term, "term" | "definition" | "image">;

function editableValues(term: SavedContent): EditableValues {
  return { term: term.term, definition: term.definition, image: term.image ?? null };
}

function sameValues(left: EditableValues, right: EditableValues) {
  return left.term === right.term && left.definition === right.definition && left.image === right.image;
}

export default function ModuleTermList({ moduleId, initialTerms }: ModuleTermListProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const starredValues = searchParams.getAll("starred");
  const starredOnly = starredValues.length === 1 && starredValues[0] === "1";
  const tabsId = useId();
  // Keep successful writes visible until the server refresh acknowledges them.
  // Content and favorites have independent overrides so overlapping writes cannot
  // replace each other's fields with an older API response.
  const [savedEdits, setSavedEdits] = useState<Record<string, SavedContent>>({});
  const [favoriteOverrides, setFavoriteOverrides] = useState<Record<string, boolean>>({});
  const [favoritePending, setFavoritePending] = useState<Set<string>>(new Set());
  const [favoriteErrors, setFavoriteErrors] = useState<Record<string, string>>({});
  const pendingFavoritesRef = useRef(new Set<string>());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const savingRef = useRef(false);
  const uploadingRef = useRef(false);
  const uploadVersion = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const termInputRef = useRef<HTMLTextAreaElement>(null);
  const pencilRefs = useRef(new Map<string, HTMLButtonElement>());
  const restoreFocusRef = useRef<string | null>(null);
  const allTabRef = useRef<HTMLButtonElement>(null);
  const starredTabRef = useRef<HTMLButtonElement>(null);
  const terms = initialTerms.map((term) => ({
    ...term,
    ...savedEdits[term.id],
    isFavorite: favoriteOverrides[term.id] ?? term.isFavorite ?? false,
  }));
  const starredCount = terms.filter((term) => term.isFavorite).length;
  const activeId = draft?.id;

  useEffect(() => {
    setSavedEdits((current) => {
      const pending = Object.fromEntries(Object.entries(current).filter(([id, saved]) => {
        const incoming = initialTerms.find((term) => term.id === id);
        return incoming && !sameValues(editableValues(incoming), editableValues(saved));
      }));
      return Object.keys(pending).length === Object.keys(current).length ? current : pending;
    });
  }, [initialTerms]);

  useEffect(() => {
    setFavoriteOverrides((current) => {
      const pending = Object.fromEntries(Object.entries(current).filter(([id, value]) => {
        const incoming = initialTerms.find((term) => term.id === id);
        return incoming && (pendingFavoritesRef.current.has(id) || Boolean(incoming.isFavorite) !== value);
      }));
      return Object.keys(pending).length === Object.keys(current).length ? current : pending;
    });
  }, [initialTerms]);

  useEffect(() => {
    if (activeId) termInputRef.current?.focus();
  }, [activeId]);

  useEffect(() => () => { uploadVersion.current += 1; }, []);

  useLayoutEffect(() => {
    if (!draft && !isSaving && !isUploading && restoreFocusRef.current) {
      (pencilRefs.current.get(restoreFocusRef.current) ?? starredTabRef.current)?.focus();
      restoreFocusRef.current = null;
    }
  }, [draft, isSaving, isUploading]);

  function beginEditing(term: Term) {
    const values = editableValues(term);
    setDraft({ id: term.id, original: values, values });
    setError("");
    setStatus("");
  }

  function finishEditing(id: string) {
    restoreFocusRef.current = id;
    setDraft(null);
    setError("");
  }

  const cancelEditing = useCallback(() => {
    if (!activeId || savingRef.current) return;
    // An upload may finish after cancellation or after another card is opened.
    uploadVersion.current += 1;
    uploadingRef.current = false;
    setIsUploading(false);
    setStatus("");
    restoreFocusRef.current = activeId;
    setDraft(null);
    setError("");
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      // Let an open menu or dialog handle its own Escape without discarding a draft.
      if (event.target instanceof Element && event.target.closest('dialog, [role="dialog"], [role="menu"]')) return;
      event.preventDefault();
      cancelEditing();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [activeId, cancelEditing]);

  function changeFilter(starred: boolean) {
    const url = new URL(window.location.href);
    if (starred) url.searchParams.set("starred", "1");
    else url.searchParams.delete("starred");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  async function toggleFavorite(term: Term) {
    if (pendingFavoritesRef.current.has(term.id)) return;
    const nextValue = !term.isFavorite;
    pendingFavoritesRef.current.add(term.id);
    setFavoritePending(new Set(pendingFavoritesRef.current));
    setFavoriteOverrides((current) => ({ ...current, [term.id]: nextValue }));
    setFavoriteErrors((current) => ({ ...current, [term.id]: "" }));
    if (starredOnly && !nextValue && activeId !== term.id) starredTabRef.current?.focus();
    try {
      const saved = await setTermFavorite(moduleId, term.id, nextValue);
      setFavoriteOverrides((current) => ({ ...current, [term.id]: Boolean(saved.isFavorite) }));
      setStatus(nextValue ? "Карточка добавлена в избранное." : "Карточка убрана из избранного.");
      router.refresh();
    } catch {
      setFavoriteOverrides((current) => ({ ...current, [term.id]: Boolean(term.isFavorite) }));
      setFavoriteErrors((current) => ({ ...current, [term.id]: "Не удалось изменить избранное. Нажмите звезду, чтобы повторить." }));
    } finally {
      pendingFavoritesRef.current.delete(term.id);
      setFavoritePending(new Set(pendingFavoritesRef.current));
    }
  }

  function changeValue<Field extends keyof EditableValues>(field: Field, value: EditableValues[Field]) {
    setDraft((current) => current ? {
      ...current,
      values: { ...current.values, [field]: value },
    } : null);
    setError("");
  }

  async function saveDraft() {
    if (!draft || savingRef.current || uploadingRef.current) return false;
    if (!draft.values.term.trim() && !draft.values.definition.trim()) {
      setError("Введите термин или определение.");
      termInputRef.current?.focus();
      return false;
    }
    if (sameValues(draft.values, draft.original)) return true;

    savingRef.current = true;
    setIsSaving(true);
    setError("");
    setStatus("");
    try {
      const saved = await updateTerm(moduleId, draft.id, draft.values);
      setSavedEdits((current) => ({
        ...current,
        [saved.id]: { term: saved.term, definition: saved.definition, image: saved.image },
      }));
      setStatus("Карточка сохранена.");
      router.refresh();
      return true;
    } catch {
      setError("Не удалось сохранить карточку. Нажмите карандаш, чтобы повторить.");
      return false;
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  async function handlePencil(term: Term) {
    if (savingRef.current || uploadingRef.current) return;
    if (!draft) {
      beginEditing(term);
      return;
    }
    if (!await saveDraft()) return;
    if (draft.id === term.id) finishEditing(term.id);
    else beginEditing(term);
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !draft || savingRef.current || uploadingRef.current) return;
    if (!file.type.startsWith("image/")) {
      setError("Выберите файл изображения.");
      return;
    }

    const version = ++uploadVersion.current;
    const cardId = draft.id;
    uploadingRef.current = true;
    setIsUploading(true);
    setError("");
    try {
      const { url } = await uploadFile(file);
      if (uploadVersion.current !== version) return;
      const image = getPublicApiUrl(url);
      setDraft((current) => current?.id === cardId ? {
        ...current, values: { ...current.values, image },
      } : current);
    } catch {
      if (uploadVersion.current === version) {
        setError("Не удалось загрузить изображение. Попробуйте ещё раз.");
      }
    } finally {
      if (uploadVersion.current === version) {
        uploadingRef.current = false;
        setIsUploading(false);
      }
    }
  }

  return (
    <div>
      <ModuleStudyModes moduleId={moduleId} starredOnly={starredOnly} disabled={favoritePending.size > 0 || (starredOnly && starredCount === 0)} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-[var(--app-text-strong)] sm:text-xl">Термины в этом модуле ({terms.length})</h2>
        <div
          role="tablist"
          aria-label="Показать термины"
          className="flex max-w-full gap-4 border-b border-[var(--app-border)]"
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? false : event.key === "End" ? true : !starredOnly;
            changeFilter(next);
            (next ? starredTabRef : allTabRef).current?.focus();
          }}
        >
          {([false, true] as const).map((starred) => (
            <button
              key={String(starred)}
              ref={starred ? starredTabRef : allTabRef}
              type="button"
              role="tab"
              id={`${tabsId}-${starred ? "starred" : "all"}`}
              aria-controls={`${tabsId}-terms`}
              aria-selected={starredOnly === starred}
              tabIndex={starredOnly === starred ? 0 : -1}
              onClick={() => changeFilter(starred)}
              className={`min-h-11 border-b-2 px-1 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[var(--app-focus)] ${starredOnly === starred ? "border-[var(--app-focus)] text-[var(--app-text-strong)]" : "border-transparent text-neutral-content"}`}
            >
              {starred ? `Избранные (${starredCount})` : `Все (${terms.length})`}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" id={`${tabsId}-terms`} aria-labelledby={`${tabsId}-${starredOnly ? "starred" : "all"}`} className="space-y-3">
      {starredOnly && terms.filter((term) => !term.isFavorite && term.id !== activeId && favoriteErrors[term.id]).map((term) => (
        <div key={term.id} role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-error/60 p-4 text-sm text-error">
          <p className="min-w-0 [overflow-wrap:anywhere]">Не удалось добавить «{term.term}» в избранное.</p>
          <button type="button" className="btn btn-ghost btn-sm" aria-label={`Повторить добавление в избранное: ${term.term}`} onClick={() => void toggleFavorite(term)}>
            Повторить
          </button>
        </div>
      ))}
      {starredOnly && starredCount === 0 && (
        <p className="rounded-2xl bg-base-200 p-5 text-neutral-content">
          Пока нет избранных карточек. Откройте «Все» и отметьте нужные карточки звездой.
        </p>
      )}
      {terms.map((term, index) => {
        const active = draft?.id === term.id;
        if (starredOnly && !term.isFavorite && !active) return null;
        const values = active ? draft.values : editableValues(term);
        const busy = isSaving || isUploading;
        const errorId = `term-error-${term.id}`;
        return (
          <article
            key={term.id}
            aria-label={`Карточка ${index + 1}`}
            className="rounded-2xl bg-[var(--app-panel-strong)] text-[var(--app-text-strong)] sm:rounded-3xl"
          >
            <div className="module-term-body min-w-0 p-4 sm:p-6">
              <div className="mb-5 flex min-w-0 flex-wrap items-center justify-end gap-1 sm:mb-6 sm:gap-2">
                {active && (
                  <button type="button" className="btn btn-ghost btn-sm mr-auto" disabled={isSaving} onClick={cancelEditing}>
                    Отмена
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`${term.isFavorite ? "Убрать из избранного" : "Добавить в избранное"}: ${term.term}`}
                  title={term.isFavorite ? "Убрать из избранного" : "Добавить в избранное"}
                  aria-pressed={term.isFavorite}
                  aria-busy={favoritePending.has(term.id)}
                  disabled={favoritePending.has(term.id)}
                  onClick={() => void toggleFavorite(term)}
                  className={`btn btn-ghost btn-circle shrink-0 ${term.isFavorite ? "text-warning" : "text-[var(--app-text-strong)]"}`}
                >
                  <svg aria-hidden="true" className="h-5 w-5" fill={term.isFavorite ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.196-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118L2.77 10.08c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674Z" />
                  </svg>
                </button>
                <PronunciationButton term={term.term} showTranscription />
                <button
                  ref={(button) => {
                    if (button) pencilRefs.current.set(term.id, button);
                    else pencilRefs.current.delete(term.id);
                  }}
                  type="button"
                  aria-label={`${active ? "Сохранить" : "Редактировать"} карточку ${index + 1}`}
                  title={active ? "Сохранить карточку" : "Редактировать карточку"}
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => void handlePencil(term)}
                  className={`btn btn-ghost btn-circle shrink-0 ${active ? "text-warning ring-2 ring-[var(--app-focus)]" : "text-[var(--app-text-strong)]"}`}
                >
                  {active && isSaving ? <span aria-hidden="true" className="loading loading-spinner loading-sm" /> : <PencilIcon />}
                </button>
              </div>

              {starredOnly && active && !term.isFavorite && (
                <p className="mb-3 text-sm text-neutral-content">Редактирование — карточка не в избранном</p>
              )}

              <div className="module-term-fields grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,4fr)] xl:gap-6">
                <div className="min-w-0 border-b border-[var(--app-divider)] pb-5 xl:border-b-0 xl:border-r xl:pb-0 xl:pr-6">
                  {active ? (
                    <InlineTextField
                      inputRef={termInputRef}
                      label={`Термин ${index + 1}`}
                      value={values.term}
                      disabled={isSaving}
                      errorId={error ? errorId : undefined}
                      onChange={(value) => changeValue("term", value)}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere] sm:text-lg">{values.term}</p>
                  )}
                  {values.image && (
                    <img src={values.image} alt={`Изображение: ${values.term || "карточка"}`} className="mt-3 max-h-52 w-60 max-w-full rounded object-contain object-left" />
                  )}
                  {active && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button type="button" className="btn btn-ghost btn-sm h-auto min-h-9 whitespace-normal text-left" disabled={busy} onClick={() => fileInputRef.current?.click()}>
                        {values.image ? "Заменить изображение" : "Добавить изображение"}
                      </button>
                      {values.image && (
                        <button type="button" className="btn btn-ghost btn-sm h-auto min-h-9 whitespace-normal text-error" disabled={busy} onClick={() => changeValue("image", null)}>
                          Удалить изображение
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  {active ? (
                    <InlineTextField
                      label={`Определение ${index + 1}`}
                      value={values.definition}
                      disabled={isSaving}
                      errorId={error ? errorId : undefined}
                      onChange={(value) => changeValue("definition", value)}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere] sm:text-lg">{values.definition}</p>
                  )}
                </div>
              </div>
              {active && error && <p id={errorId} role="alert" className="mt-4 text-sm text-error">{error}</p>}
              {favoriteErrors[term.id] && <p role="alert" className="mt-4 text-sm text-error">{favoriteErrors[term.id]}</p>}
              {active && busy && <p role="status" className="mt-4 text-sm">{isUploading ? "Загрузка изображения…" : "Сохранение…"}</p>}
            </div>
          </article>
        );
      })}
      </div>
      <input ref={fileInputRef} type="file" accept="image/*" aria-label="Изображение карточки" className="hidden" onChange={(event) => void handleFileChange(event)} />
      <p role="status" className="sr-only">{status}</p>
    </div>
  );
}

function InlineTextField({ value, label, onChange, disabled, inputRef, errorId }: {
  value: string;
  label: string;
  onChange: (value: string) => void;
  disabled: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  errorId?: string;
}) {
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? ownRef;
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    const resize = () => {
      field.style.height = "0px";
      field.style.height = `${field.scrollHeight + 4}px`;
    };
    resize();
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== field.clientWidth) {
        width = field.clientWidth;
        resize();
      }
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [value, ref]);

  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={label}
      aria-describedby={errorId}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
      }}
      className="block max-h-96 min-h-11 w-full resize-none rounded-none border-0 border-b-2 border-[var(--app-text-strong)] bg-transparent px-0 py-1 text-base leading-relaxed text-[var(--app-text-strong)] outline-none [overflow-wrap:anywhere] focus:border-warning focus:shadow-[0_2px_0_var(--color-warning)] disabled:opacity-60 sm:text-lg"
    />
  );
}

function PencilIcon() {
  return (
    <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="m15.232 5.232 3.536 3.536m-2.036-5.036a2.5 2.5 0 0 1 3.536 3.536L6.5 21.036H3v-3.572L16.732 3.732Z" />
    </svg>
  );
}
