import type { PartOfSpeech, WordRole } from "./lexicon";
import { caseLabels, personLabels } from "./ru-paradigms";

export const caseKeys = ["nom", "gen", "dat", "acc", "ins", "prep"] as const;
export const personKeys = ["1s", "2s", "3s", "1p", "2p", "3p"] as const;
export const pastKeys = ["m", "f", "n", "pl"] as const;
const pastLabels = ["мужской род", "женский род", "средний род", "мн. ч."];
export const adjectiveColumns = [
  ["masculine", "Мужской род"],
  ["feminine", "Женский род"],
  ["neuter", "Средний род"],
  ["plural", "Мн. ч."],
] as const;

export interface WordCell {
  key: string;
  label: string;
  rowspan?: number;
}
interface Row {
  heading: string;
  cells: WordCell[];
  group?: string;
}
interface Table {
  title: string;
  corner?: string;
  columns?: string[];
  rows: Row[];
}
export interface WordTables {
  single?: WordCell;
  tables: Table[];
  imperative?: Table;
}
const cell = (key: string, label: string): WordCell => ({ key, label });

function nounTable(prefix = "", title = "Падежные формы"): Table {
  const name = prefix ? title + " · " : "";
  return {
    title,
    corner: "Падеж",
    columns: ["Ед. ч.", "Мн. ч."],
    rows: caseLabels.map((heading, i) => ({
      heading,
      cells: [
        cell(prefix + "sg." + caseKeys[i], name + "Ед. ч. · " + heading),
        cell(prefix + "pl." + caseKeys[i], name + "Мн. ч. · " + heading),
      ],
    })),
  };
}
function adjectiveTable(): Table {
  const rows: Row[] = [];
  for (const [i, heading] of caseLabels.entries()) {
    const key = caseKeys[i];
    if (key !== "acc") {
      rows.push({
        heading,
        cells: adjectiveColumns.map(([gender, title]) => cell(gender + "." + key, title + " · " + heading)),
      });
      continue;
    }
    const split = (gender: string) => gender === "masculine" || gender === "plural";
    for (const [variant, description] of [
      ["inanimate", "неодуш."],
      ["animate", "одуш."],
    ] as const) {
      const cells: WordCell[] = [];
      for (const [gender, title] of adjectiveColumns) {
        if (split(gender))
          cells.push(cell(gender + ".acc." + variant, title + " · Винительный (" + description + ")"));
        else if (variant === "inanimate")
          cells.push({ ...cell(gender + ".acc", title + " · Винительный"), rowspan: 2 });
      }
      rows.push({ heading: "Винительный (" + description + ")", cells });
    }
  }
  return {
    title: "Формы прилагательного",
    corner: "Падеж",
    columns: adjectiveColumns.map(([, title]) => title),
    rows,
  };
}
function verbTables(perfect: boolean): WordTables {
  function persons(key: string, title: string): Table {
    return {
      title,
      rows: personKeys.map((id, i) => ({
        heading: (i % 3) + 1 + "-е лицо",
        group: i === 0 ? "Единственное число" : i === 3 ? "Множественное число" : undefined,
        cells: [cell(key + "." + id, title + " · " + personLabels[i])],
      })),
    };
  }
  const past: Table = {
    title: "Прошедшее",
    rows: pastKeys.map((id, i) => ({
      heading: ["Муж. род", "Жен. род", "Ср. род", "Все роды"][i],
      group: i === 0 ? "Единственное число" : i === 3 ? "Множественное число" : undefined,
      cells: [cell("past." + id, "Прошедшее · " + pastLabels[i])],
    })),
  };
  return {
    single: cell("inf", "Инфинитив"),
    tables: [past, ...(perfect ? [] : [persons("present", "Настоящее")]), persons("future", "Будущее")],
    imperative: {
      title: "Повелительное наклонение",
      rows: [
        { heading: "Ед. ч.", cells: [cell("imp.sg", "Повелительное · ед. ч.")] },
        { heading: "Мн. ч.", cells: [cell("imp.pl", "Повелительное · мн. ч.")] },
      ],
    },
  };
}
export function wordTables(part: PartOfSpeech, role: WordRole, aspect?: string): WordTables {
  if (part === "noun")
    return {
      tables:
        role === "people"
          ? [nounTable("male.", "Мужское название"), nounTable("female.", "Женское название")]
          : [nounTable()],
    };
  if (part === "adjective") return { tables: [adjectiveTable()] };
  if (part === "verb") return verbTables(aspect === "perfect");
  return { single: cell("word", "Словоформа"), tables: [] };
}
export function tableCells(layout: WordTables): WordCell[] {
  const tables = layout.imperative ? [...layout.tables, layout.imperative] : layout.tables;
  return [
    ...(layout.single ? [layout.single] : []),
    ...tables.flatMap((t) => t.rows.flatMap((row) => row.cells)),
  ];
}
function drawTable(model: Table, makeInput: (slot: WordCell) => HTMLInputElement) {
  const table = document.createElement("table");
  const caption = table.createCaption();
  caption.textContent = model.title;
  if (model.columns) {
    const header = table.createTHead().insertRow();
    for (const label of [model.corner!, ...model.columns]) {
      const cell = document.createElement("th");
      cell.scope = "col";
      cell.textContent = label;
      header.append(cell);
    }
  }
  const body = table.createTBody();
  for (const spec of model.rows) {
    if (spec.group) {
      const group = document.createElement("th");
      group.colSpan = 2;
      group.className = "number-heading";
      group.textContent = spec.group;
      body.insertRow().append(group);
    }
    const row = body.insertRow(),
      heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = spec.heading;
    row.append(heading);
    for (const field of spec.cells) {
      const td = row.insertCell();
      td.rowSpan = field.rowspan ?? 1;
      td.append(makeInput(field));
    }
  }
  const wrap = document.createElement("div");
  wrap.className = "word-table-wrap";
  wrap.append(table);
  return wrap;
}
export function drawWordTables(
  host: HTMLElement,
  layout: WordTables,
  part: PartOfSpeech,
  makeInput: (slot: WordCell) => HTMLInputElement,
) {
  host.replaceChildren();
  if (layout.single) {
    const label = document.createElement("label");
    label.className = "field standalone-word";
    label.append(layout.single.label, makeInput(layout.single));
    host.append(label);
  }
  const section = document.createElement("div");
  section.className = "word-tables " + (part || "manual") + " columns-" + layout.tables.length;
  for (const table of layout.tables) section.append(drawTable(table, makeInput));
  host.append(section);
  if (layout.imperative) {
    const box = document.createElement("fieldset");
    box.className = "imperative-forms";
    const title = document.createElement("legend");
    title.textContent = layout.imperative.title;
    box.append(title);
    for (const row of layout.imperative.rows) {
      const label = document.createElement("label");
      label.className = "field";
      label.append(row.heading, makeInput(row.cells[0]));
      box.append(label);
    }
    host.append(box);
  }
}
