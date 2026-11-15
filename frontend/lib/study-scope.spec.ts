import { describe, expect, it } from "vitest";
import { getStudyHref, getStudySessionId, getStudyTerms, isStarredStudy } from "./study-scope";
import { createInitialCardState, loadCardSession, rateCurrentCard, saveCardSession } from "./card-exercise";
import { createInitialLearnState } from "./learn-exercise";
import { createDefaultTestSettings, createTestExerciseState } from "./test-exercise";

const terms = [
  { id: "a", term: "apple", definition: "a fruit", isFavorite: true },
  { id: "b", term: "book", definition: "pages bound together", isFavorite: false },
];

describe("starred study scope", () => {
  it("selects only explicitly starred terms without falling back to the whole module", () => {
    expect(getStudyTerms(terms, true)).toEqual([terms[0]]);
    expect(getStudyTerms([{ ...terms[0], isFavorite: false }], true)).toEqual([]);
    expect(getStudyTerms(terms, false)).toBe(terms);
    expect(isStarredStudy({ starred: "1" })).toBe(true);
    expect(isStarredStudy({ starred: "0" })).toBe(false);
    expect(isStarredStudy({ starred: ["1", "0"] })).toBe(false);
  });

  it("keeps all-card session storage independent even when every card is starred", () => {
    const allId = getStudySessionId("module-1");
    const starredId = getStudySessionId("module-1", true);
    const all = rateCurrentCard(createInitialCardState(terms), "known");
    const starred = createInitialCardState(terms);
    saveCardSession(sessionStorage, allId, terms, all);
    saveCardSession(sessionStorage, starredId, terms, starred);
    expect(allId).toBe("module-1");
    expect(loadCardSession(sessionStorage, allId, terms)?.currentIndex).toBe(1);
    expect(loadCardSession(sessionStorage, starredId, terms)?.currentIndex).toBe(0);
  });

  it("keeps the query on navigation and leaves ordinary links unchanged", () => {
    expect(getStudyHref("module-1", true)).toBe("/module/module-1?starred=1");
    expect(getStudyHref("module-1", true, "learn")).toBe("/module/module-1/learn?starred=1");
    expect(getStudyHref("module-1", false, "learn")).toBe("/module/module-1/learn");
  });

  it("can practice a single starred term in learn and test without unstarred distractors", () => {
    const selected = getStudyTerms(terms, true);
    const learn = createInitialLearnState(selected);
    expect(learn.queue).toEqual([{ termId: "a", mode: "written", optionTermIds: [] }]);
    const test = createTestExerciseState(selected, createDefaultTestSettings(selected));
    expect(test.questions).toHaveLength(1);
    expect(test.questions[0]).toMatchObject({ termId: "a", type: "written", optionTermIds: [] });
  });
});
