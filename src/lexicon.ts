export type PartOfSpeech = "" | "noun" | "adjective" | "verb";
export type WordRole = "common" | "name" | "people";
export interface WordForm {
  label: string;
  text: string;
  slot?: string;
  generated?: boolean;
}
export interface BookWord {
  id: string;
  lemma: string;
  part: PartOfSpeech;
  role?: WordRole;
  forms: WordForm[];
  related?: string;
  hints?: Record<string, string>;
}
export function normalizeWord(text: string) {
  return text
    .normalize("NFC")
    .replace(/[’ʼ]/g, "'")
    .replace(/[\u2010\u2011]/g, "-");
}
export function approvedWords(entries: BookWord[]) {
  const words = new Set<string>();
  for (const entry of entries) {
    const spellings = entry.forms.map((form) => form.text);
    if (!entry.role) spellings.push(entry.lemma); // Older entries could store their only spelling in the title.
    for (const text of spellings) {
      const word = normalizeWord(text);
      words.add(word);
      if (word === word.toLocaleLowerCase("ru"))
        words.add(word.charAt(0).toLocaleUpperCase("ru") + word.slice(1));
    }
  }
  return words;
}
export function readLexicon(value: unknown): BookWord[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Проверьте словарь в рабочем архиве.");
  const ids = new Set<string>();
  return value.map((word) => {
    if (
      !word ||
      typeof word.id !== "string" ||
      ids.has(word.id) ||
      typeof word.lemma !== "string" ||
      !word.lemma.trim() ||
      !["", "noun", "adjective", "verb"].includes(word.part) ||
      !Array.isArray(word.forms) ||
      !word.forms.every((f: WordForm) => f && typeof f.text === "string" && typeof f.label === "string")
    )
      throw new Error("Некорректная запись словаря книги.");
    ids.add(word.id);
    return {
      id: word.id,
      lemma: word.lemma,
      part: word.part,
      role: ["common", "name", "people"].includes(word.role) ? word.role : undefined,
      forms: word.forms.map(({ label, text, slot, generated }: WordForm) => ({
        label,
        text,
        slot: typeof slot === "string" ? slot : undefined,
        generated: generated === true || undefined,
      })),
      related: typeof word.related === "string" ? word.related : undefined,
      hints:
        word.hints &&
        typeof word.hints === "object" &&
        Object.values(word.hints).every((v) => typeof v === "string")
          ? word.hints
          : undefined,
    };
  });
}
