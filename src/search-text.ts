interface Point {
  node: Node;
  offset: number;
}
interface Run {
  from: number;
  to: number;
  point(offset: number): Point;
}

export class SearchText {
  private constructor(private root: HTMLElement) {}
  private runs: Run[] = [];
  text = "";

  private append(text: string, point: Run["point"]) {
    if (!text.length) return;
    const from = this.text.length;
    this.text += text;
    this.runs.push({ from, to: this.text.length, point });
  }

  private read(node: Node) {
    if (node instanceof Text) {
      this.append(node.data, (offset) => ({ node, offset }));
      return;
    }
    node.childNodes.forEach((child, index) => {
      if (child instanceof HTMLBRElement) {
        if (!child.classList.contains("ProseMirror-trailingBreak"))
          this.append("\n", (offset) => ({ node, offset: index + offset }));
      } else this.read(child);
    });
  }

  static prose(root: HTMLElement) {
    const result = new SearchText(root);
    let previous: Element | undefined;
    for (const block of root.querySelectorAll("p, h1, h2, h3, h4, h5, h6, pre, figure, hr")) {
      if (previous) {
        const last = previous;
        result.append("\n", (offset) =>
          offset ? { node: block, offset: 0 } : { node: last, offset: last.childNodes.length },
        );
      }
      result.read(block);
      previous = block;
    }
    return result;
  }

  static source(mirror: HTMLElement) {
    const result = new SearchText(mirror);
    result.read(mirror);
    return result;
  }

  private point(offset: number, end: boolean) {
    // At a formatting or paragraph boundary, start inside the next run and end inside the previous one.
    const index = end ? offset - 1 : offset;
    let left = 0,
      right = this.runs.length - 1;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (this.runs[mid].to <= index) left = mid + 1;
      else right = mid;
    }
    const run = this.runs[left];
    return run.point(offset - run.from);
  }

  range(from: number, to: number) {
    if (from === to) {
      const range = new Range();
      const point = this.runs.length
        ? this.point(from, from === this.text.length)
        : { node: this.root.firstChild ?? this.root, offset: 0 };
      range.setStart(point.node, point.offset);
      range.collapse(true);
      return range;
    }
    const start = this.point(from, false),
      end = this.point(to, true);
    const range = new Range();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range;
  }
}

export function offsetAfterEdit(before: string, after: string, offset: number) {
  let prefix = 0;
  const limit = Math.min(before.length, after.length);
  while (prefix < limit && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;
  if (offset <= prefix) return offset;
  let suffix = 0;
  while (
    suffix < limit - prefix &&
    before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  )
    suffix++;
  return offset >= before.length - suffix ? after.length - (before.length - offset) : prefix;
}
