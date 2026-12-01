import { test, expect } from "@playwright/test";
import JSZip from "jszip";

test("картинки внутри абзаца превращаются в отдельные блоки по порядку прозы", async ({ page }) => {
  const zip = new JSZip();
  zip.file(
    "external/chapter.html",
    '<!doctype html><title>Страница</title><p><em>До <img src="pic.png"> между <img src="pic.png"> после</em></p>',
  );
  zip.file(
    "external/pic.png",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=",
    { base64: true },
  );
  await page.goto("./");
  await expect(page.locator("#save-status")).toHaveText("Сохранено в браузере");
  await page.getByRole("button", { name: "Импорт файлов" }).click();
  await page.locator("#import-input").setInputFiles({
    name: "external.zip",
    mimeType: "application/zip",
    buffer: await zip.generateAsync({ type: "nodebuffer" }),
  });
  await expect(page.locator("#import-order")).toContainText("отдельный блок");
  await page.getByRole("button", { name: "Принять и открыть" }).click();
  await expect(page.locator(".ProseMirror figure")).toHaveCount(2);
  const blocks = await page
    .locator(".ProseMirror > *")
    .evaluateAll((nodes) =>
      nodes.map((node) =>
        node.tagName === "FIGURE" ? "рисунок" : node.querySelector("em")?.textContent?.trim(),
      ),
    );
  expect(blocks).toEqual(["До", "рисунок", "между", "рисунок", "после"]);
});
