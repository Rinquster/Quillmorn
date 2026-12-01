import { expect, test, type Locator, type Page } from "@playwright/test";
import { setHtml, start } from "./workbench";

function sourceCaret(page: Page) {
  return page.locator("#source").evaluate((el: HTMLTextAreaElement) => [
    el.selectionStart, el.selectionEnd, el.selectionDirection,
  ] as const);
}

function selectInSource(source: Locator, from: number, to = from, direction: "forward" | "backward" = "forward") {
  return source.evaluate(
    (el: HTMLTextAreaElement, range) => el.setSelectionRange(range.from, range.to, range.direction),
    { from, to, direction },
  );
}

function proseCaret(page: Page) {
  return page.evaluate(() => {
    const selection = getSelection()!;
    const point = (node: Node, offset: number) => {
      const el = node instanceof Element ? node : node.parentElement!;
      const block = el.closest("p, pre, h2")!;
      const range = document.createRange();
      range.selectNodeContents(block);
      range.setEnd(node, offset);
      return { block: block.textContent, offset: range.toString().length };
    };
    return {
      anchor: point(selection.anchorNode!, selection.anchorOffset),
      head: point(selection.focusNode!, selection.focusOffset),
    };
  });
}

test("при смене режима виден курсор в том же абзаце длинной главы", async ({ page }) => {
  await start(page);
  const rows = Array.from({ length: 140 }, () => "<p>Та же строка.</p>");
  await setHtml(page, rows.join("\n"));
  const prose = page.locator(".ProseMirror"), source = page.locator("#source");
  await prose.press("Control+Home");
  await page.keyboard.insertText("Начало. ");
  await page.locator("[data-mode=html]").click();
  await expect(source).toBeFocused();
  expect((await sourceCaret(page)).slice(0, 2)).toEqual([11, 11]);
  rows[0] = "<p>Начало. Та же строка.</p>";
  const row = 104;
  const pos = rows.slice(0, row).join("\n").length + 1 + "<p>Та ".length;
  await selectInSource(source, pos);
  await page.locator("[data-mode=text]").click();
  await expect(prose).toBeFocused();
  await expect(prose.locator("p").nth(row)).toBeInViewport();
  expect(await proseCaret(page)).toMatchObject({ head: { block: "Та же строка.", offset: 3 } });
  await page.keyboard.insertText("самая ");
  await expect(prose.locator("p").nth(row)).toHaveText("Та самая же строка.");
  await page.locator("[data-mode=html]").click();
  expect((await sourceCaret(page)).slice(0, 2)).toEqual([pos + 6, pos + 6]);
  // The text between tags is a bare text node in the syntax mirror.
  const visible = await page.locator("#source-mirror").evaluate((el) => {
    const node = [...el.childNodes].find((n) => n.textContent === "Та самая же строка.")!;
    const r = document.createRange();
    r.selectNodeContents(node);
    const rect = r.getBoundingClientRect();
    const viewport = document.getElementById("document-scroll")!.getBoundingClientRect();
    return rect.top >= viewport.top && rect.bottom <= viewport.bottom;
  });
  expect(visible).toBe(true);
});

test("обратное выделение переносится через вложенную разметку и HTML-сущности", async ({ page }) => {
  await start(page);
  const raw = '<p>Повтор</p>\n<blockquote><p>До <strong>А&amp;Б 😀</strong> и <a href="x">слова</a>.</p></blockquote>';
  const source = page.locator("#source");
  await page.locator("[data-mode=html]").click();
  await source.fill(raw);
  const first = raw.indexOf("&amp;"), end = raw.indexOf("слова") + 3;
  await selectInSource(source, first, end, "backward");
  await page.locator("[data-mode=text]").click();
  const body = "До А&Б 😀 и слова.";
  expect(await proseCaret(page)).toEqual({
    anchor: { block: body, offset: body.indexOf("слова") + 3 },
    head: { block: body, offset: body.indexOf("&") },
  });
  // Move the active end in prose so the return trip has to map the new range.
  await page.keyboard.press("Shift+ArrowLeft");
  await page.locator("[data-mode=html]").click();
  expect(await sourceCaret(page)).toEqual([first - 1, end, "backward"]);
  expect(await source.inputValue()).toBe(raw);
});

