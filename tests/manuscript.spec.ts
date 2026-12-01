import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";

async function start(page: Page) {
  await page.goto("./");
  await expect(page.locator(".ProseMirror")).toBeVisible();
  await expect(page.locator("#save-status")).toHaveText("Сохранено в браузере");
}

async function download(page: Page, working: boolean, inline = false) {
  await page.getByRole("button", { name: "Экспорт", exact: true }).click();
  await page.locator("#export-kind").selectOption(working ? "working" : "reader");
  await page.locator("#export-css").selectOption(inline ? "inline" : "file");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать ZIP" }).click();
  const file = await pending;
  return readFile((await file.path())!);
}

test("авторские пометки и незавершённый исходник переживают смену режима и обновление", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page);
  await page.getByRole("button", { name: "HTML", exact: true }).click();
  const html =
    '<p>До <em>курсива</em> <span data-qm-gap="one" data-qm-note="Найти дату">[]</span> и <span data-qm-draft="two" data-qm-note="Уточнить формулировку">наброска</span>.</p>\n<pre><code>arr[0]  = {}</code></pre>';
  await page.locator("#source").fill(html);
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await expect(page.locator(".ProseMirror em")).toHaveText("курсива");
  await expect(page.locator("#note-count")).toHaveText("2");
  await expect(page.locator("#note-list")).not.toContainText("Найти дату");
  await expect(page.locator(".ProseMirror pre")).toHaveText("arr[0]  = {}");
  await page.locator(".ProseMirror").focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+c");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("Найти дату");
  expect(copied).toContain("Уточнить формулировку");

  await page.getByRole("button", { name: "HTML", exact: true }).click();
  const displayed = await page.locator("#source").inputValue();
  expect(displayed).not.toContain("Найти дату");
  await page.locator("#source").fill(displayed.replace("курсива", "выделения"));
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await expect(page.locator(".ProseMirror [data-qm-gap]")).toHaveAttribute("data-qm-note", "Найти дату");
  await page.getByRole("button", { name: "HTML", exact: true }).click();
  await page.locator("#source").fill("<p>Неоконченная");
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await expect(page.locator("#mode-error")).toBeVisible();
  await page.reload();
  await expect(page.locator("#source")).toHaveValue("<p>Неоконченная");
  await page.locator("#source").fill(html);
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await expect(page.locator(".ProseMirror [data-qm-gap]")).toHaveCount(1);
});

test("картинка доступна при мгновенном F5, относительные пути архива не загружаются с сайта", async ({
  page,
}) => {
  const unexpected: string[] = [];
  page.on("request", (r) => {
    if (/\/Quillmorn\/images\//.test(r.url())) unexpected.push(r.url());
  });
  await start(page);
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector(".ProseMirror figure")) return;
      observer.disconnect();
      location.reload();
    });
    observer.observe(document.querySelector(".ProseMirror")!, { childList: true, subtree: true });
  });
  const reloading = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());
  await page.locator("#image-input").setInputFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await reloading;
  const image = page.locator(".ProseMirror figure img");
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(1);
  const zip = await JSZip.loadAsync(await download(page, true));
  const images = Object.keys(zip.files).filter((p) => /^images\/.+\.png$/.test(p));
  expect(images).toHaveLength(1);
  expect(await zip.file("chapter-01.html")!.async("string")).toContain(images[0]);
  expect(unexpected).toEqual([]);
});

test("рабочий ZIP открывается с заметками, а читательский содержит только видимую главу и стили", async ({
  page,
}) => {
  await start(page);
  await page.getByRole("button", { name: "HTML", exact: true }).click();
  await page
    .locator("#source")
    .fill('<p>Текст <span data-qm-draft="ref" data-qm-note="Для вычитки">черновика</span>.</p>');
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await page.getByRole("button", { name: "Стиль произведения" }).click();
  await page.locator("#book-css").fill("p { line-height: 1.8; }");
  await page.getByRole("button", { name: "Применить" }).click();
  await page.getByRole("button", { name: "Добавить главу" }).click();
  const clean = await JSZip.loadAsync(await download(page, false, true));
  expect(clean.file("chapter-02.html")).toBeTruthy();
  const html = await clean.file("chapter-01.html")!.async("string");
  expect(html).toContain("черновика");
  expect(html).toContain("line-height: 1.8");
  expect(html).not.toContain("Для вычитки");
  expect(html).not.toContain("data-qm-");
  expect(clean.file("quillmorn.json")).toBeNull();

  const bytes = await download(page, true);
  const zip = await JSZip.loadAsync(bytes);
  expect(zip.file("book.css")).toBeTruthy();
  expect(await zip.file("quillmorn.json")!.async("string")).toContain("Для вычитки");
  await page.getByRole("button", { name: "Импорт файлов" }).click();
  await page
    .locator("#import-input")
    .setInputFiles({ name: "book.zip", mimeType: "application/zip", buffer: bytes });
  await expect(page.locator("#dialog")).not.toBeVisible();
  await expect(page.locator("#chapters .chapter-link")).toHaveCount(2);
  await expect(page.locator(".ProseMirror [data-qm-draft]")).toHaveAttribute("data-qm-note", "Для вычитки");
});
