import { test, expect, type Page } from "@playwright/test";
import { start, storedBook, archive } from "./workbench";

async function open(page: Page, title?: string) {
  await page.getByRole("button", { name: "Словарь книги", exact: true }).click();
  if (title)
    await page.getByRole("combobox", { name: "Группа слов", exact: true }).selectOption({ label: title });
}
const slot = (page: Page, key: string) => page.locator(`#word-forms [data-slot="${key}"]`);
const pick = (page: Page) => page.getByRole("button", { name: "Подобрать", exact: true }).click();
const save = (page: Page) => page.locator("#dialog-submit").click();
const close = (page: Page) => page.getByRole("button", { name: "Отмена", exact: true }).click();

test("имя из косвенного падежа, две колонки и сохранность ручной правки", async ({ page }) => {
  await start(page);
  await open(page);
  await page.getByRole("combobox", { name: "Роль", exact: true }).selectOption("name");
  await page.getByRole("combobox", { name: "Род", exact: true }).selectOption("feminine");
  const fields = page.locator("#word-forms input");
  await expect(fields).toHaveCount(12);
  expect(await fields.evaluateAll((nodes) => nodes.every((n) => (n as HTMLInputElement).value === ""))).toBe(
    true,
  );
  await expect(page.locator("#dialog input[type=checkbox],#word-lemma")).toHaveCount(0);
  await slot(page, "sg.ins").fill("Мелвадой");
  await pick(page);
  await expect(slot(page, "sg.nom")).toHaveValue("Мелвада");
  await expect(slot(page, "pl.nom")).toHaveValue("Мелвады");
  await expect(slot(page, "pl.acc")).toHaveValue("Мелвад");
  await slot(page, "pl.prep").fill("Мелвадэх");
  await pick(page);
  await expect(slot(page, "pl.prep")).toHaveValue("Мелвадэх");
  await save(page);
  await page.reload();
  await open(page, "Мелвада");
  await pick(page);
  await expect(slot(page, "pl.prep")).toHaveValue("Мелвадэх");
  await expect(slot(page, "sg.ins")).toHaveValue("Мелвадой");
  await slot(page, "sg.nom").fill("Мелвина");
  await close(page);
  await open(page, "Мелвада");
  await expect(slot(page, "sg.nom")).toHaveValue("Мелвада");
});

test("народ хранит обе основы и совпадающие ячейки в одной группе рабочего ZIP", async ({ page }) => {
  await start(page);
  await open(page);
  await page.locator("#word-role").selectOption("people");
  await expect(page.locator("#word-forms input")).toHaveCount(24);
  await slot(page, "male.sg.nom").fill("луманиец");
  await pick(page);
  await expect(slot(page, "female.sg.nom")).toBeEmpty();
  await expect(page.locator("#word-feedback")).toContainText("женского названия");
  for (const [key, text] of [
    ["female.sg.nom", "вентийка"],
    ["male.pl.nom", "луманийцы"],
    ["female.pl.nom", "вентийки"],
  ])
    await slot(page, key).fill(text);
  await pick(page);
  await expect(slot(page, "male.sg.gen")).toHaveValue("луманийца");
  await expect(slot(page, "male.pl.dat")).toHaveValue("луманийцам");
  await expect(slot(page, "female.sg.ins")).toHaveValue("вентийкой");
  await expect(slot(page, "female.pl.gen")).toHaveValue("вентиек");
  // A distinct supplied plural stem also governs the other plural cases.
  await slot(page, "male.pl.nom").fill("тальцы");
  await pick(page);
  await expect(slot(page, "male.pl.dat")).toHaveValue("тальцам");
  await expect(slot(page, "male.sg.dat")).toHaveValue("луманийцу");
  await save(page);
  const { zip, bytes } = await archive(page);
  const manifest = JSON.parse(await zip.file("quillmorn.json")!.async("string"));
  expect(manifest.dictionary).toHaveLength(1);
  expect(manifest.dictionary[0]).toMatchObject({ lemma: "луманиец / вентийка", role: "people" });
  expect(manifest.dictionary[0].forms).toHaveLength(24);
  await page.locator("[data-action=import]").click();
  await page
    .locator("#import-input")
    .setInputFiles({ name: "people.zip", mimeType: "application/zip", buffer: bytes });
  await expect(page.locator("#dialog")).toBeHidden();
  await open(page, "луманиец / вентийка");
  await expect(slot(page, "male.pl.dat")).toHaveValue("тальцам");
  await expect(slot(page, "female.pl.ins")).toHaveValue("вентийками");
  await page.setViewportSize({ width: 320, height: 680 });
  await slot(page, "female.pl.prep").scrollIntoViewIfNeeded();
  expect(await page.locator("#dialog-body").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );
  await expect(page.locator("#dialog-foot #dialog-submit")).toBeInViewport();
  const infer = page.locator("#dialog-body #word-infer");
  await expect(infer).toHaveText("Подобрать");
  expect(
    await infer.evaluate((el) =>
      Boolean(
        el.compareDocumentPosition(document.getElementById("word-forms")!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ),
  ).toBe(true);
});

test("прилагательное заполняется из женской формы, винительный хранит два варианта", async ({ page }) => {
  await start(page);
  await open(page);
  await page.locator("#word-part").selectOption("adjective");
  await expect(page.locator("#word-forms input")).toHaveCount(26);
  await slot(page, "feminine.nom").fill("кверовая");
  await pick(page);
  await expect(slot(page, "masculine.nom")).toHaveValue("кверовый");
  await expect(slot(page, "neuter.nom")).toHaveValue("кверовое");
  await expect(slot(page, "plural.acc.inanimate")).toHaveValue("кверовые");
  await expect(slot(page, "plural.acc.animate")).toHaveValue("кверовых");
  await slot(page, "neuter.ins").fill("квэровым");
  await save(page);
  await open(page, "кверовый");
  await expect(slot(page, "neuter.ins")).toHaveValue("квэровым");
});

test("глагол из личной формы или инфинитива, времена, виды и повелительное наклонение", async ({ page }) => {
  await start(page);
  await open(page);
  await page.locator("#word-part").selectOption("verb");
  await page.locator("#hint-conjugation").selectOption("1");
  const columns = page.locator(".word-tables.verb table");
  await expect(columns.locator("caption")).toHaveText(["Прошедшее", "Настоящее", "Будущее"]);
  const widths = await columns.evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().width));
  expect(widths[0]).toBeLessThan(widths[1]);
  expect(widths[1]).toBeLessThan(widths[2]);
  await slot(page, "future.2s").fill("будешь лумовать");
  await pick(page);
  await expect(slot(page, "inf")).toHaveValue("лумовать");
  await expect(slot(page, "present.1s")).toHaveValue("лумую");
  await expect(slot(page, "past.f")).toHaveValue("лумовала");
  await expect(slot(page, "imp.pl")).toHaveValue("лумуйте");
  await slot(page, "present.2s").fill("");
  await save(page);
  await open(page, "лумовать");
  await expect(slot(page, "present.2s")).toBeEmpty();
  await close(page);
  await open(page);
  await page.locator("#word-part").selectOption("verb");
  await page.locator("#hint-conjugation").selectOption("2");
  await page.locator("#hint-aspect").selectOption("perfect");
  await slot(page, "inf").fill("залумиться");
  await pick(page);
  await expect(slot(page, "future.3s")).toHaveValue("залумится");
  await expect(slot(page, "present.1s")).toHaveCount(0);
  await expect(slot(page, "past.f")).toHaveValue("залумилась");
  await expect(slot(page, "imp.pl")).toHaveValue("залумитесь");
});

