import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ModuleStudyModes from "./ModuleStudyModes";

describe("ModuleStudyModes", () => {
  it("launches every mode with the starred-only scope", () => {
    render(<ModuleStudyModes moduleId="module-1" starredOnly />);
    for (const mode of ["card", "learn", "test", "write", "spell"]) {
      expect(screen.getByRole("link", { name: mode })).toHaveAttribute("href", `/module/module-1/${mode}?starred=1`);
    }
  });

  it("does not expose navigable links when the selection cannot start", () => {
    const { container } = render(<ModuleStudyModes moduleId="module-1" starredOnly disabled />);
    expect(container.querySelectorAll("a")).toHaveLength(0);
    for (const control of screen.getAllByRole("link")) {
      expect(control).toHaveAttribute("aria-disabled", "true");
    }
  });

  it("places the spell link immediately after write", () => {
    const { container } = render(<ModuleStudyModes moduleId="module-1" />);
    const controls = Array.from(container.querySelectorAll("button, a"));

    expect(controls.map((control) => control.textContent?.trim())).toEqual([
      "card",
      "learn",
      "test",
      "write",
      "spell",
    ]);
    expect(screen.getByRole("link", { name: "card" })).toHaveAttribute(
      "href",
      "/module/module-1/card",
    );
    expect(screen.getByRole("link", { name: "learn" })).toHaveAttribute(
      "href",
      "/module/module-1/learn",
    );
    expect(screen.getByRole("link", { name: "test" })).toHaveAttribute(
      "href",
      "/module/module-1/test",
    );
    expect(screen.getByRole("link", { name: "write" })).toHaveAttribute(
      "href",
      "/module/module-1/write",
    );
    expect(screen.getByRole("link", { name: "spell" })).toHaveAttribute(
      "href",
      "/module/module-1/spell",
    );
  });
});
