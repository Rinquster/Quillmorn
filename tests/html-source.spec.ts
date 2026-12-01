import { expect, test } from "@playwright/test";
import { archive, start } from "./workbench";

test("имена и границы тегов различимы в тёмной, светлой и авторской палитрах", async ({ page }) => {
  await start(page);
  await page.locator("[data-mode=html]").click();
  await page.locator("#source").fill("<p>Фраза<em>слово</em><br/></p>");
  const mirror = page.locator("#source-mirror");
  await expect(mirror.locator(".syntax-tag")).toHaveText(["p", "em", "em", "br", "p"]);
  await expect(mirror.locator(".syntax-delimiter")).toHaveText([
    "<",
    ">",
    "<",
    ">",
    "</",
    ">",
    "<",
    "/>",
    "</",
    ">",
  ]);
  for (const [mode, ink] of [
    ["dark"],
    ["dark", "#42A5FF"],
    ["dark", "#8996A3"],
    ["light", "#626E7A"],
    ["light"],
  ]) {
    await page.locator("[data-action=settings]").click();
    await page.locator("#theme").selectOption(mode);
    if (ink) {
      await page.getByRole("button", { name: "Создать тему" }).click();
      await page.locator("#palette-ink").click();
      await page.locator("#palette-hex").fill(ink);
    }
    await page.locator("#dialog-submit").click();
    const colors = await mirror.evaluate((el) => {
      const rgb = (css: string) => {
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
      };
      const ink = rgb(getComputedStyle(el).color);
      const tag = rgb(getComputedStyle(el.querySelector(".syntax-tag")!).color);
      const br = getComputedStyle(el.querySelector(".syntax-delimiter")!);
      const delimiter = rgb(br.color);
      const paper = rgb(getComputedStyle(el.closest(".sheet")!).backgroundColor);
      const distance = (a: number[], b: number[]) => Math.hypot(...a.map((n, i) => n - b[i]));
      const luminance = (rgb: number[]) =>
        rgb.reduce((sum, n, i) => {
          const c = n / 255;
          return (
            sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
          );
        }, 0);
      const contrast = (a: number[], b: number[]) => {
        const high = Math.max(luminance(a), luminance(b)),
          low = Math.min(luminance(a), luminance(b));
        return (high + 0.05) / (low + 0.05);
      };
      return {
        chroma: Math.max(...tag) - Math.min(...tag),
        tagToInk: distance(tag, ink),
        delimiterToInk: distance(delimiter, ink),
        delimiterToTag: distance(delimiter, tag),
        tagContrast: contrast(tag, paper),
        delimiterContrast: contrast(delimiter, paper),
        delimiterBg: br.backgroundColor,
        delimiterOutline: br.outlineStyle,
      };
    });
    expect(colors.chroma).toBeGreaterThan(100);
    expect(colors.tagToInk).toBeGreaterThan(105);
    expect(colors.delimiterToInk).toBeGreaterThanOrEqual(60);
    expect(colors.delimiterToTag).toBeGreaterThanOrEqual(60);
    expect(colors.tagContrast).toBeGreaterThanOrEqual(4.5);
    expect(colors.delimiterContrast).toBeGreaterThanOrEqual(4.5);
    expect(colors.delimiterBg).toBe("rgba(0, 0, 0, 0)");
    expect(colors.delimiterOutline).toBe("none");
  }
  await page.emulateMedia({ forcedColors: "active" });
  const delimiter = mirror.locator(".syntax-delimiter").first();
  await expect(delimiter).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(delimiter).toHaveCSS("outline-style", "none");
});

