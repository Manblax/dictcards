import type { Term } from "@/types/module";

export interface StudySearchParams {
  starred?: string | string[];
}

export function isStarredStudy(params: StudySearchParams) {
  return params.starred === "1";
}

export function getStudyTerms(terms: Term[], starredOnly: boolean) {
  return starredOnly ? terms.filter((term) => term.isFavorite) : terms;
}

export function getStudyHref(moduleId: string, starredOnly = false, mode?: string) {
  return `/module/${encodeURIComponent(moduleId)}${mode ? `/${mode}` : ""}${starredOnly ? "?starred=1" : ""}`;
}

// Preserve existing all-card sessions while keeping starred practice independent.
export function getStudySessionId(moduleId: string, starredOnly = false) {
  return starredOnly ? `${moduleId}:starred` : moduleId;
}

export function getStudyTermsRevision(terms: Term[]) {
  return JSON.stringify(terms.map(({ id, term, definition }) => ({ id, term, definition })));
}
