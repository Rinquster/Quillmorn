import { loadModule, type Hunspell } from "hunspell-asm";
import type { SpellRequest, SpellResult } from "./spelling";

type Language = "ru" | "en";
let engine: ReturnType<typeof loadModule> | undefined;
const dictionaries = new Map<Language, Promise<Hunspell>>();
const known = new Map<string, boolean>();

async function dictionary(language: Language, directory: string) {
  async function load() {
    engine ??= loadModule().catch((error) => {
      engine = undefined;
      throw error;
    });
    const read = async (extension: string) => {
      const file = language + "." + extension;
      const response = await fetch(new URL(file, directory));
      if (!response.ok) throw new Error(file);
      return new Uint8Array(await response.arrayBuffer());
    };
    const [factory, aff, dic] = await Promise.all([engine, read("aff"), read("dic")]);
    const affPath = factory.mountBuffer(aff, language + ".aff");
    try {
      const dicPath = factory.mountBuffer(dic, language + ".dic");
      try {
        return factory.create(affPath, dicPath);
      } finally {
        factory.unmount(dicPath);
      }
    } finally {
      factory.unmount(affPath);
    }
  }
  if (!dictionaries.has(language)) {
    dictionaries.set(
      language,
      load().catch((error) => {
        dictionaries.delete(language);
        throw error;
      }),
    );
  }
  return dictionaries.get(language)!;
}

self.onmessage = async ({ data }: MessageEvent<SpellRequest>) => {
  const groups: Record<Language, string[]> = { ru: [], en: [] };
  const incorrect: string[] = [];
  for (const word of data.words) {
    if (known.has(word)) {
      if (!known.get(word)) incorrect.push(word);
    } else {
      groups[/\p{Script=Cyrillic}/u.test(word) ? "ru" : "en"].push(word);
    }
  }
  const failed: string[] = [];
  await Promise.all(
    (["ru", "en"] as const).map(async (lang) => {
      if (!groups[lang].length) return;
      try {
        const checker = await dictionary(lang, data.directory);
        for (const word of groups[lang]) {
          const correct = checker.spell(lang === "ru" ? word.replace(/\u0301/g, "") : word);
          known.set(word, correct);
          if (!correct) incorrect.push(word);
        }
      } catch {
        failed.push(lang.toUpperCase());
      }
    }),
  );
  // The Hunspell handles remain warm when the author opens a different chapter.
  if (known.size > 50000) known.clear();
  const result: SpellResult = { id: data.id, incorrect };
  if (failed.length)
    result.error = `Не удалось открыть словарь ${failed.join(", ")}. Проверьте подключение к редактору и повторите проверку.`;
  self.postMessage(result);
};