test("частичная таблица получает имя из заполненных ячеек и остаётся частичной", async ({ page }) => {
  await start(page);
  await open(page);
  await slot(page, "sg.dat").fill("Витрелю");
  await save(page);
  await open(page, "Витрелю");
  await expect(slot(page, "sg.nom")).toBeEmpty();
  await expect(slot(page, "sg.dat")).toHaveValue("Витрелю");
  await slot(page, "pl.nom").fill("Витрели");
  await save(page);
  await open(page, "Витрели");
  await expect(slot(page, "sg.nom")).toBeEmpty();
});

test("старые связанные слова и произвольные формы открываются и переносятся без потерь", async ({ page }) => {
  await start(page);
  const { zip } = await archive(page);
  const manifest = JSON.parse(await zip.file("quillmorn.json")!.async("string"));
  manifest.dictionary = [
    {
      id: "old-f",
      lemma: "Фарина",
      part: "noun",
      hints: { gender: "feminine" },
      related: "old-m",
      forms: [
        { label: "Ед. ч. · Дательный", text: "Фарине" },
        { label: "Диалект", text: "Фаринуне" },
      ],
    },
    {
      id: "old-m",
      lemma: "Гелор",
      part: "noun",
      related: "old-f",
      forms: [
        { label: "Родительный", text: "Гелора" },
        { label: "Винительный", text: "Гелора" },
      ],
    },
    { id: "free", lemma: "Друма", part: "", forms: [{ label: "Устаревшее", text: "Друам" }] },
  ];
  zip.file("quillmorn.json", JSON.stringify(manifest));
  await page.locator("[data-action=import]").click();
  await page.locator("#import-input").setInputFiles({
    name: "legacy.zip",
    mimeType: "application/zip",
    buffer: await zip.generateAsync({ type: "nodebuffer" }),
  });
  await expect(page.locator("#dialog")).toBeHidden();
  await open(page, "Гелор / Фарина");
  await expect(slot(page, "female.sg.dat")).toHaveValue("Фарине");
  await expect(slot(page, "male.sg.acc")).toHaveValue("Гелора");
  await expect(page.getByLabel("Написание формы", { exact: true })).toHaveValue("Фаринуне");
  await close(page);
  expect((await storedBook(page)).dictionary.map((w) => w.id)).toEqual(["old-f", "old-m", "free"]);
  await open(page, "Гелор / Фарина");
  await save(page);
  await expect
    .poll(async () => (await storedBook(page)).dictionary.map((w) => w.id))
    .toEqual(["old-m", "free"]);
  await open(page, "Друма");
  await expect(slot(page, "word")).toHaveValue("Друма");
  await expect(page.getByLabel("Написание формы", { exact: true })).toHaveValue("Друам");
});
