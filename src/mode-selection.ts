import { defaultTreeAdapter, parseFragment, type DefaultTreeAdapterTypes as Tree } from "parse5";
import type { Node as DocNode } from "prosemirror-model";
import { AllSelection, NodeSelection, TextSelection, type Selection } from "prosemirror-state";
import { offsetAfterEdit } from "./search-text";

export interface CaretRange {
  anchor: number;
  head: number;
}

// Textblock boundaries and atoms occupy a position even in an empty paragraph.
const open = "\u0001";
const close = "\u0002";
const atom = "\ufffc";
interface Run {
  from: number;
  to: number;
  start: number;
  end: number;
  text: string;
}

class Positions {
  text = "";
  runs: Run[] = [];

  add(text: string, from: number, to: number) {
    if (!text.length) return;
    const start = this.text.length;
    this.text += text;
    this.runs.push({ from, to, start, end: this.text.length, text });
  }

  // Markup between two runs contributes no manuscript characters.
  indexAt(pos: number) {
    let next: Run | undefined;
    for (const run of this.runs) {
      if (pos < run.from) {
        if (!next || run.from < next.from) next = run;
      } else if (pos < run.to) {
        if (pos === run.from || run.text === close) return run.start;
        if (run.text === open) return run.end;
        return run.start + Math.round(((pos - run.from) / (run.to - run.from)) * (run.end - run.start));
      }
    }
    return next?.start ?? this.text.length;
  }

  positionAt(index: number, side: number) {
    const i = this.runs.findIndex((r) => r.end > index);
    if (i < 0) return this.runs.at(-1)?.to ?? 0;
    const run = this.runs[i];
    const prev = this.runs[i - 1];
    if (index === run.start && prev && (side < 0 || (!side && run.text === close))) return prev.to;
    return run.from + Math.round(((index - run.start) / (run.end - run.start)) * (run.to - run.from));
  }
}

function prosePositions(doc: DocNode) {
  const positions = new Positions();
  function visit(node: DocNode, pos: number) {
    if (node.isText) positions.add(node.text!, pos, pos + node.nodeSize);
    else if (node.isLeaf) positions.add(node.type.name === "hard_break" ? "\n" : atom, pos, pos + 1);
    else {
      if (node.isTextblock) positions.add(open, pos, pos + 1);
      node.forEach((child, offset) => visit(child, pos + 1 + offset));
      if (node.isTextblock) positions.add(close, pos + node.nodeSize - 1, pos + node.nodeSize);
    }
  }
  visit(doc, -1);
  return positions;
}

