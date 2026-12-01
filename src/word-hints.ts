import type { WordDraft } from "./word-groups";
import { examples } from "./morphology";

type MenuOption = readonly [string, string];
export function choice(
  label: string,
  id: string,
  items: readonly MenuOption[],
  initial: string,
  onChange: (value: string) => void,
) {
  const field = document.createElement("label");
  field.className = "field";
  field.append(label);
  const control = document.createElement("select");
  control.id = id;
  for (const [key, title] of items) control.add(new Option(title, key));
  if (items.some(([key]) => key === initial)) control.value = initial;
  control.onchange = () => onChange(control.value);
  field.append(control);
  return field;
}
export function drawHints(host: HTMLElement, advanced: HTMLElement, draft: WordDraft, redraw: () => void) {
  const { part, role, hints } = draft;
  function hint(parent: HTMLElement, key: string, label: string, items: readonly MenuOption[]) {
    parent.append(
      choice(label, "hint-" + key, items, hints[key] ?? "", (v) => {
        hints[key] = v;
        redraw();
      }),
    );
  }
  const sample = (key: string, label: string, gender?: string) => {
    const models = examples(part, hints, gender);
    const opts: MenuOption[] = [["", "Автоматически"], ...models.map((m) => [m.id, m.example] as const)];
    if (hints[key] && !models.some((m) => m.id === hints[key])) delete hints[key];
    hint(advanced, key, label, opts);
  };
  if (part === "noun") {
    if (role !== "people")
      hint(host, "gender", "Род", [
        ["", "По форме"],
        ["masculine", "Мужской"],
        ["feminine", "Женский"],
        ["neuter", "Средний"],
      ]);
    hint(advanced, "animacy", "Одушевлённость", [
      ["", "По роли"],
      ["animate", "Одушевлённое"],
      ["inanimate", "Неодушевлённое"],
    ]);
    hint(advanced, "declension", "Склонение", [
      ["regular", "Склоняемое"],
      ["fixed", "Несклоняемое"],
    ]);
    if (hints.declension !== "fixed") {
      if (role === "people") {
        sample("maleModel", "Образец мужского названия", "masculine");
        sample("femaleModel", "Образец женского названия", "feminine");
      } else sample("model", "Слово-образец");
    }
  } else if (part === "verb") {
    hint(host, "conjugation", "Спряжение", [
      ["", "По форме"],
      ["1", "Первое"],
      ["2", "Второе"],
    ]);
    hint(host, "aspect", "Вид", [
      ["imperfect", "Несовершенный"],
      ["perfect", "Совершенный"],
    ]);
    hint(advanced, "reflexive", "Возвратность", [
      ["", "По форме"],
      ["yes", "Возвратный"],
      ["no", "Невозвратный"],
    ]);
    sample("model", "Слово-образец");
  } else if (part === "adjective") sample("model", "Слово-образец");
}
