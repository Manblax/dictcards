import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setTermFavorite, updateTerm, uploadFile } from "@/lib/api";
import type { Term } from "@/types/module";
import ModuleTermList from "./ModuleTermList";

const { refresh, search } = vi.hoisted(() => ({ refresh: vi.fn(), search: { query: "" } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }), useSearchParams: () => new URLSearchParams(search.query) }));
vi.mock("@/lib/api", () => ({
  updateTerm: vi.fn(),
  setTermFavorite: vi.fn(),
  uploadFile: vi.fn(),
  getPublicApiUrl: (path: string) => new URL(path, "http://localhost:3001").toString(),
}));
vi.mock("./PronunciationButton", () => ({ default: () => null }));

const terms: Term[] = [
  { id: "term-1", term: "hedged in", definition: "surrounded by a hedge", image: "/existing.png", isFavorite: true },
  { id: "term-2", term: "bore", definition: "to give birth to young", isFavorite: false },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function editButton(index = 1) {
  return screen.getByRole("button", { name: `Редактировать карточку ${index}` });
}

function saveButton(index = 1) {
  return screen.getByRole("button", { name: `Сохранить карточку ${index}` });
}

function field(name = "Термин", index = 1) {
  return screen.getByRole("textbox", { name: `${name} ${index}` });
}

async function openEditor(index = 1) {
  const user = userEvent.setup();
  const view = render(<ModuleTermList moduleId="module-1" initialTerms={terms} />);
  await user.click(editButton(index));
  return { user, ...view };
}

describe("inline card editing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search.query = "";
    vi.mocked(updateTerm).mockReset();
    vi.mocked(uploadFile).mockReset();
    vi.mocked(setTermFavorite).mockReset();
    vi.mocked(setTermFavorite).mockImplementation(async (_moduleId, termId, isFavorite) => ({
      ...terms.find((term) => term.id === termId)!, isFavorite,
    }));
    vi.mocked(updateTerm).mockImplementation(async (_moduleId, termId, data) => ({
      ...terms.find((term) => term.id === termId)!,
      ...data,
      image: data.image ?? undefined,
    }));
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
  });

  it("focuses the term, saves only the chosen card, and refreshes server data", async () => {
    const { user } = await openEditor();
    expect(field()).toHaveFocus();
    expect(screen.getByRole("img")).toHaveAttribute("src", "/existing.png");
    await user.clear(field());
    await user.type(field(), "hedged");
    await user.clear(field("Определение"));
    await user.type(field("Определение"), "enclosed by a hedge");
    await user.click(saveButton());

    expect(updateTerm).toHaveBeenCalledExactlyOnceWith("module-1", "term-1", {
      term: "hedged", definition: "enclosed by a hedge", image: "/existing.png",
    });
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    expect(screen.getByText("hedged")).toBeVisible();
    expect(screen.getByText("enclosed by a hedge")).toBeVisible();
    expect(screen.getByText("bore")).toBeVisible();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(editButton()).toHaveFocus();
  });

  it.each(["Escape", "button"])("cancels with %s and restores text and image", async (method) => {
    const { user } = await openEditor();
    await user.clear(field());
    await user.type(field(), "discard this");
    await user.click(screen.getByRole("button", { name: "Удалить изображение" }));
    if (method === "Escape") await user.keyboard("{Escape}");
    else await user.click(screen.getByRole("button", { name: "Отмена" }));

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByText("hedged in")).toBeVisible();
    expect(screen.getByRole("img")).toHaveAttribute("src", "/existing.png");
    expect(updateTerm).not.toHaveBeenCalled();
    expect(editButton()).toHaveFocus();
  });

  it("does not save or dismiss when clicking outside the card", async () => {
    const { user } = await openEditor();
    await user.type(field(), " changed");
    await user.click(document.body);
    expect(field()).toHaveValue("hedged in changed");
    expect(updateTerm).not.toHaveBeenCalled();
  });

  it("allows Enter to confirm input-method composition without inserting ordinary newlines", async () => {
    await openEditor();
    expect(fireEvent.keyDown(field(), { key: "Enter", isComposing: true, cancelable: true })).toBe(true);
    expect(fireEvent.keyDown(field(), { key: "Enter", isComposing: false, cancelable: true })).toBe(false);
    expect(updateTerm).not.toHaveBeenCalled();
  });

  it("cancels with Escape after focus moves outside the card", async () => {
    const { user } = await openEditor();
    await user.type(field(), " discarded");
    await user.click(document.body);
    await user.keyboard("{Escape}");
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.getByText("hedged in")).toBeVisible();
    expect(updateTerm).not.toHaveBeenCalled();
    expect(editButton()).toHaveFocus();
  });

  it("closes an unchanged draft without making a write request", async () => {
    const { user } = await openEditor();
    await user.click(saveButton());
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(updateTerm).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("waits for the current save before opening the next card", async () => {
    const pending = deferred<Term>();
    vi.mocked(updateTerm).mockReturnValueOnce(pending.promise);
    const { user } = await openEditor();
    await user.type(field(), " updated");
    await user.click(editButton(2));
    expect(saveButton()).toBeDisabled();
    expect(screen.queryByRole("textbox", { name: "Термин 2" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(saveButton()).toBeDisabled();

    await act(async () => pending.resolve({ ...terms[0], term: "hedged in updated" }));
    expect(field("Термин", 2)).toHaveFocus();
    expect(field("Термин", 2)).toHaveValue("bore");
    expect(screen.queryByRole("textbox", { name: "Термин 1" })).not.toBeInTheDocument();
    expect(screen.getByText("hedged in updated")).toBeVisible();
  });

  it("retains a failed draft, prevents switching, and allows retry", async () => {
    vi.mocked(updateTerm).mockRejectedValueOnce(new Error("offline"));
    const { user } = await openEditor();
    await user.type(field(), " updated");
    await user.click(editButton(2));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(field()).toHaveValue("hedged in updated");
    expect(screen.queryByRole("textbox", { name: "Термин 2" })).not.toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    await user.click(saveButton());
    expect(updateTerm).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    expect(screen.getByText("hedged in updated")).toBeVisible();
  });

  it("rejects two blank text fields without deleting the card, even if it has an image", async () => {
    const { user } = await openEditor();
    await user.clear(field());
    await user.type(field(), "  ");
    await user.clear(field("Определение"));
    await user.click(saveButton());
    expect(screen.getByRole("alert")).toBeVisible();
    expect(field()).toHaveValue("  ");
    expect(screen.getByRole("img")).toBeVisible();
    expect(updateTerm).not.toHaveBeenCalled();
  });

  it.each(["Термин", "Определение"])("permits an empty %s when the other text field is populated", async (emptyField) => {
    const { user } = await openEditor();
    await user.clear(field(emptyField));
    await user.click(saveButton());
    expect(updateTerm).toHaveBeenCalledTimes(1);
    expect(updateTerm).toHaveBeenCalledWith("module-1", "term-1", expect.objectContaining({
      [emptyField === "Термин" ? "term" : "definition"]: "",
    }));
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
  });

  it("uploads an added image before saving and keeps other card content", async () => {
    const pending = deferred<{ url: string }>();
    vi.mocked(uploadFile).mockReturnValueOnce(pending.promise);
    const { user } = await openEditor(2);
    const file = new File(["image"], "new.png", { type: "image/png" });
    await user.click(screen.getByRole("button", { name: "Добавить изображение" }));
    await user.upload(screen.getByLabelText("Изображение карточки"), file);
    expect(uploadFile).toHaveBeenCalledWith(file);
    expect(saveButton(2)).toBeDisabled();
    expect(updateTerm).not.toHaveBeenCalled();

    await act(async () => pending.resolve({ url: "/uploads/new.png" }));
    expect(screen.getAllByRole("img").some((img) => img.getAttribute("src") === "http://localhost:3001/uploads/new.png")).toBe(true);
    await user.click(saveButton(2));
    expect(updateTerm).toHaveBeenCalledWith("module-1", "term-2", {
      term: "bore", definition: "to give birth to young", image: "http://localhost:3001/uploads/new.png",
    });
  });

  it("replaces the current image with the uploaded URL", async () => {
    vi.mocked(uploadFile).mockResolvedValueOnce({ url: "/uploads/replacement.png" });
    const { user } = await openEditor();
    await user.click(screen.getByRole("button", { name: "Заменить изображение" }));
    await user.upload(screen.getByLabelText("Изображение карточки"), new File(["image"], "replacement.png", { type: "image/png" }));
    expect(screen.getByRole("img")).toHaveAttribute("src", "http://localhost:3001/uploads/replacement.png");
    await user.click(saveButton());
    expect(updateTerm).toHaveBeenCalledWith("module-1", "term-1", expect.objectContaining({ image: "http://localhost:3001/uploads/replacement.png" }));
  });

  it("saves image removal explicitly as null", async () => {
    const { user } = await openEditor();
    await user.click(screen.getByRole("button", { name: "Удалить изображение" }));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    await user.click(saveButton());
    expect(updateTerm).toHaveBeenCalledWith("module-1", "term-1", {
      term: "hedged in", definition: "surrounded by a hedge", image: null,
    });
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("preserves text and the previous image after upload failure and permits retry", async () => {
    vi.mocked(uploadFile).mockRejectedValueOnce(new Error("upload failed"));
    vi.mocked(uploadFile).mockResolvedValueOnce({ url: "/uploads/retry.png" });
    const { user } = await openEditor();
    await user.type(field(), " draft");
    const file = new File(["image"], "retry.png", { type: "image/png" });
    await user.upload(screen.getByLabelText("Изображение карточки"), file);
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(field()).toHaveValue("hedged in draft");
    expect(screen.getByRole("img")).toHaveAttribute("src", "/existing.png");
    expect(saveButton()).toBeEnabled();
    await user.upload(screen.getByLabelText("Изображение карточки"), file);
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("img")).toHaveAttribute("src", "http://localhost:3001/uploads/retry.png");
  });

  it("ignores a late upload after cancellation without modifying a newly opened draft", async () => {
    const pending = deferred<{ url: string }>();
    vi.mocked(uploadFile).mockReturnValueOnce(pending.promise);
    const { user } = await openEditor();
    await user.upload(screen.getByLabelText("Изображение карточки"), new File(["image"], "late.png", { type: "image/png" }));
    expect(saveButton()).toBeDisabled();
    expect(editButton(2)).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Отмена" }));
    expect(editButton()).toHaveFocus();
    await user.click(editButton(2));
    await user.type(field("Термин", 2), " draft");

    await act(async () => pending.resolve({ url: "/uploads/late.png" }));
    expect(field("Термин", 2)).toHaveValue("bore draft");
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByRole("img")).toHaveAttribute("src", "/existing.png");
    expect(updateTerm).not.toHaveBeenCalled();
  });

  it("preserves the next card's draft when refreshed server props arrive", async () => {
    const { user, rerender } = await openEditor();
    await user.type(field(), " saved");
    await user.click(editButton(2));
    await user.type(field("Термин", 2), " draft");

    rerender(<ModuleTermList moduleId="module-1" initialTerms={terms.map((term) => ({ ...term }))} />);
    expect(field("Термин", 2)).toHaveValue("bore draft");
    expect(screen.getByText("hedged in saved")).toBeVisible();

    rerender(<ModuleTermList moduleId="module-1" initialTerms={[
      { ...terms[0], term: "hedged in saved" },
      { ...terms[1] },
    ]} />);
    expect(field("Термин", 2)).toHaveValue("bore draft");
    expect(screen.getByText("hedged in saved")).toBeVisible();
    expect(updateTerm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(field("Термин", 2), { key: "Escape" });
    expect(screen.getByText("bore")).toBeVisible();
  });

  it("saves an individual star without saving the active text draft", async () => {
    const { user } = await openEditor(2);
    await user.type(field("Термин", 2), " draft");
    await user.click(screen.getByRole("button", { name: "Добавить в избранное: bore" }));
    expect(setTermFavorite).toHaveBeenCalledExactlyOnceWith("module-1", "term-2", true);
    expect(field("Термин", 2)).toHaveValue("bore draft");
    expect(screen.getByRole("button", { name: "Убрать из избранного: bore" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tab", { name: "Избранные (2)" })).toBeVisible();
    expect(updateTerm).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("blocks duplicate star writes and practice while a favorite save is pending", async () => {
    const pending = deferred<Term>();
    vi.mocked(setTermFavorite).mockReturnValueOnce(pending.promise);
    const { user } = await openEditor(2);
    await user.click(screen.getByRole("button", { name: "Добавить в избранное: bore" }));
    const star = screen.getByRole("button", { name: "Убрать из избранного: bore" });
    expect(star).toBeDisabled();
    await user.click(star);
    expect(setTermFavorite).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "card" })).toHaveAttribute("aria-disabled", "true");
    await act(async () => pending.resolve({ ...terms[1], isFavorite: true }));
    expect(star).toBeEnabled();
    expect(screen.getByRole("link", { name: "card" })).toHaveAttribute("href", "/module/module-1/card");
  });

  it("rolls back a failed star write and permits retry", async () => {
    vi.mocked(setTermFavorite).mockRejectedValueOnce(new Error("offline"));
    const { user } = await openEditor(2);
    await user.click(screen.getByRole("button", { name: "Добавить в избранное: bore" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Не удалось изменить избранное");
    expect(screen.getByRole("tab", { name: "Избранные (1)" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Добавить в избранное: bore" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Избранные (2)" })).toBeVisible();
  });

  it("does not overwrite a newer star change with an older text-save response", async () => {
    const pending = deferred<Term>();
    vi.mocked(updateTerm).mockReturnValueOnce(pending.promise);
    const { user, rerender } = await openEditor();
    await user.type(field(), " saved");
    await user.click(saveButton());
    await user.click(screen.getByRole("button", { name: "Убрать из избранного: hedged in" }));
    await act(async () => pending.resolve({ ...terms[0], term: "hedged in saved", isFavorite: true }));
    expect(screen.getByRole("button", { name: "Добавить в избранное: hedged in saved" })).toHaveAttribute("aria-pressed", "false");
    rerender(<ModuleTermList moduleId="module-1" initialTerms={terms.map((term) => ({ ...term }))} />);
    expect(screen.getByRole("button", { name: "Добавить в избранное: hedged in saved" })).toHaveAttribute("aria-pressed", "false");
  });

  it("does not overwrite saved text with an older favorite response", async () => {
    const pending = deferred<Term>();
    vi.mocked(setTermFavorite).mockReturnValueOnce(pending.promise);
    const { user } = await openEditor(2);
    await user.click(screen.getByRole("button", { name: "Добавить в избранное: bore" }));
    await user.type(field("Термин", 2), " saved");
    await user.click(saveButton(2));
    await act(async () => pending.resolve({ ...terms[1], isFavorite: true }));
    expect(screen.getByText("bore saved")).toBeVisible();
    expect(screen.getByRole("button", { name: "Убрать из избранного: bore saved" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the last star choice when a refresh from a previous toggle arrives late", async () => {
    const { user, rerender } = await openEditor(2);
    await user.click(screen.getByRole("button", { name: "Добавить в избранное: bore" }));
    await user.click(screen.getByRole("button", { name: "Убрать из избранного: bore" }));
    rerender(<ModuleTermList moduleId="module-1" initialTerms={[terms[0], { ...terms[1], isFavorite: true }]} />);
    expect(screen.getByRole("button", { name: "Добавить в избранное: bore" })).toHaveAttribute("aria-pressed", "false");
    rerender(<ModuleTermList moduleId="module-1" initialTerms={terms.map((term) => ({ ...term }))} />);
    expect(screen.getByRole("button", { name: "Добавить в избранное: bore" })).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps a failed star addition retryable after switching to the starred filter", async () => {
    const pending = deferred<Term>();
    vi.mocked(setTermFavorite).mockReturnValueOnce(pending.promise);
    const user = userEvent.setup();
    const { rerender } = render(<ModuleTermList moduleId="module-1" initialTerms={terms} />);
    await user.click(screen.getByRole("button", { name: "Добавить в избранное: bore" }));
    search.query = "starred=1";
    rerender(<ModuleTermList moduleId="module-1" initialTerms={terms} />);
    await act(async () => pending.reject(new Error("offline")));
    expect(screen.queryByRole("article", { name: "Карточка 2" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Не удалось добавить «bore» в избранное");
    await user.click(screen.getByRole("button", { name: "Повторить добавление в избранное: bore" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Убрать из избранного: bore" })).toHaveAttribute("aria-pressed", "true");
  });
});
