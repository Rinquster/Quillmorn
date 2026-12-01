import { test, expect } from "@playwright/test";
import { start, setHtml, downloadZip } from "./workbench";

test("список шрифтов открывается целиком поверх собственного выбора, удаление темы находится у её названия", async ({
  page,
}) => {
  await start(page);
  const settings = () => page.locator("[data-action=settings]").click();
  await settings();
  const font = page.getByRole("combobox", { name: "Шрифт рукописи", exact: true });
  await font.fill("DejaVu Serif");
  await font.click();
  const fonts = page.getByRole("listbox", { name: "Шрифт рукописи" });
  await expect(fonts.getByRole("option")).toHaveText(["IBM Plex Serif", "Inter", "Source Code Pro"]);
  await fonts.getByRole("option", { name: "Source Code Pro" }).click();
  await expect(font).toHaveValue("Source Code Pro");
  await font.press("ArrowDown");
  await font.press("Enter");
  await expect(font).toHaveValue("IBM Plex Serif");
  await font.click();
  await font.fill("DejaVu Serif");
  await font.press("Escape");
  await expect(fonts).toBeHidden();
  await expect(page.locator("#dialog")).toBeVisible();
  await page.getByText("Колонка и шрифт HTML").click();
  const source = page.getByRole("combobox", { name: "Шрифт HTML", exact: true });
  await source.fill("Свой шрифт");
  await source.locator("..").getByRole("button").click();
  await page.getByRole("listbox", { name: "Шрифт HTML" }).getByRole("option", { name: "Inter" }).click();
  const header = page.locator(".theme-heading");
  await header.getByRole("button", { name: "Создать тему" }).click();
  await page.locator("#palette-name").fill("Вечер");
  await page.locator("#dialog-submit").click();
  await page.reload();
  await settings();
  await expect(font).toHaveValue("DejaVu Serif");
  await expect(page.locator("#source-font")).toHaveValue("Inter");
  await header.getByRole("button", { name: "Удалить тему" }).click();
  await page.locator("#dialog-submit").click();
  await settings();
  await expect(page.locator("#theme option")).toHaveCount(2);
});

test("палитра RGB и HEX, отмена настроек и локальные названия шрифтов после перезагрузки", async ({
  page,
}) => {
  await start(page);
  const settings = () => page.locator("[data-action=settings]").click();
  await settings();
  await page.getByRole("button", { name: "Создать тему" }).click();
  const swatch = page.locator("#palette-bg");
  await swatch.click();
  await expect(page.locator("input[type=color]")).toHaveCount(0);
  const hex = page.getByLabel("HEX", { exact: true });
  await hex.fill("#36a");
  await expect(swatch).toHaveText("#3366AA");
  await page.getByRole("slider", { name: "Красный" }).press("ArrowRight");
  await expect(hex).toHaveValue("#3466AA");
  await expect(swatch).toHaveCSS("padding", "0px");
  await expect(swatch).toHaveCSS("background-color", "rgb(52, 102, 170)");
  await expect(page.locator("#palette-sample")).toHaveCSS("background-color", "rgb(52, 102, 170)");
  await hex.fill("не цвет");
  await page.locator("#dialog-submit").click();
  await expect(hex).toBeFocused();
  await hex.press("Escape");
  await expect(swatch).toBeFocused();
  await page.locator("#font").fill("DejaVu Serif");
  await page.getByText("Колонка и шрифт HTML").click();
  await page.locator("#source-font").fill("DejaVu Sans Mono");
  await page.locator("#dialog-submit").click();
  await page.reload();
  await expect(page.locator(".ProseMirror")).toHaveCSS("font-family", /"DejaVu Serif"/);
  await page.locator("[data-mode=html]").click();
  await expect(page.locator("#source")).toHaveCSS("font-family", /"DejaVu Sans Mono"/);
  await expect(page.locator("#source-mirror")).toHaveCSS("font-family", /"DejaVu Sans Mono"/);
  await settings();
  await expect(page.locator("#font")).toHaveValue("DejaVu Serif");
  await swatch.click();
  await hex.fill("ffffff");
  await page.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(52, 102, 170)");
});

