import { test, expect } from "@playwright/test";
import { start, setHtml } from "./workbench";

test("контекстные ёлочки, тире и многоточие со старыми правилами автора", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page);
  await page.evaluate(() =>
    localStorage.setItem(
      "quillmorn.preferences.v1",
      JSON.stringify({
        replacements: [
          { from: "...", to: "…", enabled: true },
          { from: "zz", to: "ж", enabled: true },
        ],
      }),
    ),
  );
  await page.reload();
  await page.locator("[data-action=settings]").click();
  await page.getByText("Автозамена при наборе").click();
  await expect(page.getByRole("checkbox", { name: /Три точки/ })).toBeChecked();
  await page.getByRole("checkbox", { name: /Кавычки/ }).check();
  await page.getByRole("checkbox", { name: /Два дефиса/ }).check();
  await page.locator("#dialog-submit").click();
  await page.reload();
  const prose = page.locator(".ProseMirror");
  await prose.click();
  await page.keyboard.type('"Да!" -- “нет”... zz');
  await expect(prose).toHaveText("«Да!» — «нет»… ж");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type('""');
  await expect(prose).toContainText("«»");
  await page.keyboard.press("Control+z");
  await expect(prose).toContainText('«"');
  await setHtml(page, "<p>Он ответил: <em>точно</em>.</p>");
  const word = prose.locator("em");
  await word.click({ position: { x: 1, y: 6 } });
  await page.keyboard.type('"');
  const box = (await word.boundingBox())!;
  await word.click({ position: { x: box.width - 1, y: 6 } });
  await page.keyboard.type('"');
  await expect(prose).toHaveText("Он ответил: «точно».");
  await page.evaluate(() => navigator.clipboard.writeText(' "вставка" -- ...'));
  await prose.press("End");
  await page.keyboard.press("Control+v");
  await expect(prose).toContainText(' "вставка" -- ...');
});

test("автозамена только при наборе, отдельная отмена, скобки и оба режима Enter", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page);
  const prose = page.locator(".ProseMirror");
  await page.locator("[data-action=settings]").click();
  await page.getByText("Автозамена при наборе").click();
  await page.getByRole("checkbox", { name: /Три точки/ }).check();
  await page.getByRole("button", { name: "Добавить правило" }).click();
  await page.getByLabel("Набираемый текст").last().fill("[]");
  await page.getByLabel("Замена", { exact: true }).last().fill("лишнее");
  await page.locator("#dialog-submit").click();
  await prose.click();
  await page.keyboard.type("...");
  await expect(prose).toHaveText("…");
  await page.keyboard.press("Control+z");
  await expect(prose).toHaveText("...");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[]");
  await expect(prose.locator("[data-qm-gap]")).toHaveCount(1);
  await expect(prose.locator("p")).toHaveCount(2);
  await page.evaluate(() => navigator.clipboard.writeText("..."));
  await page.keyboard.press("Control+v");
  await expect(prose.locator("p").last()).toContainText("...");
  await setHtml(page, "<pre><code>Код </code></pre>");
  await prose.click();
  await page.keyboard.press("End");
  await page.keyboard.type("...");
  await expect(prose.locator("pre")).toContainText("...");
  await setHtml(page, "<p>А</p>");
  await page.locator("[data-action=settings]").click();
  await page.getByText("Автозамена при наборе").click();
  await page.getByRole("checkbox", { name: /Три точки/ }).uncheck();
  await page.locator("#enter").selectOption("break");
  await page.locator("#dialog-submit").click();
  await prose.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("...");
  await expect(prose.locator("p")).toHaveCount(1);
  await expect(prose.locator("br")).toHaveCount(1);
  await expect(prose).toContainText("...");
  await page.locator("[data-mode=html]").click();
  await page.locator("#source").press("End");
  await page.keyboard.type("...");
  await expect(page.locator("#source")).toHaveValue(/\.\.\.$/);
});
