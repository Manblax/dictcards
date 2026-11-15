import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function fitsWidth(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(page.viewportSize()!.width);
}

test.beforeEach(async ({ page }) => {
  await page.context().addCookies([{ name: "token", value: "responsive-test", url: "http://127.0.0.1:3100" }]);
  await page.addInitScript(() => {
    localStorage.setItem("token", "responsive-test");
    localStorage.setItem("user", JSON.stringify({ id: "test", username: "responsive_tester", email: "responsive@example.com" }));
  });
  await page.goto(`/module/inline-${randomUUID()}`);
});

test("pencil saves one card, switching retains the new draft, and cancellation restores content", async ({ page }) => {
  const editFirst = page.getByRole("button", { name: "Редактировать карточку 1", exact: true });
  await editFirst.focus();
  await page.keyboard.press("Enter");
  const term = page.getByRole("textbox", { name: "Термин 1", exact: true });
  const definition = page.getByRole("textbox", { name: "Определение 1", exact: true });
  await expect(term).toBeFocused();
  await term.fill("keep going");
  await definition.fill("Continue an activity despite obstacles.");
  await page.getByRole("button", { name: "Редактировать карточку 2", exact: true }).click();
  const secondTerm = page.getByRole("textbox", { name: "Термин 2", exact: true });
  await expect(secondTerm).toBeFocused();
  await secondTerm.fill("unsaved second draft");

  // The server refresh after the first save must not replace the second draft.
  await expect(page.locator(".module-term-body").first()).toContainText("keep going");
  await expect(secondTerm).toHaveValue("unsaved second draft");
  await page.keyboard.press("Escape");
  await expect(secondTerm).toBeHidden();
  await expect(page.locator(".module-term-body").nth(1)).toContainText("look up");

  await editFirst.click();
  await term.fill("cancel this change");
  await page.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(page.locator(".module-term-body").first()).toContainText("keep going");

  await editFirst.click();
  await definition.fill("Keep doing something.");
  await page.getByRole("button", { name: "Сохранить карточку 1", exact: true }).click();
  await expect(editFirst).toBeVisible();
  await page.getByRole("button", { name: "Действия с модулем", exact: true }).click();
  await page.getByRole("menuitem", { name: "Экспортировать", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Содержание модуля", exact: true }))
    .toHaveValue(/^keep going\tKeep doing something\./);
  await page.getByRole("button", { name: "Закрыть экспорт", exact: true }).click();
  await page.reload();
  await expect(page.locator(".module-term-body").first()).toContainText("Keep doing something.");
  await expect(page.locator(".module-term-body").nth(1)).toContainText("look up");
  await fitsWidth(page);
});

test("images can be added, replaced, and removed with persistence after reload", async ({ page }) => {
  const editFirst = page.getByRole("button", { name: "Редактировать карточку 1", exact: true });
  const saveFirst = page.getByRole("button", { name: "Сохранить карточку 1", exact: true });
  const image = page.locator(".module-term-body").first().locator("img");
  const upload = page.getByLabel("Изображение карточки", { exact: true });
  const imageFile = { name: "card.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") };

  await editFirst.click();
  await expect(page.getByRole("button", { name: "Добавить изображение", exact: true })).toBeVisible();
  await upload.setInputFiles(imageFile);
  await expect(image).toBeVisible();
  await expect(saveFirst).toBeEnabled();
  const firstImageUrl = await image.getAttribute("src");
  await saveFirst.click();
  await expect(editFirst).toBeVisible();
  await page.reload();
  await expect(image).toHaveAttribute("src", firstImageUrl!);
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);

  await editFirst.click();
  await expect(page.getByRole("button", { name: "Заменить изображение", exact: true })).toBeVisible();
  await upload.setInputFiles({ ...imageFile, name: "replacement.png" });
  await expect(image).not.toHaveAttribute("src", firstImageUrl!);
  await expect(saveFirst).toBeEnabled();
  const replacementUrl = await image.getAttribute("src");
  await saveFirst.click();
  await expect(editFirst).toBeVisible();
  await page.reload();
  await expect(image).toHaveAttribute("src", replacementUrl!);

  await editFirst.click();
  await page.getByRole("button", { name: "Удалить изображение", exact: true }).click();
  await expect(image).toHaveCount(0);
  await saveFirst.click();
  await expect(editFirst).toBeVisible();
  await page.reload();
  await expect(editFirst).toBeVisible();
  await expect(image).toHaveCount(0);
});

