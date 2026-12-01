import type { BookWord, PartOfSpeech, WordForm, WordRole } from "./lexicon";
import { caseLabels } from "./ru-paradigms";
import { caseKeys, tableCells, wordTables, type WordTables } from "./word-tables";
import type { Hints } from "./morphology";

export interface WordGroup {
  id: string;
  title: string;
  members: BookWord[];
}
export interface WordDraft {
  part: PartOfSpeech;
  role: WordRole;
  hints: Hints;
  fields: Map<string, WordForm>;
  extra: WordForm[];
}

export function dictionaryGroups(entries: BookWord[]): WordGroup[] {
  const groups: WordGroup[] = [],
    seen = new Set<string>(),
    byId = new Map(entries.map((w) => [w.id, w]));
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    const mate = entry.related ? byId.get(entry.related) : undefined;
    let members = [entry];
    if (
      !entry.role &&
      mate &&
      !mate.role &&
      mate !== entry &&
      entry.part === "noun" &&
      mate.part === "noun" &&
      mate.related === entry.id
    ) {
      // v2 originally kept the two ethnonyms in separate, reciprocally linked entries.
      const firstFeminine =
        entry.hints?.gender === "feminine" ||
        mate.hints?.gender === "masculine" ||
        (!entry.hints?.gender &&
          !mate.hints?.gender &&
          /[ая]$/iu.test(entry.lemma) &&
          !/[ая]$/iu.test(mate.lemma));
      members = firstFeminine ? [mate, entry] : [entry, mate];
    }
    members.forEach((w) => seen.add(w.id));
    groups.push({ id: members[0].id, title: members.map((w) => w.lemma).join(" / "), members });
  }
  return groups;
}
const primaryKey = (part: PartOfSpeech) =>
  part === "noun" ? "sg.nom" : part === "adjective" ? "masculine.nom" : part === "verb" ? "inf" : "word";

export function openWordGroup(group?: WordGroup): WordDraft {
  const members = group?.members ?? [],
    first = members[0],
    part = first?.part ?? "noun";
  const paired = members.length === 2;
  const role = paired
    ? "people"
    : (first?.role ?? (part === "noun" && /^\p{Lu}/u.test(first?.lemma ?? "") ? "name" : "common"));
  const hints = { ...first?.hints };
  if (!paired && !first?.role && hints.model === "indeclinable") hints.declension = "fixed";
  if (paired) {
    hints.maleModel = first.hints?.model ?? "";
    hints.femaleModel = members[1].hints?.model ?? "";
    delete hints.gender;
  }
  const draft: WordDraft = { part, role, hints, fields: new Map(), extra: [] };
  const cells = tableCells(wordTables(part, role, hints.aspect));
  const store = (key: string | undefined, form: WordForm) => {
    const slot = cells.find((c) => c.key === key);
    if (key && !draft.fields.has(key))
      draft.fields.set(key, { ...form, slot: key, label: slot?.label ?? form.label });
    else draft.extra.push({ ...form, slot: undefined });
  };
  members.forEach((entry, index) => {
    const prefix = paired ? (index === 0 ? "male." : "female.") : "";
    const name = prefix ? (index === 0 ? "Мужское название · " : "Женское название · ") : "";
    const canonical = prefix + primaryKey(part);
    for (const form of entry.forms) {
      let key = form.slot;
      if (!entry.role && !key) {
        key = cells.find((c) => c.label === name + form.label)?.key;
        if (!key && part === "noun") {
          const index = caseLabels.findIndex((c) => c === form.label);
          if (index >= 0) key = prefix + "sg." + caseKeys[index];
        }
      }
      store(key, name && !key ? { ...form, label: name + (form.label || "Дополнительная форма") } : form);
    }
    if (!entry.role) {
      if (!draft.fields.has(canonical)) store(canonical, { label: "Начальная форма", text: entry.lemma });
      else if (!entry.forms.some((f) => f.text === entry.lemma))
        draft.extra.push({ label: "Словарная форма", text: entry.lemma });
    }
  });
  return draft;
}

export function changeRole(draft: WordDraft, role: WordRole) {
  const wasPaired = draft.role === "people";
  if (draft.part === "noun" && wasPaired !== (role === "people")) {
    const side =
      draft.hints.gender === "feminine" ||
      (wasPaired && ![...draft.fields.keys()].some((k) => k.startsWith("male.")))
        ? "female."
        : "male.";
    const source = wasPaired ? side : "",
      dest = wasPaired ? "" : side;
    for (const [key, form] of [...draft.fields]) {
      if (!key.startsWith(source) || !/^(sg|pl)\./.test(key.slice(source.length))) continue;
      const next = dest + key.slice(source.length);
      if (!draft.fields.has(next)) {
        draft.fields.delete(key);
        draft.fields.set(next, { ...form, slot: next });
      }
    }
    if (wasPaired) draft.hints.gender = side === "female." ? "feminine" : "masculine";
  }
  draft.role = role;
}
export function otherForms(draft: WordDraft, layout: WordTables) {
  const visible = new Set(tableCells(layout).map((c) => c.key));
  return [...draft.fields]
    .filter(([key, f]) => !visible.has(key) && !f.generated)
    .map(([, f]) => f)
    .concat(draft.extra);
}

export function saveWordGroup(draft: WordDraft, layout: WordTables, id: string): BookWord {
  const slots = tableCells(layout);
  const forms: WordForm[] = [];
  for (const slot of slots) {
    const form = draft.fields.get(slot.key);
    if (form?.text.trim()) forms.push({ ...form, slot: slot.key, label: slot.label, text: form.text.trim() });
  }
  for (const form of otherForms(draft, layout))
    if (form.text.trim()) forms.push({ ...form, label: form.label.trim(), text: form.text.trim() });
  if (!forms.length) throw new Error("Заполните хотя бы одну ячейку.");
  const text = (key: string) => forms.find((f) => f.slot === key)?.text ?? "";
  const nounTitle = (prefix: string) =>
    text(prefix + "sg.nom") ||
    text(prefix + "pl.nom") ||
    forms.find((f) => f.slot && (f.slot.startsWith(prefix + "sg.") || f.slot.startsWith(prefix + "pl.")))
      ?.text;
  let lemma = "";
  if (draft.part === "noun")
    lemma =
      draft.role === "people"
        ? ["male.", "female."].map(nounTitle).filter(Boolean).join(" / ")
        : (nounTitle("") ?? "");
  else lemma = text(primaryKey(draft.part));
  return {
    id,
    part: draft.part,
    role: draft.part === "noun" ? draft.role : "common",
    lemma: lemma || forms[0].text,
    forms,
    hints: { ...draft.hints },
  };
}
