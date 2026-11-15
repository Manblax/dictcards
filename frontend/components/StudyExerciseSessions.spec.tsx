import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import CardExercise from "./CardExercise";
import LearnExercise from "./LearnExercise";
import TestExercise from "./TestExercise";
import WriteExercise from "./WriteExercise";
import SpellExercise from "./SpellExercise";

vi.mock("@/hooks/usePronunciation", () => ({ usePronunciation: () => ({ status: "idle", message: null, play: vi.fn() }) }));

const terms = [{ id: "a", term: "apple", definition: "a fruit", isFavorite: true }];

describe.each([
  ["card", CardExercise], ["learn", LearnExercise], ["test", TestExercise], ["write", WriteExercise], ["spell", SpellExercise],
] as const)("%s starred practice", (mode, Exercise) => {
  it("writes a separate session and returns to the starred view", async () => {
    const allKey = `dictcards:${mode}:module-1`;
    const starredKey = `${allKey}:starred`;
    sessionStorage.setItem(allKey, "existing-all-card-progress");
    render(<Exercise moduleId="module-1" moduleTitle="Words" terms={terms} starredOnly />);
    if (mode === "test") await userEvent.click(await screen.findByRole("button", { name: "Начать test" }));
    await waitFor(() => expect(sessionStorage.getItem(starredKey)).not.toBeNull());
    expect(sessionStorage.getItem(allKey)).toBe("existing-all-card-progress");
    expect(screen.getByText(/Только избранные/)).toBeVisible();
    expect(screen.getByRole("link", { name: /к модулю/i })).toHaveAttribute("href", "/module/module-1?starred=1");
  });

  it("preserves transient work when only favorite or image metadata changes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Exercise moduleId="module-1" moduleTitle="Words" terms={terms} />);
    if (mode === "card") {
      await user.click(await screen.findByRole("button", { name: "Показать определение" }));
    } else if (mode === "test") {
      await user.click(await screen.findByRole("checkbox", { name: "Верно — неверно" }));
    } else {
      const label = mode === "learn" ? "Ваш ответ" : mode === "spell" ? "Введите, что слышите" : "Введите ответ";
      await user.type(await screen.findByLabelText(label), "unfinished answer");
    }
    rerender(<Exercise moduleId="module-1" moduleTitle="Words" terms={[{ ...terms[0], isFavorite: false, image: "/new.png" }]} />);
    if (mode === "card") {
      expect(screen.getByRole("button", { name: "Показать термин" })).toBeVisible();
      expect(screen.getByAltText("")).toHaveAttribute("src", "/new.png");
    } else if (mode === "test") {
      expect(screen.getByRole("checkbox", { name: "Верно — неверно" })).not.toBeChecked();
    } else {
      const label = mode === "learn" ? "Ваш ответ" : mode === "spell" ? "Введите, что слышите" : "Введите ответ";
      expect(screen.getByLabelText(label)).toHaveValue("unfinished answer");
    }
  });
});

it("starts a fresh exercise when the selected content actually changes", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<WriteExercise moduleId="module-1" moduleTitle="Words" terms={terms} starredOnly />);
  await user.type(await screen.findByLabelText("Введите ответ"), "old draft");
  rerender(<WriteExercise moduleId="module-1" moduleTitle="Words" terms={[{ ...terms[0], definition: "a new meaning" }]} starredOnly />);
  expect(await screen.findByLabelText("Введите ответ")).toHaveValue("");
  expect(screen.getByText("a new meaning")).toBeVisible();
});
