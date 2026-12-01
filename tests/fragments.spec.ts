import { test, expect, type Page } from "@playwright/test";
import { start, setHtml, downloadZip } from "./workbench";

const open = async (page: Page, limit: number) => {
  await page.locator("[data-action=fragments]").click();
  await page.locator("#chunk-limit").fill(String(limit));
};
const download = (page: Page) => downloadZip(page, () => page.locator("#dialog-submit").click());

test("отметки нарезки ведут к началу фрагмента и следуют за перевёрсткой главы", async ({ page }) => {
  await start(page);
  const rows = Array.from({ length: 50 }, (_, i) => `Строка ${i + 1}. ${"Текст ".repeat(9)}`);
  await setHtml(page, rows.map((text) => `<p>${text}</p>`).join(""));
  await open(page, 210);
  await page.getByText("Показать границы", { exact: true }).click();
  const rail = page.locator("#chunk-rail");
  const marks = rail.getByRole("button");
  await expect(marks.first()).toHaveAccessibleName("К началу фрагмента 2");
  async function checkCenters() {
    await expect(marks.first()).toBeVisible();
    const indices = await marks.evaluateAll((els) =>
      els.map((el) => Number((el as HTMLElement).dataset.index)).sort((a, b) => a - b),
    );
    for (const index of [indices[0], indices[Math.floor(indices.length / 2)], indices.at(-1)!]) {
      const dot = rail.locator(`[data-index="${index}"]`);
      await dot.click();
      await expect
        .poll(() =>
          dot.evaluate((button, i) => {
            const center = (el: Element) => {
              const r = el.getBoundingClientRect();
              return r.top + r.height / 2;
            };
            const scroll = document.getElementById("document-scroll")!;
            const viewportCenter =
              scroll.getBoundingClientRect().top + scroll.clientTop + scroll.clientHeight / 2;
            const cut = document.querySelectorAll("#chunk-overlay > div")[i];
            const thumb = document.querySelector("#fragment-scrollbar .scroll-thumb")!;
            return Math.max(Math.abs(center(cut) - viewportCenter), Math.abs(center(thumb) - center(button)));
          }, index),
        )
        .toBeLessThan(1.5);
    }
  }
  await checkCenters();
  await page.locator("#find-toggle").click();
  await page.locator("#find-query").fill("Строка");
  await expect(page.locator("#find-rail")).toBeVisible();
  await page.setViewportSize({ width: 760, height: 580 });
  await checkCenters();
  await rail.getByRole("button", { name: "К началу фрагмента 17", exact: true }).click();
  expect(await page.evaluate(() => getSelection()?.anchorNode?.textContent?.trim())).toBe(rows[48].trim());
  expect(await page.locator("#document-scroll").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.locator("[data-mode=html]").click();
  await expect(rail).toBeHidden();
  await page.locator("[data-mode=text]").click();
  await checkCenters();
  await page.locator("#chunk-status").click();
  await page.getByText("Скрыть границы", { exact: true }).click();
  await expect(rail).toBeHidden();
  await expect(page.locator("#chunk-overlay > div")).toHaveCount(0);
  await expect(page.locator("#find-rail")).toBeVisible();
});

test("перетаскивание центра короткого бегунка на отметку центрирует рез длинной главы", async ({ page }) => {
  await start(page);
  const rows = Array.from({ length: 360 }, (_, i) => `<p>Строка ${i + 1}. ${"Текст ".repeat(9)}</p>`);
  await setHtml(page, rows.join(""));
  await open(page, 600);
  await page.getByText("Показать границы", { exact: true }).click();
  await page.setViewportSize({ width: 980, height: 540 });
  const rail = page.locator("#chunk-rail");
  const thumb = page.locator("#fragment-scrollbar .scroll-thumb");
  await expect(thumb).toHaveCSS("height", "24px");
  const indices = await rail
    .getByRole("button")
    .evaluateAll((els) => els.map((el) => Number((el as HTMLElement).dataset.index)).sort((a, b) => a - b));
  for (const index of [indices.at(-1)!, indices[Math.floor(indices.length / 2)], indices[0]]) {
    const mark = (await rail.locator(`[data-index="${index}"]`).boundingBox())!;
    const knob = (await thumb.boundingBox())!;
    const x = knob.x + knob.width / 2;
    await page.mouse.move(x, knob.y + knob.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, mark.y + mark.height / 2, { steps: 7 });
    await page.mouse.up();
    // A one-pixel mouse step on the rail covers many document pixels in a long chapter.
    await expect
      .poll(() =>
        page.locator("#document-scroll").evaluate((sc, i) => {
          const viewportY = sc.getBoundingClientRect().top + sc.clientTop + sc.clientHeight / 2;
          const cut = document.querySelectorAll("#chunk-overlay > div")[i].getBoundingClientRect();
          const track = document.querySelector("#fragment-scrollbar")!.getBoundingClientRect();
          const knob = document.querySelector(".scroll-thumb")!.getBoundingClientRect();
          return (
            (Math.abs(cut.top + cut.height / 2 - viewportY) * (track.height - knob.height)) /
            (sc.scrollHeight - sc.clientHeight)
          );
        }, index),
      )
      .toBeLessThan(1.1);
  }
  const track = page.getByRole("scrollbar", { name: "Прокрутка главы" });
  const scroll = page.locator("#document-scroll");
  await track.press("End");
  await expect
    .poll(() => scroll.evaluate((el) => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop)))
    .toBeLessThan(1);
  await track.press("Home");
  await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBe(0);
  await track.hover();
  await page.mouse.wheel(0, 110);
  await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
});

