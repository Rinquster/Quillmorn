import { test, expect } from "@playwright/test";
import { start, setHtml, archive, downloadZip } from "./workbench";

test("словарь рукописи проверяет набор и вставку, сохраняет ячейки и переносится с ZIP", async ({
  page,
  context,
  browser,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page);
  const prose = page.locator(".ProseMirror"),
    errors = prose.locator(".spelling-error");
  await page.locator("[data-action=dictionary]").click();
  await page.getByRole("combobox", { name: "Роль", exact: true }).selectOption("name");
  for (const [slot, text] of [
    ["sg.nom", "Фелвант"],
    ["sg.gen", "Фелванта"],
    ["sg.acc", "Фелванта"],
    ["sg.ins", "Фелвантом"],
  ]) {
    await page.locator(`[data-slot="${slot}"]`).fill(text);
  }
  await page.locator("#dialog-submit").click();
  await prose.click();
  const phrase = "Фелвантом Фелвантмо";
  for (const letter of phrase) await page.keyboard.insertText(letter);
  await expect(errors).toHaveText(["Фелвантмо"]);
  await page.keyboard.press("Control+a");
  await page.evaluate((s) => navigator.clipboard.writeText(s), phrase);
  await page.keyboard.press("Control+v");
  await expect(errors).toHaveText(["Фелвантмо"]);
  const { zip, bytes } = await archive(page);
  const manifest = JSON.parse(await zip.file("quillmorn.json")!.async("string"));
  expect(manifest.dictionary[0].forms.map((row: { text: string }) => row.text)).toEqual([
    "Фелвант",
    "Фелванта",
    "Фелванта",
    "Фелвантом",
  ]);
  expect((await archive(page, "reader")).zip.file("quillmorn.json")).toBeNull();
  const other = await browser.newContext({ baseURL: page.url() });
  const imported = await other.newPage();
  try {
    await start(imported);
    await imported.locator("[data-action=import]").click();
    await imported
      .locator("#import-input")
      .setInputFiles({ name: "book.zip", mimeType: "application/zip", buffer: bytes });
    await expect(imported.locator(".spelling-error")).toHaveText(["Фелвантмо"]);
    await imported.locator("[data-action=dictionary]").click();
    await imported.locator("#dictionary-entry").selectOption({ label: "Фелвант" });
    await imported.getByLabel("Ед. ч. · Творительный", { exact: true }).fill("");
    await imported.locator("#dialog-submit").click();
    await expect(imported.locator(".spelling-error")).toHaveText(["Фелвантом", "Фелвантмо"]);
  } finally {
    await other.close();
  }
  await page.locator("[data-action=library]").first().click();
  await page.getByText("Новая рукопись", { exact: true }).click();
  await page.locator("#new-title").fill("Другая рукопись");
  await page.locator("#dialog-submit").click();
  await setHtml(page, "<p>Фелвантом</p>");
  await expect(errors).toHaveText(["Фелвантом"]);
});

test("предпросмотр принимает исправленные ресурсы и порядок глав, отмена сохраняет рукопись", async ({
  page,
}) => {
  await start(page);
  await setHtml(page, "<p>Исходная книга</p>");
  const files = [
    {
      name: "a.html",
      mimeType: "text/html",
      buffer: Buffer.from('<title>Альфа</title><p><writer>Первая</writer><img src="pic.png"></p>'),
    },
    { name: "b.html", mimeType: "text/html", buffer: Buffer.from("<title>Бета</title><p>Вторая</p>") },
  ];
  const open = async () => {
    await page.locator("[data-action=import]").click();
    await page.locator("#import-input").setInputFiles(files);
    await expect(page.locator("#dialog-submit")).toBeDisabled();
  };
  await open();
  await expect(page.locator("#import-order")).toContainText("pic.png");
  await expect(page.locator("#import-order")).toContainText("<writer>");
  await page.getByText("Исходный HTML", { exact: true }).click();
  await expect(page.locator("#import-original")).toContainText("<writer>Первая</writer>");
  await page.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(page.locator(".ProseMirror")).toHaveText("Исходная книга");
  await open();
  await page.getByRole("button", { name: "Ниже" }).first().click();
  await page.locator("#import-add-files").setInputFiles({
    name: "pic.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(page.locator("#dialog-submit")).toBeEnabled();
  await page.locator("#dialog-submit").click();
  await expect(page.locator(".chapter-link")).toHaveText(["Бета", "Альфа"]);
  await page.locator(".chapter-link").last().click();
  await expect(page.locator(".ProseMirror img")).toHaveCount(1);
  await expect(page.locator(".ProseMirror")).toContainText("Первая");
});

test("список перед публикацией открывает точную пометку и учитывает область выгрузки", async ({ page }) => {
  await start(page);
  const id1 = "7ac454ab-9d6c-419d-b462-0e30320dba11",
    id2 = "7ac454ab-9d6c-419d-b462-0e30320dba12";
  await setHtml(page, `<p><span data-qm-gap="${id1}" data-qm-note="первое">[]</span></p>`);
  await page.locator("[data-action=chapter-new]").click();
  await setHtml(page, `<p><span data-qm-gap="${id2}" data-qm-note="второе">[]</span></p>`);
  await page.locator(".chapter-link").first().click();
  await page.locator("[data-action=export]").click();
  await page.locator("#export-kind").selectOption("reader");
  await expect(page.locator("#export-notes button")).toHaveCount(2);
  await page.locator("#export-notes button").last().click();
  await expect(page.locator("#note-text")).toHaveValue("второе");
  await expect(page.locator("#chapter-heading")).toHaveText("Глава 2");
  await page.locator("[data-action=close]").first().click();
  for (const mode of ["inline", "file"]) {
    await page.locator("[data-action=export]").click();
    await page.locator("#export-kind").selectOption("reader");
    await page.locator("#export-scope").selectOption("one");
    await expect(page.locator("#export-notes button")).toHaveCount(1);
    await page.locator("#export-css").selectOption(mode);
    const { zip } = await downloadZip(page, () => page.locator("#dialog-submit").click());
    const html = await zip.file("chapter-02.html")!.async("string");
    expect(html).toContain("[…]");
    expect(html).not.toContain("второе");
  }
});
