import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signIn } from "./session";

test("learn completes five choices and five written answers without a third round", async ({ page }, info) => {
  const id = `inline-${randomUUID()}`;
  const terms = ["intellect", "plant", "world", "movie", "earth"].map((term, index) => ({
    term, definition: `Definition ${index + 1}`,
  }));
  const response = await page.request.patch(`http://127.0.0.1:3101/dictcards/${id}`, {
    data: { title: "Test lesson", terms },
  });
  expect(response.ok()).toBe(true);
  await signIn(page);
  await page.goto(`/module/${id}/learn`);
  await expect(page.getByText("0/10", { exact: true })).toBeVisible();

  for (const mode of ["choice", "written"]) {
    const remaining = new Map(terms.map(({ term, definition }) => [definition, term]));
    for (let index = 0; index < terms.length; index++) {
      const definition = await page.getByText(/^Definition \d+$/).innerText();
      const answer = remaining.get(definition);
      expect(answer).toBeDefined();
      remaining.delete(definition);
      if (mode === "choice") {
        const group = page.getByRole("group", { name: "Варианты ответа" });
        await expect(group.getByRole("button")).toHaveCount(4);
        await group.getByText(answer!, { exact: true }).click();
      } else {
        const input = page.getByLabel("Ваш ответ");
        await input.fill(answer!);
        await input.press("Enter");
      }
      const feedback = page.getByText("Верно!", { exact: true });
      await expect(feedback).toBeVisible();
      await expect(feedback).not.toBeVisible();
    }

    if (mode === "choice") {
      await expect(page.getByText("5/10", { exact: true })).toBeVisible();
      await expect(page.getByLabel("Прогресс по модулю: 50%", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Продолжить" }).click();
      const badge = await page.getByText(/5 подряд/).boundingBox();
      const count = await page.getByText("5/10", { exact: true }).boundingBox();
      expect(badge!.x + badge!.width).toBeLessThanOrEqual(count!.x);
      await page.screenshot({ path: info.outputPath("learn-written.png") });
    }
  }

  await expect(page.getByRole("heading", { name: "Все термины освоены!" })).toBeVisible();
  await expect(page.getByText("10/10", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Прогресс по модулю: 100%", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Пройти заново" })).toBeVisible();
});