function htmlPositions(html: string) {
  const positions = new Positions();
  const decoder = document.createElement("textarea");
  function hasText(node: Tree.ChildNode): boolean {
    return "value" in node ? !!node.value : "childNodes" in node && node.childNodes.some(hasText);
  }
  function isAtom(node: Tree.Element) {
    if (node.tagName !== "span") return node.tagName === "figure" || node.tagName === "hr";
    return node.attrs.some(({ name }) =>
      name === "data-qm-gap" || name === "data-qm-empty" || (name === "data-qm-draft" && !hasText(node)),
    );
  }
  function visit(node: Tree.ChildNode) {
    const loc = node.sourceCodeLocation;
    if ("value" in node && loc) {
      let start = loc.startOffset;
      const parent = node.parentNode;
      if (parent && "tagName" in parent && parent.tagName === "pre" &&
        start === parent.sourceCodeLocation?.startTag?.endOffset) {
        // HTML parsing consumes the first line feed immediately after <pre>.
        const newline = /^(\r\n?|\n|&(?:#0*10|#x0*a|NewLine);)/i.exec(html.slice(start, loc.endOffset));
        if (newline) start += newline[0].length;
      }
      const raw = html.slice(start, loc.endOffset);
      if (raw !== node.value) {
        const base = start;
        for (const match of raw.matchAll(/&(?:#[\da-fx]+|[a-z][\da-z]*);|\r\n?/gi)) {
          const at = base + match.index;
          positions.add(html.slice(start, at), start, at);
          decoder.innerHTML = match[0];
          start = at + match[0].length;
          positions.add(decoder.value, at, start);
        }
      }
      positions.add(html.slice(start, loc.endOffset), start, loc.endOffset);
    } else if ("tagName" in node) {
      const name = node.tagName;
      const block = /^(p|h[1-6]|pre)$/.test(name);
      const atomic = isAtom(node);
      if (loc && (atomic || name === "br")) {
        positions.add(atomic ? atom : "\n", loc.startOffset, loc.endOffset);
        return;
      }
      const { startTag, endTag } = node.sourceCodeLocation ?? {};
      if (block && startTag) positions.add(open, startTag.startOffset, startTag.endOffset);
      node.childNodes.forEach(visit);
      if (block && endTag) positions.add(close, endTag.startOffset, endTag.endOffset);
    }
  }
  const tree = parseFragment(html, {
    sourceCodeLocationInfo: true,
    treeAdapter: {
      ...defaultTreeAdapter,
      // Text moved before a table by HTML parsing can come from disjoint parts of the source.
      insertTextBefore(parent, text, before) {
        defaultTreeAdapter.insertBefore(parent, defaultTreeAdapter.createTextNode(text), before);
      },
    },
  });
  tree.childNodes.forEach(visit);
  return positions;
}

// Match surrounding content by its position in reading order. HTML import may fold whitespace
// and, one level below that, supply implicit paragraphs (e.g. inside list items or table cells).
const whitespace = /[\t\n\f\r ]/g;
const blockEdges = /[\u0001\u0002]/g;
function align(from: string, to: string, at: number, layout = whitespace): number {
  if (from === to) return at;
  const gap = new RegExp(layout.source);
  let left = at;
  let right = at;
  while (left && gap.test(from[left - 1])) left--;
  while (right < from.length && gap.test(from[right])) right++;
  const before = from.replace(layout, "");
  const after = to.replace(layout, "");
  let remaining = from.slice(0, left).replace(layout, "").length;
  if (before !== after)
    remaining = layout === whitespace
      ? align(before, after, remaining, blockEdges)
      : offsetAfterEdit(before, after, remaining);
  let start = 0;
  while (remaining && start < to.length) {
    if (!gap.test(to[start++])) remaining--;
  }
  let end = start;
  while (end < to.length && gap.test(to[end])) end++;
  if (at === right) return end;
  return start + offsetAfterEdit(from.slice(left, right), to.slice(start, end), at - left);
}

function transfer(range: CaretRange, from: Positions, to: Positions) {
  const point = (pos: number, side: number) =>
    to.positionAt(align(from.text, to.text, from.indexAt(pos)), side);
  const direction = Math.sign(range.head - range.anchor);
  const anchor = point(range.anchor, direction);
  return { anchor, head: direction ? point(range.head, -direction) : anchor };
}

export function selectionInHtml(doc: DocNode, html: string, selection: Selection): CaretRange {
  if (selection instanceof AllSelection) return { anchor: 0, head: html.length };
  return transfer(selection, prosePositions(doc), htmlPositions(html));
}

export function selectionInProse(doc: DocNode, html: string, range: CaretRange): Selection {
  if (html.length && Math.abs(range.head - range.anchor) === html.length) return new AllSelection(doc);
  const source = htmlPositions(html);
  const prose = prosePositions(doc);
  const leaf = source.runs.find((r) => r.text === atom && r.from < range.head && range.head < r.to);
  if (leaf && range.anchor >= leaf.from && range.anchor <= leaf.to) {
    range = { anchor: leaf.from, head: leaf.to };
  }
  const { anchor, head } = transfer(range, source, prose);
  const from = Math.min(anchor, head);
  const node = doc.nodeAt(from);
  if (node?.isAtom && NodeSelection.isSelectable(node) && Math.abs(head - anchor) === node.nodeSize)
    return NodeSelection.create(doc, from);
  return TextSelection.between(doc.resolve(anchor), doc.resolve(head));
}