test("позиция в атрибуте, пустой абзац и неприменённый HTML-черновик", async ({ page }) => {
  await start(page);
  const raw = '<p>Первая.</p>\n<p></p>\n<p>До <a href="chapter-02.html">ссылки</a>.</p>';
  await setHtml(page, raw);
  const source = page.locator("#source");
  await page.locator("[data-mode=html]").click();
  const at = raw.indexOf("chapter") + 3;
  await selectInSource(source, at);
  await page.locator("[data-mode=text]").click();
  expect((await proseCaret(page)).head).toEqual({ block: "До ссылки.", offset: 3 });
  await page.locator("[data-mode=html]").click();
  expect((await sourceCaret(page)).slice(0, 2)).toEqual([at, at]);

  const empty = raw.indexOf("<p></p>") + 3;
  await selectInSource(source, empty);
  await page.locator("[data-mode=text]").click();
  expect((await proseCaret(page)).head).toEqual({ block: "", offset: 0 });
  await page.keyboard.insertText("Новый");
  await page.locator("[data-mode=html]").click();
  expect((await sourceCaret(page)).slice(0, 2)).toEqual([empty + 5, empty + 5]);

  await source.fill("<p>Новый");
  await selectInSource(source, 4, 6, "backward");
  await page.locator("[data-mode=text]").click();
  await expect(page.locator("#mode-error")).toBeVisible();
  await expect(source).toBeFocused();
  expect(await sourceCaret(page)).toEqual([4, 6, "backward"]);
  await page.locator("[data-action=discard-source]").click();
  await page.locator("#dialog-submit").click();
  await expect(page.locator(".ProseMirror")).toBeFocused();
  expect((await proseCaret(page)).head).toEqual({ block: "Новый", offset: 5 });
});

test("после правки исходника позиция учитывает пробелы, код и добавленные редактором абзацы", async ({ page }) => {
  await start(page);
  const source = page.locator("#source");
  await page.locator("[data-mode=html]").click();
  const html = '<ul><li>Первый</li><li>   Повтор  и  &#x1F600; <b>текст</b></li></ul>\n<pre>а  б\n  в</pre>';
  await source.fill(html);
  const after = html.indexOf("текст") + 2;
  await selectInSource(source, after);
  await page.locator("[data-mode=text]").click();
  const body = "Повтор и 😀 текст";
  expect((await proseCaret(page)).head).toEqual({ block: body, offset: body.indexOf("текст") + 2 });
  await page.locator("[data-mode=html]").click();
  const canonical = await source.inputValue();
  expect(canonical).toContain("<strong>текст</strong>");
  const expected = canonical.indexOf("текст") + 2;
  expect((await sourceCaret(page)).slice(0, 2)).toEqual([expected, expected]);
  const indent = canonical.indexOf("\n  в") + 2;
  await selectInSource(source, indent);
  await page.locator("[data-mode=text]").click();
  expect((await proseCaret(page)).head).toEqual({ block: "а  б\n  в", offset: 6 });
});

test("из исходника можно перейти к целой пометке или к точному повтору в ячейке после br", async ({ page }) => {
  await start(page);
  const source = page.locator("#source"), prose = page.locator(".ProseMirror");
  await page.locator("[data-mode=html]").click();
  const note = '<span data-qm-gap="date" data-qm-note="Сверить год">[дата]</span>';
  const cell = "<td><p>Май<br>Май</p></td>";
  const raw = "<p>До " + note + " и после.</p><table><tr>" + cell.repeat(2) + "</tr></table>";
  await source.fill(raw);
  const label = raw.indexOf("[дата]") + 2;
  await selectInSource(source, label);
  await page.locator("[data-mode=text]").click();
  await expect(prose.locator("[data-qm-gap].ProseMirror-selectednode")).toHaveAttribute(
    "data-qm-note", "Сверить год",
  );
  await page.locator("[data-mode=html]").click();
  const canonical = await source.inputValue();
  expect(canonical).not.toContain("Сверить год");
  const [from, to] = await sourceCaret(page);
  expect(canonical.slice(from, to)).toBe('<span data-qm-gap="date">[дата]</span>');
  const last = canonical.lastIndexOf("Май") + 1;
  await selectInSource(source, last);
  await page.locator("[data-mode=text]").click();
  await page.keyboard.insertText("!");
  await expect(prose.locator("td").last()).toHaveText("МайМ!ай");
  await expect(prose.locator("td").first()).toHaveText("МайМай");
});
