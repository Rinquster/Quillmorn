import type { BookWord } from "./lexicon";

export interface Chapter {
  id: string;
  title: string;
  file: string;
  html: string;
  baselineHtml: string;
  savedHtml: string;
  sourceDraft: string | null;
}

export interface Illustration {
  blob: Blob;
  width: number;
  height: number;
}

export interface Book {
  id: string;
  title: string;
  chapters: Chapter[];
  current: string;
  css: string;
  cssDraft: string | null;
  images: Record<string, Illustration>;
  dictionary: BookWord[];
}

export interface ReplacementRule {
  from: string;
  to: string;
  enabled: boolean;
}

export interface Palette {
  id: string;
  name: string;
  mode: "dark" | "light";
  background: string;
  text: string;
}

export interface Preferences {
  theme: "dark" | "light";
  paletteId: string;
  palettes: Palette[];
  font: string;
  fontSize: number;
  sourceFont: string;
  sourceSize: number;
  textWidth: number;
  lineHeight: number;
  enter: "paragraph" | "break";
  recognizeNotes: boolean;
  smartQuotes: boolean;
  replacements: ReplacementRule[];
  spellcheck: "local" | "browser" | "off";
  symbols: string[];
}

export const fontChoices = ["IBM Plex Serif", "Inter", "Source Code Pro"] as const;
export const punctuationRules = [
  { from: "--", to: "—", label: "Два дефиса → длинное тире (—)" },
  { from: "...", to: "…", label: "Три точки → многоточие (…)" },
] as const;
export const defaults: Preferences = {
  theme: "dark",
  paletteId: "",
  palettes: [],
  font: fontChoices[0],
  fontSize: 20,
  sourceFont: "Source Code Pro",
  sourceSize: 15,
  textWidth: 880,
  lineHeight: 1.72,
  enter: "paragraph",
  recognizeNotes: true,
  smartQuotes: false,
  replacements: punctuationRules.map(({ from, to }) => ({ from, to, enabled: false })),
  spellcheck: "local",
  symbols: ["—", "…", "«", "»", " ", "¹", "²", "³", "₀", "₁", "₂", "₃"],
};

export function newChapter(number: number, siblings: Chapter[] = []): Chapter {
  let title: string;
  let index = number;
  let file: string;
  do {
    title = `Глава ${index}`;
    file = `chapter-${String(index).padStart(2, "0")}.html`;
    index++;
  } while (siblings.some((chapter) => chapter.title === title || chapter.file.toLowerCase() === file));
  const html = "<p></p>";
  return {
    id: crypto.randomUUID(),
    title,
    file,
    html,
    baselineHtml: html,
    savedHtml: html,
    sourceDraft: null,
  };
}

export function initializeBook(book: Book) {
  book.dictionary ??= [];
  for (const chapter of book.chapters) {
    chapter.baselineHtml ??= chapter.html;
    chapter.savedHtml ??= chapter.html;
  }
  return book;
}

export function hasUnsavedText(ch: Chapter) {
  return ch.html !== ch.savedHtml || ch.sourceDraft !== null;
}

export function newBook(title = "Рукопись без названия"): Book {
  const chapter = newChapter(1);
  return {
    id: crypto.randomUUID(),
    title,
    chapters: [chapter],
    current: chapter.id,
    css: "",
    cssDraft: null,
    images: {},
    dictionary: [],
  };
}

export const supportedImages: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export async function readImage(blob: Blob): Promise<Illustration> {
  if (!Object.hasOwn(supportedImages, blob.type)) throw new Error("Выберите PNG, JPEG, WebP, GIF или AVIF.");
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { blob, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