test("удаление любой скобки тега видно сразу, исправление и отмена снимают отметку", async ({ page }) => {
  await start(page);
  await page.locator("[data-mode=html]").click();
  const source = page.locator("#source"),
    mirror = page.locator("#source-mirror"),
    status = page.locator("#source-bracket-status");
  const raw = "<p>Первая строка.</p>\n<p>why<em>2 > 1</em>слово<br/>да</p>";
  await source.fill(raw);
  for (const tag of ["<em>", "</em>", "<br/>"]) {
    for (const angle of ["<", ">"]) {
      const offset = raw.indexOf(tag) + tag.indexOf(angle);
      const caret = angle === "<" ? offset : offset + 1;
      await source.evaluate((el: HTMLTextAreaElement, p) => el.setSelectionRange(p, p), caret);
      await source.press(angle === "<" ? "Delete" : "Backspace");
      const edited = raw.slice(0, offset) + raw.slice(offset + 1);
      expect(await mirror.textContent()).toBe(edited);
      const warning = mirror.locator("[data-missing]").first();
      await expect(warning).toHaveAttribute("data-missing", angle);
      await expect(warning).toHaveCSS("text-decoration-style", "wavy");
      expect(await warning.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
        "rgba(0, 0, 0, 0)",
      );
      await expect(status).toHaveText(`Строка 2 · ожидается «${angle}»`);
      if (angle === "<") await source.press("Control+z");
      else await page.keyboard.insertText(angle);
      await expect(source).toHaveValue(raw);
      await expect(mirror.locator("[data-missing]")).toHaveCount(0);
      await expect(status).toBeEmpty();
    }
  }
  const link = '<a\n href="chapter.html">Ссылка</a>';
  const end = link.indexOf(">");
  await source.fill(link);
  await source.evaluate((el: HTMLTextAreaElement, pos) => el.setSelectionRange(pos, pos), end);
  await source.press("Delete");
  await expect(status).toHaveText("Строка 2 · ожидается «>»");
  await source.press("Control+Home");
  await page.keyboard.insertText("\n");
  await expect(status).toHaveText("Строка 3 · ожидается «>»");
  await source.evaluate((el: HTMLTextAreaElement, pos) => el.setSelectionRange(pos, pos), end + 1);
  await page.keyboard.insertText(' title="Глава">');
  await expect(status).toBeEmpty();
  await expect(mirror.locator(".syntax-attribute")).toHaveText(["href", "title"]);
});

test("повреждённые теги распознаются при открытии, сравнения и кавычки остаются текстом", async ({
  page,
}) => {
  await start(page);
  await page.locator("[data-mode=html]").click();
  const source = page.locator("#source"),
    mirror = page.locator("#source-mirror"),
    status = page.locator("#source-bracket-status");
  const valid =
    '<!-- </em и /p> -->\n<p>2 < 5, 7 > 3, a>b, p>q. &lt;em&gt; <a href="x" title="a > /p> < 8">Текст</a></p>\n<script>const tag = "p> /em> <br";</script>';
  await source.fill(valid);
  await expect(status).toBeEmpty();
  for (const [fragment, missing] of [
    ["p>Строка</p>", "<"],
    ["p>Строка <em>с курсивом</em></p>", "<"],
    ["<p>whyem>word</em></p>", "<"],
    ["<p>Строка/p>", "<"],
    ['a href="x>y">Строка</a>', "<"],
    ["<pСтрока</p>", ">"],
    ["<p>Строка</p", ">"],
    ["<br/", ">"],
  ]) {
    const raw = valid + "\n" + fragment;
    await source.fill(raw);
    await page.reload();
    await expect(source).toHaveValue(raw);
    await expect(status).toHaveText(`Строка 4 · ожидается «${missing}»`);
    expect(await mirror.textContent()).toBe(raw);
    await expect(mirror.locator("[data-missing]").first()).toHaveAttribute("data-missing", missing);
  }
  await source.fill(valid);
  await expect(status).toBeEmpty();
  await page.setViewportSize({ width: 320, height: 680 });
  await source.fill("<p>Текст</p");
  await expect(status).toBeInViewport();
  await page.emulateMedia({ forcedColors: "active" });
  await expect(mirror.locator("[data-missing]").first()).toHaveCSS("outline-style", "dashed");
});