test("цельные строки TXT, пустая строка, границы, эмодзи и диагностика превышения", async ({ page }) => {
  await start(page);
  await setHtml(page, "<p>аб<br>вг</p><p>де</p>");
  await open(page, 5);
  await expect(page.locator("#chunk-lengths li")).toHaveText(["Строки 1–2 · 5 зн.", "Строки 3–3 · 2 зн."]);
  await page.getByText("Показать границы", { exact: true }).click();
  const boundary = page.locator("#chunk-overlay > div");
  await expect(boundary).toHaveCount(1);
  const sameLine = () =>
    page.evaluate(() => {
      const marker = document.querySelector("#chunk-overlay > div")!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(".ProseMirror p:last-child")!);
      return Math.abs(marker.top - range.getBoundingClientRect().top) < 5;
    });
  await expect.poll(sameLine).toBeTruthy();
  await page.setViewportSize({ width: 800, height: 640 });
  await expect.poll(sameLine).toBeTruthy();
  await page.getByRole("button", { name: "К началу фрагмента 2", exact: true }).click();
  await expect
    .poll(() =>
      boundary.evaluate((el) => {
        const scroll = document.getElementById("document-scroll")!;
        const cut = el.getBoundingClientRect();
        return Math.abs(
          cut.top +
            cut.height / 2 -
            scroll.getBoundingClientRect().top -
            scroll.clientTop -
            scroll.clientHeight / 2,
        );
      }),
    )
    .toBeLessThan(1.5);
  await page.locator("#chunk-status").click();
  const { zip } = await download(page);
  expect(await zip.file("fragment-001.txt")!.async("string")).toBe("аб\nвг");
  expect(await zip.file("fragment-002.txt")!.async("string")).toBe("де");
  const chars = "я".repeat(4999) + "😀";
  await setHtml(page, `<p>${chars}</p><p></p><p>😀</p>`);
  await page.locator("#chunk-status").click();
  await page.locator("#chunk-limit").fill("5000");
  const exact = await download(page);
  expect(await exact.zip.file("fragment-001.txt")!.async("string")).toBe(chars);
  expect(await exact.zip.file("fragment-002.txt")!.async("string")).toBe("\n😀");
  await setHtml(page, `<p>${chars}я</p>`);
  await page.locator("#chunk-status").click();
  await expect(page.locator("#dialog-submit")).toBeDisabled();
  await expect(page.locator("#chunk-lengths")).toContainText("Строка 1 — 5001");
  await expect(page.locator("#chunk-summary")).toContainText("Глава 1");
});

test("нарезка HTML точно измеряет самостоятельные страницы со списком, кодом, рисунком и пояснением", async ({
  page,
}) => {
  await start(page);
  await page.locator("#image-input").setInputFiles({
    name: "pic.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(page.locator(".ProseMirror img")).toHaveCount(1);
  await page.locator("[data-mode=html]").click();
  const raw = await page.locator("#source").inputValue(),
    figure = raw.match(/<figure[\s\S]+?<\/figure>/)![0];
  const row = "Слово ".repeat(35),
    id = "7ac454ab-9d6c-419d-b462-0e30320dba17";
  await page
    .locator("#source")
    .fill(
      `<ol start="4"><li><p><em>${row}&amp; один</em></p></li><li><p>${row}два</p></li></ol><pre><code>${row}1\n${row}2</code></pre>${figure}<p><span data-qm-draft="${id}" data-qm-note="пояснение">сло<strong>во</strong></span></p>`,
    );
  await page.locator("[data-mode=text]").click();
  await expect(page.locator("#mode-error")).toBeHidden();
  await open(page, 100);
  await page.locator("#chunk-format").selectOption("html");
  await page.locator("#chunk-count").selectOption("markup");
  await page.locator("#chunk-notes").check();
  await expect(page.locator("#dialog-submit")).toBeDisabled();
  await page.locator("#chunk-limit").fill("1030");
  const lengths = (await page.locator("#chunk-lengths li").allTextContents()).map((s) =>
    Number(s.match(/· (\d+) зн/)?.[1]),
  );
  expect(lengths.length).toBeGreaterThan(1);
  const { zip } = await download(page);
  const pages = await Promise.all(
    Object.keys(zip.files)
      .filter((p) => p.endsWith(".html"))
      .sort()
      .map((p) => zip.file(p)!.async("string")),
  );
  expect(pages.map((s) => Array.from(s).length)).toEqual(lengths);
  expect(Math.max(...lengths)).toBeLessThanOrEqual(1030);
  expect(
    pages.every(
      (s) => s.includes("<!doctype html>") && s.includes('<link rel="stylesheet" href="book.css">'),
    ),
  ).toBe(true);
  const joined = pages.join("");
  expect(joined).toContain("&amp; один</em>");
  expect(joined).toContain('<ol start="5">');
  expect(joined).toContain("пояснение");
  expect(joined).not.toContain("data-qm-note");
  expect(Object.keys(zip.files).filter((p) => p.endsWith(".png"))).toHaveLength(1);
  await open(page, 5000);
  await page.locator("#chunk-format").selectOption("txt");
  await page.locator("#chunk-notes").check();
  const notes = await download(page);
  expect(await notes.zip.file("fragment-001.txt")!.async("string")).toContain(
    "слово[1]\n\n[1] Черновик — пояснение",
  );
});