test("a failed save preserves the draft and dismissing a dialog does not cancel editing", async ({ page }) => {
  await page.route("**/dictcards/inline-*/terms/*", route => route.fulfill({
    status: 500, json: { message: "Temporary failure" },
  }), { times: 1 });
  await page.getByRole("button", { name: "Редактировать карточку 1", exact: true }).click();
  const firstTerm = page.getByRole("textbox", { name: "Термин 1", exact: true });
  await firstTerm.fill("recover this draft");
  await page.getByRole("button", { name: "Редактировать карточку 2", exact: true }).click();
  await expect(page.getByRole("article", { name: "Карточка 1", exact: true }).getByRole("alert"))
    .toContainText("Не удалось сохранить карточку");
  await expect(firstTerm).toHaveValue("recover this draft");
  await expect(page.getByRole("textbox", { name: "Термин 2", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Редактировать карточку 2", exact: true }).click();
  const secondTerm = page.getByRole("textbox", { name: "Термин 2", exact: true });
  await expect(secondTerm).toBeFocused();
  await secondTerm.fill("preserve while dialog is open");
  await page.getByRole("button", { name: "Действия с модулем", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Действия с модулем", exact: true })).toHaveCount(0);
  await expect(secondTerm).toHaveValue("preserve while dialog is open");
  await secondTerm.focus();
  await page.keyboard.press("Escape");
  await expect(secondTerm).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".module-term-body").first()).toContainText("recover this draft");
  await expect(page.locator(".module-term-body").nth(1)).toContainText("look up");
});

test("long inline fields wrap at each breakpoint and remain readable in every theme", async ({ page }, info) => {
  await page.getByRole("button", { name: "Редактировать карточку 1", exact: true }).click();
  const term = page.getByRole("textbox", { name: "Термин 1", exact: true });
  const definition = page.getByRole("textbox", { name: "Определение 1", exact: true });
  await term.fill("LongUnbrokenTerm".repeat(18));
  await definition.fill("A lengthy explanation that remains readable in an inline field. ".repeat(12));
  const columns = page.locator(".module-term-fields").first().locator(":scope > div");
  const first = (await columns.nth(0).boundingBox())!;
  const second = (await columns.nth(1).boundingBox())!;
  if (page.viewportSize()!.width >= 1280) {
    expect(Math.abs(first.y - second.y)).toBeLessThan(2);
    expect(second.x).toBeGreaterThan(first.x + first.width - 2);
  } else {
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height - 2);
    expect(Math.abs(first.x - second.x)).toBeLessThan(2);
  }
  for (const theme of ["dark-classic", "light-classic", "dark", "light"]) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await definition.focus();
    await fitsWidth(page);
    await expect(definition).toHaveValue(/A lengthy explanation/);
    const colors = await definition.evaluate(element => {
      const fieldStyle = getComputedStyle(element);
      const cardStyle = getComputedStyle(element.closest("article")!);
      return { text: fieldStyle.color, background: cardStyle.backgroundColor, border: fieldStyle.borderBottomColor };
    });
    expect(colors.text).not.toBe(colors.background);
    expect(colors.background).not.toBe("rgba(0, 0, 0, 0)");
    expect(colors.border).not.toBe("rgba(0, 0, 0, 0)");
    await page.locator(".module-term-body").first().screenshot({ path: info.outputPath(`inline-edit-${theme}.png`) });
  }
});