test("HTML окрашивается при наборе, восстановлении черновика и смене темы", async ({ page }) => {
  await start(page);
  await page.locator("[data-mode=html]").click();
  const source = page.locator("#source");
  const mirror = page.locator("#source-mirror");
  const raw =
    '<!-- Две строки\nс <em>примером</em> -->\n<p>2 < 5 &amp; 7</p>\n<a href=chapter-02.html title="Ещё >';
  await source.fill(raw);
  expect(await mirror.textContent()).toBe(raw);
  await expect(mirror.locator(".syntax-comment")).toHaveText("<!-- Две строки с <em>примером</em> -->");
  await expect(mirror.locator(".syntax-entity")).toHaveText("&amp;");
  await expect(mirror.locator(".syntax-attribute")).toHaveText(["href", "title"]);
  await expect(mirror.locator(".syntax-value")).toHaveText(["chapter-02.html", '"Ещё >']);
  const colors = () =>
    mirror.evaluate((el) =>
      [
        el,
        ...["tag", "attribute", "value", "comment"].map((kind) => el.querySelector(".syntax-" + kind)!),
      ].map((node) => getComputedStyle(node).color),
    );
  const dark = await colors();
  expect(new Set(dark).size).toBe(5);
  await expect(source).toHaveCSS("caret-color", dark[0]);
  await source.press("Control+End");
  await page.keyboard.insertText(' текста">ссылка</a>\n');
  await expect(mirror.locator(".syntax-value").last()).toHaveText('"Ещё > текста"');
  expect(await mirror.textContent()).toBe(await source.inputValue());
  await source.press("Control+z");
  await expect(source).toHaveValue(raw);
  await page.reload();
  await expect(source).toHaveValue(raw);
  await expect(mirror.locator(".syntax-value").last()).toHaveText('"Ещё >');
  await page.locator("[data-action=settings]").click();
  await page.locator("#theme").selectOption("light");
  await page.locator("#dialog-submit").click();
  const light = await colors();
  expect(new Set(light).size).toBe(5);
  expect(light.every((color, i) => color !== dark[i])).toBe(true);

  const complete = '<p>Открыть <a href="chapter-02.html" title="Следующая глава">вторую главу</a>.</p>';
  await source.fill(complete);
  await page.locator("#find-toggle").click();
  const needle = 'href="chapter-02.html"';
  await page.locator("#find-query").fill(needle);
  await expect(page.locator("#find-count")).toHaveText("1 / 1");
  await page.locator("#find-next").click();
  expect(
    await source.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
  ).toBe(needle);
  expect(await page.evaluate(() => [...CSS.highlights.get("qm-find-current")!][0].toString())).toBe(needle);
  await page.locator("#find-close").click();
  await page.locator("[data-mode=text]").click();
  await expect(page.locator(".ProseMirror a")).toHaveText("вторую главу");
  await page.locator("[data-mode=html]").click();
  await expect(source).toHaveValue(complete);
  const { zip } = await archive(page);
  const html = await zip.file("chapter-01.html")!.async("string");
  expect(html).toContain(complete);
  expect(html).not.toContain("syntax-");
});

test("после прокрутки и переноса цветная буква и курсор HTML стоят на одном месте", async ({ page }) => {
  await start(page);
  await page.locator("[data-action=settings]").click();
  await page.getByText("Колонка и шрифт HTML").click();
  await page.locator("#source-font").fill("IBM Plex Serif");
  await page.locator("#source-size").fill("22");
  await page.locator("#dialog-submit").click();
  await page.locator("[data-mode=html]").click();
  const source = page.locator("#source");
  const filler = "<p>Строка для прокрутки.</p>\n".repeat(65);
  const raw =
    filler +
    '<p>\t😀 <a href="chapter-02.html" title="' +
    "длинная строка ".repeat(9) +
    'Ориентир">Точка в тексте</a></p>\n\n';
  await source.fill(raw);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [930, 390]) {
    await page.setViewportSize({ width, height: 700 });
    for (const word of ["Ориентир", "Точка"]) {
      const point = await page.locator("#source-mirror").evaluate((el, word) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode as Text;
          const start = node.data.indexOf(word);
          if (start < 0) continue;
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, start + 1);
          const scroll = document.getElementById("document-scroll")!;
          scroll.scrollTop +=
            range.getBoundingClientRect().top - scroll.getBoundingClientRect().top - scroll.clientHeight / 2;
          const rect = range.getBoundingClientRect();
          return { x: rect.left + rect.width / 4, y: rect.top + rect.height / 2 };
        }
        throw new Error("Слово отсутствует в подсвеченном тексте");
      }, word);
      await page.mouse.click(point.x, point.y);
      expect(await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(raw.indexOf(word));
      expect(await source.evaluate((el) => el.scrollTop)).toBe(0);
    }
  }
});
