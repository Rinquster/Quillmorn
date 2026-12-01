import "./dictionary.css";
import type { Book } from "./model";
import type { PartOfSpeech, WordForm, WordRole } from "./lexicon";
import { inferForms } from "./morphology";
import {
  changeRole,
  dictionaryGroups,
  openWordGroup,
  otherForms,
  saveWordGroup,
  type WordDraft,
} from "./word-groups";
import { tableCells, drawWordTables, wordTables, type WordTables, type WordCell } from "./word-tables";
import { drawHints, choice } from "./word-hints";
import { button, byId, closeDialog, flash, icon, openDialog, select } from "./ui";

export function dictionaryDialog(book: Book, changed: () => void) {
  const groups = dictionaryGroups(book.dictionary);
  const drafts = new Map<string, WordDraft>();
  let draft: WordDraft, layout: WordTables;
  const inputs = new Map<string, HTMLInputElement>();
  openDialog(
    "Словарь книги",
    '<div class="word-library">' +
      select("Группа слов", "dictionary-entry", []) +
      '<div id="word-management"></div></div>' +
      '<div id="word-controls" class="word-controls"></div><details id="word-options"><summary>Подсказки для подбора</summary><div id="word-hints" class="word-controls"></div></details>' +
      '<div class="word-inference"><span id="word-infer-action"></span><p class="word-feedback" id="word-feedback" role="status"></p></div>' +
      '<div id="word-forms"></div><details id="word-extra"><summary>Дополнительные формы</summary><div id="extra-rows"></div><div id="extra-action"></div></details>',
    () => {
      const group = groups.find((g) => g.id === entries.value);
      const entry = saveWordGroup(draft, layout, group?.id ?? crypto.randomUUID());
      const memberIds = new Set(group?.members.map((w) => w.id));
      if (book.dictionary.some((w) => !memberIds.has(w.id) && w.lemma === entry.lemma))
        throw new Error("Группа с таким названием уже есть в словаре.");
      if (group) {
        const first = book.dictionary.findIndex((w) => memberIds.has(w.id));
        book.dictionary = book.dictionary.filter((w) => !memberIds.has(w.id));
        book.dictionary.splice(first, 0, entry);
      } else book.dictionary.push(entry);
      changed();
      flash(`Группа «${entry.lemma}» сохранена`);
    },
    "Сохранить",
    true,
  );
  const entries = byId<HTMLSelectElement>("dictionary-entry");
  entries.add(new Option("Новая группа", ""));
  for (const g of groups) entries.add(new Option(g.title, g.id));
  const options = byId<HTMLDetailsElement>("word-options"),
    extras = byId<HTMLDetailsElement>("word-extra");
  const feedback = byId("word-feedback");
  const propose = button("Подобрать", () => {
    const fields = new Map([...draft.fields].filter(([key]) => inputs.has(key)));
    const offered = inferForms(draft.part, draft.role, draft.hints, fields);
    let supplied = 0;
    for (const slot of tableCells(layout)) {
      const current = draft.fields.get(slot.key);
      if (current?.text.trim() && !current.generated) continue;
      const text = offered.get(slot.key) ?? "";
      if (text) {
        draft.fields.set(slot.key, { label: slot.label, slot: slot.key, text, generated: true });
        supplied++;
      } else draft.fields.delete(slot.key);
      const input = inputs.get(slot.key)!;
      input.value = text;
      input.toggleAttribute("data-generated", !!text);
    }
    const filled = [...inputs.values()].filter((input) => input.value.trim()).length;
    const missingSide =
      draft.part === "noun" &&
      draft.role === "people" &&
      ["male.", "female."].find(
        (side) => ![...inputs].some(([key, input]) => key.startsWith(side) && input.value.trim()),
      );
    if (!offered.size) feedback.textContent = "Добавьте ещё одну форму или укажите слово-образец.";
    else if (missingSide)
      feedback.textContent = `Введите одну форму ${missingSide === "male." ? "мужского" : "женского"} названия.`;
    else
      feedback.textContent = supplied
        ? `Заполнено ${filled} из ${inputs.size} ячеек.`
        : "Все формы уже введены.";
    updateButtons();
  });
  propose.id = "word-infer";
  byId("word-infer-action").append(propose);
  const remove = button(
    "Удалить группу",
    () => {
      const ids = new Set(groups.find((g) => g.id === entries.value)?.members.map((w) => w.id));
      book.dictionary = book.dictionary.filter((w) => !ids.has(w.id));
      for (const word of book.dictionary) if (word.related && ids.has(word.related)) delete word.related;
      changed();
      closeDialog();
    },
    "text-button",
  );
  byId("word-management").append(remove);
  function updateButtons() {
    propose.hidden = !draft.part;
    propose.disabled = ![...inputs.values()].some((i) => i.value.trim());
    byId<HTMLButtonElement>("dialog-submit").disabled =
      propose.disabled && !otherForms(draft, layout).some((f) => f.text.trim());
  }
  function makeInput(slot: WordCell) {
    const input = document.createElement("input"),
      current = draft.fields.get(slot.key);
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.dataset.slot = slot.key;
    input.setAttribute("aria-label", slot.label);
    input.value = current?.text ?? "";
    input.toggleAttribute("data-generated", !!current?.generated);
    input.oninput = () => {
      draft.fields.set(slot.key, { slot: slot.key, label: slot.label, text: input.value });
      input.removeAttribute("data-generated");
      feedback.textContent = "";
      updateButtons();
    };
    inputs.set(slot.key, input);
    return input;
  }
  function drawExtras() {
    const rows = byId("extra-rows");
    rows.replaceChildren();
    for (const form of otherForms(draft, layout)) {
      const row = document.createElement("div");
      row.className = "word-extra-row";
      for (const [key, label] of [
        ["label", "Подпись формы"],
        ["text", "Написание формы"],
      ] as const) {
        const input = document.createElement("input");
        input.setAttribute("aria-label", label);
        input.placeholder = label;
        input.value = form[key];
        input.spellcheck = false;
        input.oninput = () => {
          form[key] = input.value;
          updateButtons();
        };
        row.append(input);
      }
      const del = button(
        "",
        () => {
          if (form.slot && draft.fields.get(form.slot) === form) draft.fields.delete(form.slot);
          else draft.extra = draft.extra.filter((f) => f !== form);
          drawExtras();
          updateButtons();
        },
        "icon",
      );
      del.append(icon("close"));
      del.setAttribute("aria-label", "Убрать дополнительную форму");
      row.append(del);
      rows.append(row);
    }
  }
  byId("extra-action").append(
    button(
      "Добавить форму",
      () => {
        draft.extra.push({ label: "", text: "" });
        drawExtras();
        byId("extra-rows").lastElementChild?.querySelectorAll("input")[1]?.focus();
      },
      "text-button",
    ),
  );
  function redraw() {
    const focus = (document.activeElement as HTMLElement)?.id;
    const controls = byId("word-controls"),
      advanced = byId("word-hints");
    controls.replaceChildren();
    advanced.replaceChildren();
    inputs.clear();
    feedback.textContent = "";
    controls.append(
      choice(
        "Часть речи",
        "word-part",
        [
          ["noun", "Существительное"],
          ["adjective", "Прилагательное"],
          ["verb", "Глагол"],
          ["", "Другое"],
        ],
        draft.part,
        (val) => {
          draft.part = val as PartOfSpeech;
          redraw();
        },
      ),
    );
    if (draft.part === "noun")
      controls.append(
        choice(
          "Роль",
          "word-role",
          [
            ["common", "Нарицательное"],
            ["name", "Имя"],
            ["people", "Народ"],
          ],
          draft.role,
          (val) => {
            changeRole(draft, val as WordRole);
            hintsChanged();
          },
        ),
      );
    drawHints(controls, advanced, draft, hintsChanged);
    options.hidden = !advanced.children.length;
    layout = wordTables(draft.part, draft.role, draft.hints.aspect);
    drawWordTables(byId("word-forms"), layout, draft.part, makeInput);
    drawExtras();
    updateButtons();
    const previousControl = focus ? document.getElementById(focus) : null;
    if (previousControl && (controls.contains(previousControl) || advanced.contains(previousControl)))
      previousControl.focus({ preventScroll: true });
  }
  function hintsChanged() {
    // A changed hint can update previous suggestions. Handwritten and deliberately empty cells stay put.
    const next = tableCells(wordTables(draft.part, draft.role, draft.hints.aspect));
    const fields = new Map(
      next.flatMap((slot) => {
        const form = draft.fields.get(slot.key);
        return form ? [[slot.key, form] as const] : [];
      }),
    );
    if ([...fields.values()].some((f) => f.generated)) {
      const suggestions = inferForms(draft.part, draft.role, draft.hints, fields);
      for (const [key, form] of fields)
        if (form.generated && suggestions.has(key)) form.text = suggestions.get(key)!;
    }
    redraw();
  }
  function load() {
    const group = groups.find((g) => g.id === entries.value);
    draft = drafts.get(entries.value) ?? openWordGroup(group);
    drafts.set(entries.value, draft);
    remove.hidden = !group;
    options.open = false;
    redraw();
    extras.open = otherForms(draft, layout).length > 0 || !draft.part;
    if (!group && !draft.fields.size) feedback.textContent = "Введите знакомую форму в любую ячейку.";
  }
  entries.onchange = load;
  load();
}
