import { NodeSelection, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

export function rangeRect(range: Range) {
  const rect = range.getBoundingClientRect();
  if (rect.height) return rect;
  const node = range.startContainer;
  const el = node instanceof Element ? node : node.parentElement!;
  return el.getBoundingClientRect();
}

export function revealRange(scroller: HTMLElement, range: Range) {
  const rect = rangeRect(range),
    viewport = scroller.getBoundingClientRect();
  if (rect.top < viewport.top + 6 || rect.bottom > viewport.bottom - 6)
    scroller.scrollTop += rect.top - viewport.top - viewport.height * 0.4;
}

export function selectRange(view: EditorView, range: Range) {
  const { startContainer: start, endContainer: end } = range;
  const doc = view.state.doc;
  const element = start instanceof Element ? start : start.parentElement;
  const atom = element?.closest("figure, [data-qm-gap], [data-qm-empty]");
  let selection;
  if (atom?.contains(end) && atom.parentNode) {
    const index = Array.prototype.indexOf.call(atom.parentNode.childNodes, atom);
    selection = NodeSelection.create(doc, view.posAtDOM(atom.parentNode, index, 1));
  } else {
    selection = TextSelection.between(
      doc.resolve(view.posAtDOM(start, range.startOffset, 1)),
      doc.resolve(view.posAtDOM(end, range.endOffset, -1)),
    );
  }
  view.dispatch(view.state.tr.setSelection(selection).setMeta("addToHistory", false));
}

export function drawRail(
  rail: HTMLElement,
  scroller: HTMLElement,
  count: number,
  current: number,
  range: (index: number) => Range,
  label: (index: number) => string,
  options: { kind?: (index: number) => string; position?: (contentY: number) => number } = {},
) {
  const height = rail.clientHeight;
  if (!height || !count) {
    rail.replaceChildren();
    return;
  }
  const top = scroller.getBoundingClientRect().top + scroller.clientTop - scroller.scrollTop;
  const scale = height / scroller.scrollHeight;
  const bins = new Map<number, { index: number; y: number }>();
  const place = (index: number) => {
    const rect = rangeRect(range(index));
    const center = rect.top - top + Math.min(rect.height, 16) / 2;
    const y = Math.max(3, Math.min(height - 3, options.position ? options.position(center) : center * scale));
    const bin = Math.floor(y / 5);
    if (!bins.has(bin) || index === current) bins.set(bin, { index, y });
    return bin;
  };
  const divide = (left: number, right: number, a: number, b: number) => {
    if (right - left < 2 || a === b) return;
    const mid = Math.floor((left + right) / 2),
      at = place(mid);
    divide(left, mid, a, at);
    divide(mid, right, at, b);
  };
  divide(0, count - 1, place(0), place(count - 1));
  if (current >= 0 && current < count) place(current);
  const fragment = document.createDocumentFragment();
  for (const { index, y } of bins.values()) {
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.dataset.index = String(index);
    if (options.kind) button.dataset.kind = options.kind(index);
    button.style.top = y + "px";
    button.title = label(index);
    button.setAttribute("aria-label", button.title);
    if (index === current) button.setAttribute("aria-current", "true");
    fragment.append(button);
  }
  rail.replaceChildren(fragment);
}
