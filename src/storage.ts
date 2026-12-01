import { defaults, type Book, type Preferences } from "./model";

interface RecordEntry {
  id: string;
  version: number;
  book: Book;
}
const dbName = "quillmorn";
const prefsKey = "quillmorn.preferences.v1";

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function completion(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Запись рукописи прервана."));
    tx.onerror = () => reject(tx.error);
  });
}

export class Library {
  private constructor(private db: IDBDatabase) {}

  static async open() {
    const open = indexedDB.open(dbName, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("books", { keyPath: "id" });
      open.result.createObjectStore("titles", { keyPath: "id" });
      open.result.createObjectStore("preferences");
    };
    return new Library(await request(open));
  }

  async current(): Promise<string | undefined> {
    return request(this.db.transaction("preferences").objectStore("preferences").get("current"));
  }

  async select(id: string) {
    const tx = this.db.transaction("preferences", "readwrite");
    tx.objectStore("preferences").put(id, "current");
    await completion(tx);
  }

  async list(): Promise<{ id: string; title: string }[]> {
    return request(this.db.transaction("titles").objectStore("titles").getAll());
  }

  async load(id: string): Promise<RecordEntry | undefined> {
    return request(this.db.transaction("books").objectStore("books").get(id));
  }

  async write(book: Book, expected: number): Promise<{ id: string; title: string; version: number }> {
    const tx = this.db.transaction(["books", "titles", "preferences"], "readwrite");
    const books = tx.objectStore("books");
    // Read the revision and write its successor in the same transaction across tabs.
    const check = books.get(book.id);
    let version = expected + 1;
    check.onsuccess = () => {
      const current: RecordEntry | undefined = check.result;
      if ((current?.version ?? 0) !== expected) {
        book.id = crypto.randomUUID();
        book.title += " (копия)";
        version = 1;
      }
      books.put({ id: book.id, version, book });
      tx.objectStore("titles").put({ id: book.id, title: book.title });
      tx.objectStore("preferences").put(book.id, "current");
    };
    await completion(tx);
    return { id: book.id, title: book.title, version };
  }
}

export function loadPreferences(): Preferences {
  const prefs = structuredClone(defaults);
  try {
    const input = JSON.parse(localStorage.getItem(prefsKey) || "{}");
    if (input.theme === "light") prefs.theme = "light";
    if (Array.isArray(input.palettes))
      prefs.palettes = input.palettes.filter((p: unknown) => {
        if (!p || typeof p !== "object") return false;
        return (
          "id" in p &&
          typeof p.id === "string" &&
          !!p.id &&
          "name" in p &&
          typeof p.name === "string" &&
          !!p.name.trim() &&
          "mode" in p &&
          (p.mode === "light" || p.mode === "dark") &&
          [Reflect.get(p, "background"), Reflect.get(p, "text")].every(
            (c) => typeof c === "string" && /^#[\da-f]{6}$/i.test(c),
          )
        );
      });
    if (prefs.palettes.some((p) => p.id === input.paletteId)) prefs.paletteId = input.paletteId;
    for (const key of ["font", "sourceFont"] as const)
      if (typeof input[key] === "string" && input[key].trim()) prefs[key] = input[key].trim();
    for (const [key, min, max] of [
      ["sourceSize", 12, 40],
      ["textWidth", 360, 1600],
      ["lineHeight", 1, 3],
    ] as const)
      if (Number.isFinite(input[key])) prefs[key] = Math.max(min, Math.min(max, input[key]));
    if (Number.isFinite(input.fontSize)) prefs.fontSize = Math.max(14, Math.min(32, input.fontSize));
    if (input.enter === "break") prefs.enter = "break";
    if (typeof input.recognizeNotes === "boolean") prefs.recognizeNotes = input.recognizeNotes;
    if (typeof input.smartQuotes === "boolean") prefs.smartQuotes = input.smartQuotes;
    if (Array.isArray(input.replacements))
      prefs.replacements = input.replacements.filter(
        (r: unknown) =>
          typeof r === "object" &&
          r !== null &&
          "from" in r &&
          typeof r.from === "string" &&
          r.from.length > 0 &&
          "to" in r &&
          typeof r.to === "string" &&
          "enabled" in r &&
          typeof r.enabled === "boolean",
      );
    if (input.spellcheck === false || input.spellcheck === "off") prefs.spellcheck = "off";
    if (input.spellcheck === "browser") prefs.spellcheck = "browser";
    if (
      Array.isArray(input.symbols) &&
      input.symbols.every((s: unknown) => typeof s === "string" && s.length > 0)
    )
      prefs.symbols = input.symbols;
  } catch {
    /* Use the defaults if preferences are unavailable. */
  }
  return prefs;
}

export function savePreferences(prefs: Preferences) {
  localStorage.setItem(prefsKey, JSON.stringify(prefs));
}