test("две строки команд в обоих режимах, включая экран шириной 320 пикселей", async ({ page }) => {
  await start(page);
  for (const width of [1440, 1024, 768, 701, 561, 390, 320]) {
    await page.setViewportSize({ width, height: 720 });
    for (const mode of ["html", "text"]) {
      await page.locator(`[data-mode=${mode}]`).click();
      const positions = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const top = box(".app-header"),
          row = box(".workspace-tools");
        const buttons = [
          "[data-action=library]",
          "[data-mode=html]",
          "[data-action=save]",
          "[data-action=export]",
        ].map(box);
        const actions = ["#find-toggle", "#review-toggle", "[data-action=inspector]"].map(box);
        return {
          twoRows:
            Math.abs(top.bottom - row.top) < 1 && Math.abs(row.bottom - box(".document-stage").top) < 1,
          fits: [...buttons, ...actions].every((b) => b.left >= 0 && b.right <= innerWidth && b.width > 0),
          inside:
            buttons.every((b) => b.top >= top.top && b.bottom <= top.bottom) &&
            actions.every((b) => b.top >= row.top && b.bottom <= row.bottom),
          title: box("#book-header").width,
          width: document.documentElement.scrollWidth,
        };
      });
      expect(positions).toMatchObject({ twoRows: true, fits: true, inside: true, width });
      expect(positions.title).toBeGreaterThan(20);
    }
  }
  const sub = page.getByRole("button", { name: "Нижний индекс" });
  await sub.scrollIntoViewIfNeeded();
  await expect(sub).toBeInViewport();
  await page.locator("#find-toggle").click();
  await expect(page.locator("#find-query")).toBeFocused();
});

test("две авторские темы, отдельные шрифты, привязка дорожек и собственный CSS читателя", async ({
  page,
}) => {
  await start(page);
  const settings = () => page.locator("[data-action=settings]").click();
  const chapter = "<p>Строка для проверки длинной главы и её вёрстки.</p>".repeat(30);
  await setHtml(page, chapter + "<p>Конец рукописи</p>");
  await page.keyboard.press("Control+s");
  await page.locator("#review-toggle").click();
  await page.locator("[data-action=baseline]").click();
  await setHtml(page, chapter + "<p>Конец сцены</p>");
  await page.locator("#find-toggle").click();
  await page.locator("#find-query").fill("сцены");
  await expect(page.locator("#find-count")).toHaveText("1 / 1");
  await settings();
  const ids: string[] = [];
  for (const [name, bg, ink] of [
    ["Лес", "#122c24", "#ddf3e5"],
    ["Бумага", "#fff3da", "#382915"],
  ]) {
    await page.getByRole("button", { name: "Создать тему" }).click();
    await page.locator("#palette-name").fill(name);
    for (const [swatch, color] of [
      ["#palette-bg", bg],
      ["#palette-ink", ink],
    ]) {
      await page.locator(swatch).click();
      await page.getByLabel("HEX", { exact: true }).fill(color);
      await page.locator("#palette-hex").press("Enter");
    }
    if (name === "Бумага") await page.locator("#palette-mode").selectOption("light");
    ids.push(await page.locator("#theme").inputValue());
  }
  await page.locator("#theme").selectOption(ids[0]);
  await page.locator("#font").fill("Inter");
  await page.locator("#font-size").fill("26");
  await page.getByText("Колонка и шрифт HTML").click();
  await page.locator("#source-font").fill("IBM Plex Serif");
  await page.locator("#source-size").fill("23");
  await page.locator("#text-width").fill("612");
  await page.locator("#line-height").fill("1.9");
  await page.locator("#dialog-submit").click();
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(18, 44, 36)");
  const forest = await page.locator("#document-scroll").evaluate((el) => getComputedStyle(el).scrollbarColor);
  expect(forest).toMatch(/(?:transparent|rgba\(0, 0, 0, 0\))$/);
  await expect(page.locator(".ProseMirror")).toHaveCSS("font-size", "26px");
  await page.locator("#review-rail button").first().click();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("сцены");
  await page.locator("#find-rail button").click();
  await page.locator("#find-query").press("Escape");
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("сцены");
  await settings();
  await page.locator("#theme").selectOption(ids[1]);
  await page.locator("#dialog-submit").click();
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 243, 218)");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator(".sheet")).toHaveCSS("max-width", "612px");
  await expect(page.locator(".ProseMirror")).toHaveCSS("line-height", "49.4px");
  await page.locator("[data-mode=html]").click();
  for (const id of ["#source", "#source-mirror"]) {
    await expect(page.locator(id)).toHaveCSS("font-size", "23px");
    await expect(page.locator(id)).toHaveCSS("font-family", /"IBM Plex Serif"/);
  }
  await page.locator("[data-action=css]").click();
  const paper = await page.locator("html").evaluate((el) => getComputedStyle(el).scrollbarColor);
  expect(paper).not.toBe(forest);
  await expect(page.locator("#book-css")).toHaveCSS("scrollbar-color", paper);
  await page.locator("#book-css").fill("p { color: teal; }");
  await page.locator("#dialog-submit").click();
  for (const mode of ["file", "inline"]) {
    await page.locator("[data-action=export]").click();
    await page.locator("#export-kind").selectOption("reader");
    await page.locator("#export-css").selectOption(mode);
    const { zip } = await downloadZip(page, () => page.locator("#dialog-submit").click());
    const html = await zip.file("chapter-01.html")!.async("string");
    const css = mode === "file" ? await zip.file("book.css")!.async("string") : html;
    expect(css).toContain("teal");
    expect(css).not.toContain("fff3da");
    expect(html).not.toContain("--write-font");
  }
});

