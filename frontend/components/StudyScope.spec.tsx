import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StudyScope, { StudyModuleLink } from "./StudyScope";

describe("StudyScope", () => {
  it("keeps scoped module links and identifies starred practice", () => {
    render(<StudyScope moduleId="module-1" moduleTitle="Words" starredOnly termCount={1}>
      <StudyModuleLink moduleId="module-1">Назад к модулю</StudyModuleLink>
    </StudyScope>);
    expect(screen.getByText(/Только избранные/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Назад к модулю" })).toHaveAttribute("href", "/module/module-1?starred=1");
  });

  it("offers term selection instead of silently rendering all-card practice when empty", () => {
    render(<StudyScope moduleId="module-1" moduleTitle="Words" starredOnly termCount={0}>
      <p>Exercise content</p>
    </StudyScope>);
    expect(screen.getByRole("heading", { name: "Нет избранных терминов" })).toBeVisible();
    expect(screen.queryByText("Exercise content")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Выбрать термины" })).toHaveAttribute("href", "/module/module-1");
    expect(screen.getByRole("link", { name: "Вернуться к модулю" })).toHaveAttribute("href", "/module/module-1?starred=1");
  });
});
