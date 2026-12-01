import { type Node as DocNode, Fragment } from "prosemirror-model";

export interface LogicalLine {
  from: number;
  to: number;
  offset: number;
  text: string;
  pieces: LinePiece[];
}

export interface LinePiece {
  text: string;
  note?: { id: string; kind: "gap" | "draft"; body: string; empty: boolean };
}

export interface ChapterText {
  doc: DocNode;
  text: string;
  lines: LogicalLine[];
}

const cache = new WeakMap<DocNode, ChapterText>();
const childOffsets = new WeakMap<DocNode, number[]>();

function offsets(node: DocNode) {
  let result = childOffsets.get(node);
  if (!result) {
    result = [];
    node.forEach((_child, offset) => result!.push(offset));
    result.push(node.content.size);
    childOffsets.set(node, result);
  }
  return result;
}

export function chapterText(doc: DocNode): ChapterText {
  const cached = cache.get(doc);
  if (cached) return cached;
  const lines: LogicalLine[] = [];
  let offset = 0;
  function line(from: number, to: number, pieces: LinePiece[]) {
    const text = pieces.map((piece) => piece.text).join("");
    lines.push({ from, to, text, offset, pieces });
    offset += text.length + 1;
  }
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      let start = pos + 1,
        pieces: LinePiece[] = [];
      node.forEach((child, inside) => {
        const at = pos + 1 + inside;
        const draft = child.marks.find((m) => m.type.name === "draft");
        const attr = draft?.attrs ?? (["gap", "empty_draft"].includes(child.type.name) ? child.attrs : null);
        const note: LinePiece["note"] = attr
          ? {
              id: attr.id,
              kind: child.type.name === "gap" ? "gap" : "draft",
              body: attr.note,
              empty: child.type.name === "empty_draft" || (child.type.name === "gap" && !attr.label),
            }
          : undefined;
        if (child.type.name === "hard_break") {
          line(start, at, pieces);
          start = at + 1;
          pieces = [];
        } else if (child.isText) {
          const value = child.text!;
          let cursor = 0;
          for (let lf = value.indexOf("\n"); lf >= 0; lf = value.indexOf("\n", cursor)) {
            pieces.push({ text: value.slice(cursor, lf), note });
            line(start, at + lf, pieces);
            cursor = lf + 1;
            start = at + cursor;
            pieces = [];
          }
          pieces.push({ text: value.slice(cursor), note });
        } else pieces.push({ text: child.type.spec.leafText?.(child) ?? "", note });
      });
      line(start, pos + node.nodeSize - 1, pieces);
      return false;
    }
    if (node.isBlock && node.isLeaf) {
      line(pos, pos + node.nodeSize, [{ text: node.type.name === "figure" ? node.attrs.caption : "" }]);
      return false;
    }
  });
  const result = { doc, text: lines.map((row) => row.text).join("\n"), lines };
  cache.set(doc, result);
  return result;
}

// Keep ancestor wrappers (including list starts) when a complete logical line begins inside a nested block.
export function lineFragment(projection: ChapterText, first: number, last: number): Fragment {
  const from = projection.lines[first].from;
  const to = projection.lines[last].to;
  function cut(node: DocNode, pos: number): DocNode | null {
    if (from <= pos && pos + node.nodeSize <= to) return node;
    if (to <= pos || from >= pos + node.nodeSize) return null;
    if (node.isText)
      return from === to ? null : node.cut(Math.max(0, from - pos), Math.min(node.nodeSize, to - pos));
    if (node.isLeaf) return null;
    const children: DocNode[] = [];
    const starts = offsets(node);
    let firstIndex = 0,
      high = node.childCount;
    while (firstIndex < high) {
      const mid = Math.floor((firstIndex + high) / 2);
      if (pos + 1 + starts[mid + 1] <= from) firstIndex = mid + 1;
      else high = mid;
    }
    for (let i = firstIndex; i < node.childCount && pos + 1 + starts[i] < to; i++) {
      const part = cut(node.child(i), pos + 1 + starts[i]);
      if (part) children.push(part);
    }
    const attrs =
      node.type.name === "ordered_list"
        ? { ...node.attrs, order: node.attrs.order + firstIndex }
        : node.attrs;
    return node.type.createAndFill(attrs, children, node.marks);
  }
  return cut(projection.doc, -1)!.content;
}
