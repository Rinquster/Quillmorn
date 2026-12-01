import type { Node as DocNode } from "prosemirror-model";
import { chapterText, lineFragment, type ChapterText, type LinePiece } from "./chapter-text";
import { annotateFragment, cleanFragment, fragmentForSerialization, noteDescription } from "./content";
import { publicationHtml } from "./publication";
import type { Book } from "./model";

export interface FragmentOptions {
  limit: number;
  format: "txt" | "html";
  markup: boolean;
  inline: boolean;
  notes: boolean;
}
interface Part {
  first: number;
  last: number;
  length: number;
  content: string;
}
export interface FragmentPlan {
  options: FragmentOptions;
  projection: ChapterText;
  parts: Part[];
  issues: { line: number; length: number }[];
  images: Set<string>;
  css: string;
}

function plainText(projection: ChapterText, first: number, last: number, notes: boolean) {
  const annotations = new Map<string, { index: number; last: LinePiece; description: string }>();
  const lines = projection.lines.slice(first, last + 1);
  if (notes)
    for (const line of lines)
      for (const piece of line.pieces) {
        if (!piece.note) continue;
        const { id, kind, body } = piece.note;
        const prev = annotations.get(id);
        if (prev) prev.last = piece;
        else
          annotations.set(id, {
            index: annotations.size + 1,
            last: piece,
            description: noteDescription(kind, body),
          });
      }
  const main = lines
    .map((line) =>
      line.pieces
        .map((piece) => {
          const { note, text } = piece;
          if (!note) return text;
          if (!notes) return note.empty ? (note.kind === "gap" ? "[…]" : "") : text;
          const ref = annotations.get(note.id)!;
          return (
            (note.empty && note.kind === "gap" ? "" : text) + (ref.last === piece ? `[${ref.index}]` : "")
          );
        })
        .join(""),
    )
    .join("\n");
  if (!annotations.size) return main;
  return main + "\n\n" + [...annotations.values()].map((n) => `[${n.index}] ${n.description}`).join("\n");
}

export function planFragments(
  doc: DocNode,
  title: string,
  css: string,
  options: FragmentOptions,
): FragmentPlan {
  if (!Number.isSafeInteger(options.limit) || options.limit < 1)
    throw new Error("Введите целый лимит от одного знака.");
  const projection = chapterText(doc);
  const plan: FragmentPlan = {
    options: { ...options },
    projection,
    parts: [],
    issues: [],
    images: new Set(),
    css,
  };
  function html(first: number, last: number, collect = false) {
    const body = fragmentForSerialization(lineFragment(projection, first, last));
    if (options.notes) {
      const notes = annotateFragment(body);
      if (notes.length) {
        const aside = body.ownerDocument.createElement("aside");
        for (const text of notes) {
          const p = body.ownerDocument.createElement("p");
          p.textContent = text;
          aside.append(p);
        }
        body.append(aside);
      }
    } else cleanFragment(body);
    if (collect) for (const img of body.querySelectorAll("img")) plan.images.add(img.getAttribute("src")!);
    return publicationHtml(title, body, css, options.inline);
  }
  const countHtml = options.format === "html" && options.markup;
  const size = projection.lines.length;
  for (let first = 0; first < size;) {
    const measure = (last: number) =>
      Array.from(countHtml ? html(first, last) : plainText(projection, first, last, options.notes)).length;
    let last = first,
      length = measure(first);
    if (length > options.limit) {
      plan.issues.push({ line: first + 1, length });
      first++;
      continue;
    }
    // Probe progressively so a short fragment never serializes the whole remaining chapter.
    let step = 1;
    while (last < size - 1) {
      const end = Math.min(size - 1, first + step);
      const measured = measure(end);
      if (measured <= options.limit) {
        last = end;
        length = measured;
        step *= 2;
        continue;
      }
      let high = end;
      while (high - last > 1) {
        const mid = last + Math.floor((high - last) / 2);
        const n = measure(mid);
        if (n <= options.limit) {
          last = mid;
          length = n;
        } else high = mid;
      }
      break;
    }
    const content =
      options.format === "html" ? html(first, last, true) : plainText(projection, first, last, options.notes);
    plan.parts.push({ first, last, length, content });
    first = last + 1;
  }
  return plan;
}

export async function downloadFragments(plan: FragmentPlan, book: Book, title: string) {
  if (plan.issues.length) throw new Error("Исправьте строки, которые превышают лимит.");
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const digits = Math.max(3, String(plan.parts.length).length);
  plan.parts.forEach((part, i) =>
    zip.file(`fragment-${String(i + 1).padStart(digits, "0")}.${plan.options.format}`, part.content),
  );
  if (plan.options.format === "html" && !plan.options.inline) zip.file("book.css", plan.css);
  for (const path of plan.images) {
    if (!book.images[path]) throw new Error(`В рукописи нет рисунка ${path}.`);
    zip.file(path, await book.images[path].blob.arrayBuffer());
  }
  const url = URL.createObjectURL(await zip.generateAsync({ type: "blob", compression: "DEFLATE" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (title.replace(/[\\/:*?"<>|]/g, "-") || "Глава") + " — фрагменты.zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
