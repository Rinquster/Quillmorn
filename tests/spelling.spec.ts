import { test, expect } from "@playwright/test";

test("набор, Ctrl+V и форматированная вставка проверяются одним словарём", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("./");
  const prose = page.getByRole("textbox", { name: "Текст главы" });
  const errors = prose.locator(".spelling-error");
  const phrase = "Лорем ипсум долор сит амет";
  const words = ["Лорем", "ипсум", "долор", "амет"];

  await prose.click();
  for (const letter of phrase) await page.keyboard.insertText(letter);
  await expect(errors).toHaveText(words);

  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await expect(errors).toHaveCount(0);
  await page.evaluate((text) => navigator.clipboard.writeText(text), phrase);
  await page.keyboard.press("Control+v");
  await expect(errors).toHaveText(words);

  await page.keyboard.press("Control+a");
  await page.evaluate(async () => {
    const html =
      '<p lang="en" spellcheck="false">Лорем и<em>пс</em>ум долор сит амет</p><p>Ру<strong>ко</strong>пись <code>ипсум</code></p>';
    await navigator.clipboard.write([
      new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }) }),
    ]);
  });
  await page.keyboard.press("Control+v");
  await expect(errors).toHaveText(["Лорем", "и", "пс", "ум", "долор", "амет"]);
  await expect(prose.locator("code .spelling-error, strong .spelling-error")).toHaveCount(0);
  await page.reload();
  await expect(errors).toHaveText(["Лорем", "и", "пс", "ум", "долор", "амет"]);

  await page.getByRole("button", { name: "Добавить главу" }).click();
  await expect(errors).toHaveCount(0);
  await page.getByRole("button", { name: "Глава 1", exact: true }).click();
  await expect(errors).toHaveCount(6);

  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByLabel("Проверка орфографии").selectOption("off");
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(errors).toHaveCount(0);
  await page.reload();
  await expect(prose).toHaveAttribute("spellcheck", "false");
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await expect(page.getByLabel("Проверка орфографии")).toHaveValue("off");
  await page.getByLabel("Проверка орфографии").selectOption("local");
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(errors).toHaveCount(6);
  await page.getByRole("button", { name: "HTML", exact: true }).click();
  await expect(page.locator("#source")).not.toHaveValue(/spelling-error/);
  await page.locator("#source").fill("<p>Рукописями writer writerr теккст</p><pre><code>ипсум</code></pre>");
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await expect(errors).toHaveText(["writerr", "теккст"]);
});

test("ответ словаря из предыдущей главы не переносит подчёркивания", async ({ page, context }) => {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested!: () => void;
  const loading = new Promise<void>((resolve) => {
    requested = resolve;
  });
  await context.route("**/ru.dic", async (route) => {
    requested();
    await ready;
    await route.continue();
  });
  await page.goto("./");
  const prose = page.getByRole("textbox", { name: "Текст главы" });
  const errors = prose.locator(".spelling-error");
  try {
    await prose.fill("теккст");
    await loading;
    await page.getByRole("button", { name: "Добавить главу" }).click();
    await prose.fill("writer writerr");
    await expect(errors).toHaveText(["writerr"]);
  } finally {
    release();
  }
  await prose.press("End");
  await page.keyboard.insertText(" рукопись");
  await expect(prose).toHaveText("writer writerr рукопись");
  await expect(errors).toHaveText(["writerr"]);
  await page.getByRole("button", { name: "Глава 1", exact: true }).click();
  await expect(errors).toHaveText(["теккст"]);
});
