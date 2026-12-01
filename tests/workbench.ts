import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import type { Book } from "../src/model";

export async function start(page: Page) {
  await page.goto("./");
  await expect(page.locator(".ProseMirror")).toBeAttached();
  await expect(page.locator("#save-status")).not.toHaveText("Открываем рукопись…");
}
export async function setHtml(page: Page, html: string) {
  await page.locator("[data-mode=html]").click();
  await page.locator("#source").fill(html);
  await page.locator("[data-mode=text]").click();
  await expect(page.locator("#mode-error")).toBeHidden();
}
export async function storedBook(page: Page): Promise<Book> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open("quillmorn");
      open.onsuccess = () => resolve(open.result);
    });
    try {
      return await new Promise<Book>((resolve, reject) => {
        const get = db
          .transaction("books")
          .objectStore("books")
          .get(sessionStorage.getItem("quillmorn.tab.v1")!);
        get.onsuccess = () => resolve(get.result.book);
        get.onerror = () => reject(get.error);
      });
    } finally {
      db.close();
    }
  });
}
export async function downloadZip(page: Page, submit: () => Promise<unknown>) {
  const wait = page.waitForEvent("download");
  await submit();
  const file = await wait;
  const bytes = await readFile((await file.path())!);
  return { bytes, zip: await JSZip.loadAsync(bytes) };
}
export async function archive(page: Page, kind = "working") {
  await page.locator("[data-action=export]").click();
  await page.locator("#export-kind").selectOption(kind);
  return downloadZip(page, () => page.locator("#dialog-submit").click());
}