test("обе полосы прокрутки словаря следуют теме и сохраняют доступ к нижним и правым ячейкам", async ({
  page,
}) => {
  await start(page);
  const colors = (el: Element) => getComputedStyle(el).scrollbarColor;
  const root = page.locator("html");
  const dark = await root.evaluate(colors);
  expect(dark).toMatch(/(?:transparent|rgba\(0, 0, 0, 0\))$/);
  for (const id of ["#chapters", "#inspector", "#document-scroll"])
    await expect(page.locator(id)).toHaveCSS("scrollbar-color", dark);

  await page.locator("[data-action=settings]").click();
  await expect(page.locator("dialog")).toHaveCSS("scrollbar-color", dark);
  await page.locator("#theme").selectOption("light");
  await page.locator("#dialog-submit").click();
  const light = await root.evaluate(colors);
  expect(light).not.toBe("auto");
  expect(light).not.toBe(dark);

  await page.locator("[data-action=dictionary]").click();
  await page.locator("#word-part").selectOption("adjective");
  await page.setViewportSize({ width: 320, height: 500 });
  const body = page.locator("#dialog-body");
  const table = page.locator(".word-table-wrap");
  await expect(body).toHaveCSS("scrollbar-color", light);
  await expect(table).toHaveCSS("scrollbar-color", light);
  await page.locator('[data-slot="plural.prep"]').scrollIntoViewIfNeeded();
  expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const leftEdge = (el: Element) => el.getBoundingClientRect().left;
  const left = await table.evaluate(leftEdge);
  for (const selector of ["caption", "thead th:first-child", "tbody th:first-child"])
    expect(await table.locator(selector).first().evaluate(leftEdge)).toBeCloseTo(left, 0);
  await expect(page.locator("#dialog-submit")).toBeInViewport();

  await page.emulateMedia({ forcedColors: "active" });
  await expect(body).toHaveCSS("scrollbar-color", "auto");
  await expect(table).toHaveCSS("scrollbar-color", "auto");
});
