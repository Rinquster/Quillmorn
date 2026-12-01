import type { PartOfSpeech, WordForm, WordRole } from "./lexicon";
import { normalizeWord } from "./lexicon";
import {
  nounParadigms,
  adjectiveParadigms,
  verbParadigms,
  futureAuxiliaries,
  type CaseEndings,
  type Gender,
} from "./ru-paradigms";
import { adjectiveColumns, caseKeys, pastKeys, personKeys } from "./word-tables";

export type Hints = Record<string, string>;
interface Ending {
  key: string;
  suffix: string;
  prefix?: string;
}
interface InflectionModel {
  ending: string;
  accepts: RegExp;
  slots: Ending[];
}
const fold = (word: string) => normalizeWord(word).toLocaleLowerCase("ru");

export function examples(part: PartOfSpeech, hints: Hints, gender = hints.gender) {
  if (part === "noun")
    return nounParadigms.filter(
      (p) => p.id !== "indeclinable" && (!gender || p.genders.includes(gender as Gender)),
    );
  if (part === "verb")
    return verbParadigms.filter((p) => !hints.conjugation || String(p.conjugation) === hints.conjugation);
  return part === "adjective" ? adjectiveParadigms : [];
}
function caseEndings(
  group: string,
  endings: CaseEndings,
  animacy: "animate" | "inanimate" | "both",
): Ending[] {
  return endings.flatMap((end, i) => {
    const key = group + "." + caseKeys[i];
    if (typeof end === "string") return [{ key, suffix: end }];
    if (animacy === "both")
      return [
        { key: key + ".inanimate", suffix: end[0] },
        { key: key + ".animate", suffix: end[1] },
      ];
    return [{ key, suffix: end[animacy === "animate" ? 1 : 0] }];
  });
}
function modelsFor(part: PartOfSpeech, hints: Hints, reflexive: boolean): InflectionModel[] {
  if (part === "noun" && hints.declension === "fixed")
    return [
      {
        ending: "",
        accepts: /./u,
        slots: ["sg", "pl"].flatMap((n) => caseKeys.map((k) => ({ key: n + "." + k, suffix: "" }))),
      },
    ];
  const models = examples(part, hints).filter((m) => !hints.model || m.id === hints.model);
  return models.map((model) => {
    let slots: Ending[];
    if ("singular" in model) {
      const animacy = hints.animacy === "animate" ? "animate" : "inanimate";
      slots = [...caseEndings("sg", model.singular, animacy), ...caseEndings("pl", model.plural, animacy)];
    } else if ("masculine" in model) {
      slots = adjectiveColumns.flatMap(([gender]) => caseEndings(gender, model[gender], "both"));
    } else {
      const ending = (suffix: string) =>
        reflexive ? suffix + (/[аеёиоуыэюя]$/iu.test(suffix) ? "сь" : "ся") : suffix;
      const perfect = hints.aspect === "perfect";
      slots = [
        { key: "inf", suffix: ending(model.ending) },
        ...personKeys.map((k, i) => ({
          key: (perfect ? "future." : "present.") + k,
          suffix: ending(model.personal[i]),
        })),
        ...pastKeys.map((k, i) => ({ key: "past." + k, suffix: ending(model.past[i]) })),
        ...["sg", "pl"].map((k, i) => ({ key: "imp." + k, suffix: ending(model.imperative[i]) })),
      ];
      if (!perfect)
        slots.push(
          ...personKeys.map((k, i) => ({
            key: "future." + k,
            prefix: futureAuxiliaries[i] + " ",
            suffix: ending(model.ending),
          })),
        );
    }
    return { ending: model.ending, accepts: model.accepts, slots };
  });
}
interface Candidate {
  stem: string;
  model: InflectionModel;
  matches: string[];
  pluralOnly: boolean;
}
function candidates(models: InflectionModel[], seeds: Map<string, string>, noun: boolean) {
  const found: Candidate[] = [];
  for (const model of models) {
    const stems = new Map<string, string>();
    for (const slot of model.slots) {
      const word = seeds.get(slot.key);
      if (!word) continue;
      const prefix = slot.prefix ?? "",
        normalized = fold(word);
      if (
        !normalized.startsWith(prefix) ||
        !normalized.endsWith(slot.suffix) ||
        word.length < prefix.length + slot.suffix.length
      )
        continue;
      const stem = word.slice(prefix.length, word.length - slot.suffix.length);
      if (!stems.has(fold(stem))) stems.set(fold(stem), stem);
    }
    for (const stem of stems.values()) {
      const matches = model.slots
        .filter((slot) => {
          const seed = seeds.get(slot.key);
          return seed !== undefined && fold(seed) === fold((slot.prefix ?? "") + stem + slot.suffix);
        })
        .map((slot) => slot.key);
      const pluralOnly = !model.accepts.test(stem + model.ending);
      // An explicitly supplied plural can have its own stem (including a suppletive one).
      if (matches.length && (!pluralOnly || (noun && matches.includes("pl.nom"))))
        found.push({ model, stem, matches, pluralOnly });
    }
  }
  return found;
}
function bestFit(choices: Candidate[], number: string, canonical: string) {
  let best: Candidate | undefined;
  let bestRank: number[] = [];
  for (const choice of choices) {
    if (choice.pluralOnly && number !== "pl") continue;
    const matches = choice.matches;
    // Prefer evidence in this number, then agreement across both numbers, then the citation form.
    const local = number ? matches.filter((key) => key.startsWith(number + ".")).length : 0;
    const rank = [
      local,
      matches.length,
      Number(matches.includes(canonical)),
      Number(!choice.pluralOnly),
      Number(matches.includes("sg.nom")),
    ];
    const diff = rank.findIndex((value, i) => value !== bestRank[i]);
    if (!best || (diff >= 0 && rank[diff] > bestRank[diff])) {
      bestRank = rank;
      best = choice;
    }
  }
  return best;
}
export function inferForms(part: PartOfSpeech, role: WordRole, hints: Hints, fields: Map<string, WordForm>) {
  const result = new Map<string, string>();
  const paired = part === "noun" && role === "people";
  for (const side of paired ? ["male", "female"] : [""]) {
    const prefix = side ? side + "." : "";
    const source = [...fields].filter(([key, form]) => key.startsWith(prefix) && !!form.text.trim());
    const manual = source.filter(([, form]) => !form.generated);
    const seeds = new Map(
      (manual.length ? manual : source).map(([key, form]) => [
        key.slice(prefix.length),
        form.text.trim().normalize("NFC"),
      ]),
    );
    if (!seeds.size) continue;
    const options = { ...hints };
    if (side) {
      options.gender = side === "male" ? "masculine" : "feminine";
      options.model = hints[side + "Model"] ?? "";
    }
    if (!options.animacy) options.animacy = role === "common" ? "inanimate" : "animate";
    const reflexive =
      options.reflexive === "yes" ||
      (!options.reflexive && [...seeds.values()].some((word) => /с[ья]$/iu.test(word)));
    const choices = candidates(modelsFor(part, options, reflexive), seeds, part === "noun");
    for (const number of part === "noun" ? ["sg", "pl"] : [""]) {
      const canonical = number ? number + ".nom" : part === "verb" ? "inf" : "masculine.nom";
      const chosen = bestFit(choices, number, canonical);
      if (!chosen) continue;
      for (const slot of chosen.model.slots) {
        if (!number || slot.key.startsWith(number + "."))
          result.set(prefix + slot.key, (slot.prefix ?? "") + chosen.stem + slot.suffix);
      }
    }
  }
  return result;
}
