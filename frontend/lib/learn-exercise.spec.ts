import { beforeEach, describe, expect, it } from "vitest";

import type { Term } from "@/types/module";
import {
  continueLearnExercise,
  createInitialLearnState,
  createLearnStageQueue,
  getLearnMasteryCount,
  getLearnMasteryTotal,
  getLearnProgress,
  getLearnSessionStorageKey,
  loadLearnSession,
  saveLearnSession,
  startNextLearnStage,
  submitLearnAnswer,
  type LearnExerciseState,
} from "./learn-exercise";

const terms: Term[] = Array.from({ length: 8 }, (_, index) => ({
  id: `term-${index + 1}`,
  term: `Word ${index + 1}`,
  definition: `Definition ${index + 1}`,
}));

function finishStage(state: LearnExerciseState, missedId?: string) {
  for (const question of state.queue) {
    const term = terms.find(({ id }) => id === question.termId)!;
    state = continueLearnExercise(submitLearnAnswer(
      state, term, term.id === missedId ? "wrong" : term.term,
    ));
  }
  return state;
}

describe("learn exercise state", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("starts with up to seven multiple-choice questions", () => {
    const state = createInitialLearnState(terms, () => 0.999);

    expect(state.queue).toHaveLength(7);
    expect(state.queue.every((question) => question.mode === "choice")).toBe(
      true,
    );
    expect(
      state.queue.every(
        (question) =>
          question.optionTermIds.length === 4 &&
          question.optionTermIds.includes(question.termId),
      ),
    ).toBe(true);
  });

  it("records correct and unsure answers and updates mastery and streak", () => {
    let state = createInitialLearnState(terms, () => 0.999);
    const firstTerm = terms.find(
      (term) => term.id === state.queue[0].termId,
    )!;

    state = submitLearnAnswer(state, firstTerm, `  ${firstTerm.term}  `);

    expect(state.feedback?.isCorrect).toBe(true);
    expect(state.mastery[firstTerm.id]).toBe(1);
    expect(state.streak).toBe(1);

    state = continueLearnExercise(state);
    const secondTerm = terms.find(
      (term) => term.id === state.queue[1].termId,
    )!;
    state = submitLearnAnswer(state, secondTerm, "", true);

    expect(state.feedback).toMatchObject({
      isCorrect: false,
      wasUnsure: true,
    });
    expect(state.mastery[secondTerm.id]).toBe(0);
    expect(state.streak).toBe(0);
  });

  it("mixes new choice questions with written practice after a stage", () => {
    const mastery = Object.fromEntries(
      terms.map((term, index) => [term.id, index < 4 ? 1 : 0]),
    );
    const queue = createLearnStageQueue(terms, mastery, () => 0.999);

    expect(queue).toHaveLength(7);
    expect(queue.filter((question) => question.mode === "choice")).toHaveLength(
      3,
    );
    expect(
      queue.filter((question) => question.mode === "written"),
    ).toHaveLength(4);
  });

  it("finishes five terms in exactly five choices and five written answers", () => {
    const five = terms.slice(0, 5);
    let state = createInitialLearnState(five);
    expect(getLearnMasteryTotal(five.length)).toBe(10);
    expect(state.queue.map(({ mode }) => mode)).toEqual(Array(5).fill("choice"));
    state = finishStage(state);
    expect(getLearnMasteryCount(state)).toBe(5);
    expect(getLearnProgress(state, five.length)).toBe(50);
    expect(state.completed).toBe(false);

    state = startNextLearnStage(state, five);
    expect(state.queue.map(({ mode }) => mode)).toEqual(Array(5).fill("written"));
    state = finishStage(state);
    expect(state.completed).toBe(true);
    expect(getLearnMasteryCount(state)).toBe(10);
    expect(getLearnProgress(state, five.length)).toBe(100);
    expect(startNextLearnStage(state, five)).toBe(state);
  });

  it("only retries the missed written answer at 9/10", () => {
    const five = terms.slice(0, 5);
    const choices = finishStage(createInitialLearnState(five));
    const written = finishStage(startNextLearnStage(choices, five), five[2].id);
    expect(getLearnMasteryCount(written)).toBe(9);
    expect(getLearnProgress(written, five.length)).toBe(90);
    const retry = startNextLearnStage(written, five);
    expect(retry.queue).toEqual([{ termId: five[2].id, mode: "written", optionTermIds: [] }]);
    expect(finishStage(retry).completed).toBe(true);
  });

  it.each([1, 2, 3])("does not duplicate written questions when only %i terms are available", (count) => {
    const state = createInitialLearnState(terms.slice(0, count));
    expect(state.queue.every(({ mode }) => mode === "written")).toBe(true);
    expect(getLearnMasteryTotal(count)).toBe(count);
    expect(finishStage(state).completed).toBe(true);
  });

  it("uses each mode once per term across mixed seven-question stages", () => {
    let state = createInitialLearnState(terms, () => 0);
    for (let stage = 0; stage < 3; stage++) {
      state = finishStage(state);
      if (!state.completed) state = startNextLearnStage(state, terms, () => 0);
    }
    expect(state.completed).toBe(true);
    const answers = state.history.flatMap(({ attempts }) => attempts);
    for (const { id } of terms) {
      expect(answers.filter(({ termId }) => termId === id).map(({ mode }) => mode))
        .toEqual(["choice", "written"]);
    }
  });

  it("keeps earned progress and removes duplicate questions from an old third stage", () => {
    const five = terms.slice(0, 5);
    const choices = finishStage(createInitialLearnState(five));
    const written = finishStage(startNextLearnStage(choices, five), five[2].id);
    const legacy = {
      ...written,
      stageNumber: 3,
      currentIndex: 0,
      currentStageAttempts: [],
      stageComplete: false,
    };
    const key = getLearnSessionStorageKey("lesson");
    const payload = { version: 1, fingerprint: JSON.stringify(five), state: legacy };
    sessionStorage.setItem(key, JSON.stringify(payload));

    const restored = loadLearnSession(sessionStorage, "lesson", five)!;
    expect(getLearnMasteryCount(restored)).toBe(9);
    expect(restored.queue.map(({ termId }) => termId)).toEqual([five[2].id]);
    expect(finishStage(restored).completed).toBe(true);
  });

  it("recognizes an old session with two or three successes per word as finished", () => {
    const five = terms.slice(0, 5);
    const choices = finishStage(createInitialLearnState(five));
    const written = finishStage(startNextLearnStage(choices, five));
    const legacy = {
      ...written, completed: false, mastery: { ...written.mastery, [five[0].id]: 3 },
    };
    sessionStorage.setItem(getLearnSessionStorageKey("lesson"), JSON.stringify({
      version: 1, fingerprint: JSON.stringify(five), state: legacy,
    }));

    const restored = loadLearnSession(sessionStorage, "lesson", five)!;
    expect(restored.completed).toBe(true);
    expect(restored.mastery).toEqual(written.mastery);
    expect(getLearnMasteryCount(restored)).toBe(10);
  });

  it("saves and restores a valid session", () => {
    const state = createInitialLearnState(terms, () => 0.999);

    saveLearnSession(sessionStorage, "module-1", terms, state);

    expect(loadLearnSession(sessionStorage, "module-1", terms)).toEqual(state);
  });

  it.each([
    ["corrupted JSON", "not-json"],
    ["outdated payload", JSON.stringify({ version: 0 })],
  ])("discards %s", (_label, storedValue) => {
    const key = getLearnSessionStorageKey("module-1");
    sessionStorage.setItem(key, storedValue);

    expect(loadLearnSession(sessionStorage, "module-1", terms)).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it("discards progress when module terms change", () => {
    const state = createInitialLearnState(terms, () => 0.999);
    saveLearnSession(sessionStorage, "module-1", terms, state);

    expect(
      loadLearnSession(sessionStorage, "module-1", [
        ...terms.slice(0, -1),
        { ...terms.at(-1)!, definition: "Changed" },
      ]),
    ).toBeNull();
  });
});
