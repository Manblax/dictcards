"use client";

import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { DEFAULT_EXPORT_OPTIONS, formatModuleExport } from "@/lib/module-export";
import { getStudyTerms } from "@/lib/study-scope";
import type { Term } from "@/types/module";
import ModuleExportDialog from "./ModuleExportDialog";

export default function ModuleShareButton({ title, terms }: { title: string; terms: Term[] }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [sharing, setSharing] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const starred = useSearchParams().getAll("starred");
  const starredOnly = starred.length === 1 && starred[0] === "1";
  const cards = getStudyTerms(terms, starredOnly);
  const label = starredOnly ? "Поделиться избранными карточками" : "Поделиться";

  async function share() {
    if (!navigator.share) {
      setCopyOpen(true);
      return;
    }

    // Module URLs require the owner's session. Share only the importable text.
    const data = { title, text: formatModuleExport(cards, DEFAULT_EXPORT_OPTIONS).text };
    try {
      if (navigator.canShare && !navigator.canShare(data)) {
        setCopyOpen(true);
        return;
      }
      setSharing(true);
      await navigator.share(data);
    } catch (error) {
      if (error && typeof error === "object" && "name" in error && error.name === "AbortError") return;
      setCopyOpen(true);
    } finally {
      setSharing(false);
    }
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="btn btn-square btn-ghost text-neutral-content"
        title={label}
        aria-label={label}
        disabled={!cards.length || sharing}
        onClick={share}
      >
        <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
        </svg>
      </button>
      {copyOpen && (
        <ModuleExportDialog mode="share" terms={cards} onClose={() => setCopyOpen(false)} returnFocusRef={trigger} />
      )}
    </>
  );
}
