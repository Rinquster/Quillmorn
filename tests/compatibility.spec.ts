import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import legacy from "./fixtures/v0.1.0/indexeddb.json" with { type: "json" };
import recovery from "./fixtures/v0.1.0/tab-recovery.json" with { type: "json" };

const expected = legacy.book;
const imagePath = Object.keys(expected.images)[0] as keyof typeof expected.images;
const workingFile = fileURLToPath(new URL("./fixtures/v0.1.0/working.zip", import.meta.url));

async function openLegacyStorage(page: Page, recoverTab = false) {
  // Start on the old origin before loading the editor, as on a user's first visit after an upgrade.
  await page.goto("./assets/credits.html");
  await page.evaluate(
    async ({ record, rescue }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("quillmorn", 1);
        open.onupgradeneeded = () => {
          open.result.createObjectStore("books", { keyPath: "id" });
          open.result.createObjectStore("titles", { keyPath: "id" });
          open.result.createObjectStore("preferences");
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const images = Object.fromEntries(
          Object.entries(record.book.images).map(([path, asset]) => {
            const bytes = Uint8Array.from(atob(asset.blob.base64), (char) => char.charCodeAt(0));
            return [path, { ...asset, blob: new Blob([bytes], { type: asset.blob.type }) }];
          }),
        );
        const tx = db.transaction(["books", "titles", "preferences"], "readwrite");
        tx.objectStore("books").put({ ...record, book: { ...record.book, images } });
        tx.objectStore("titles").put({ id: record.id, title: record.book.title });
        tx.objectStore("preferences").put(record.id, "current");
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
        sessionStorage.setItem("quillmorn.tab.v1", record.id);
        if (rescue) sessionStorage.setItem("quillmorn.recovery.v1", JSON.stringify(rescue));
      } finally {
        db.close();
      }
    },
    { record: legacy, rescue: recoverTab ? recovery : null },
  );
  await page.goto("./");
}

async function checkChapters(page: Page) {
  await expect(page.locator("#book-header")).toHaveText(expected.title);
  await expect(page.locator("#chapters .chapter-link")).toHaveText(
    expected.chapters.map((chapter) => chapter.title),
  );

  for (const chapter of expected.chapters) {
    await page.locator("#chapters").getByRole("button", { name: chapter.title, exact: true }).click();
    await expect(page.locator("#filename")).toHaveText(chapter.file);
    const image = page.locator(".ProseMirror figure img");
    await expect.poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(1);
    // Compare the editable HTML. Author notes are deliberately separate in this view.
    await page.getByRole("button", { name: "HTML", exact: true }).click();
    const matches = await page.locator("#source").evaluate((source, html) => {
      const want = document.createElement("template"),
        have = document.createElement("template");
      want.innerHTML = html;
      for (const note of want.content.querySelectorAll("[data-qm-note]"))
        note.removeAttribute("data-qm-note");
      have.innerHTML = (source as HTMLTextAreaElement).value;
      return have.content.isEqualNode(want.content);
    }, chapter.html);
    expect(matches).toBe(true);
    await page.getByRole("button", { name: "Текст", exact: true }).click();
    const notes = page.locator(".ProseMirror [data-qm-note]");
    const note = chapter.file === "signal.html" ? "Сверить координаты" : "Уточнить цвет стекла";
    await expect(notes.first()).toHaveAttribute("data-qm-note", note);
  }

  await page.getByRole("button", { name: "Стиль произведения" }).click();
  await expect(page.locator("#book-css")).toHaveValue(expected.css);
  await page.locator("#dialog").getByRole("button", { name: "Отмена", exact: true }).click();
}

async function exportArchive(page: Page, kind: "working" | "reader") {
  await page.getByRole("button", { name: "Экспорт", exact: true }).click();
  await page.locator("#export-kind").selectOption(kind);
  await page.locator("#export-css").selectOption("file");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать ZIP" }).click();
  const file = await pending;
  return JSZip.loadAsync(await readFile((await file.path())!));
}

test("рабочий ZIP 0.1.0 сохраняет старые главы и выпускает чистую книгу с общей картинкой", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Импорт файлов" }).click();
  await page.locator("#import-input").setInputFiles(workingFile);
  await expect(page.locator("#dialog")).toBeHidden();
  await expect(page.locator("#filename")).toHaveText("signal.html");
  await checkChapters(page);
  const working = await exportArchive(page, "working");
  const manifest = JSON.parse(await working.file("quillmorn.json")!.async("string"));
  expect(manifest.chapters).toMatchObject(
    expected.chapters.map(({ id, title, file }) => ({ id, title, file })),
  );

  const reader = await exportArchive(page, "reader");
  const files = Object.values(reader.files)
    .filter((entry) => !entry.dir)
    .map((entry) => entry.name)
    .sort();
  expect(files).toEqual(["arka.html", "book.css", imagePath, "signal.html"].sort());
  expect(await reader.file("book.css")!.async("string")).toBe(expected.css);
  expect(await reader.file(imagePath)!.async("base64")).toBe(expected.images[imagePath].blob.base64);
  for (const chapter of expected.chapters) {
    const html = await reader.file(chapter.file)!.async("string");
    expect(html).toContain(imagePath);
    expect(html).not.toMatch(/data-qm-|map-gap|arch-draft|Сверить координаты|Уточнить цвет стекла/);
    if (chapter.file === "signal.html") expect(html).toContain("[…]");
    else expect(html).toContain("<em>стекло</em>");
  }
});

test("запись IndexedDB 0.1.0 открывает выбранную главу с прежними ID, стилем и рисунком", async ({
  page,
}) => {
  await openLegacyStorage(page);
  await expect(page.locator("#filename")).toHaveText("arka.html");
  await checkChapters(page);
  const zip = await exportArchive(page, "working");
  const manifest = JSON.parse(await zip.file("quillmorn.json")!.async("string"));
  expect(manifest.chapters).toMatchObject(expected.chapters.map(({ id, file }) => ({ id, file })));
  expect(await zip.file(imagePath)!.async("base64")).toBe(expected.images[imagePath].blob.base64);
});

test("копия вкладки 0.1.0 восстанавливает незаконченный HTML поверх сохранённой рукописи", async ({
  page,
}) => {
  const draft = recovery.content.chapters.find(
    (chapter) => chapter.id === recovery.content.current,
  )!.sourceDraft!;
  await openLegacyStorage(page, true);
  await expect(page.locator("#book-header")).toHaveText(expected.title);
  await expect(page.locator("#filename")).toHaveText("arka.html");
  await expect(page.locator("#source")).toHaveValue(draft);
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await expect(page.locator("#mode-error")).toBeVisible();
  await page.reload();
  await expect(page.locator("#source")).toHaveValue(draft);
  await page.locator("#chapters").getByRole("button", { name: "Сигнал", exact: true }).click();
  await expect(page.locator(".ProseMirror [data-qm-gap]")).toHaveAttribute(
    "data-qm-note",
    "Сверить координаты",
  );
  await expect
    .poll(() =>
      page.locator(".ProseMirror figure img").evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBe(1);
});
