import { diffArrays } from "diff";

export type RevisionKind = "saved" | "pending";
export interface Revision {
  from: number;
  to: number;
  kind: RevisionKind;
}
interface Span {
  a: number;
  b: number;
  from: number;
  to: number;
  same: boolean;
}
export interface ReviewJob {
  baseline: string;
  saved: string;
  current: string;
}
export interface ReviewResult {
  marks: Revision[];
  approximate: boolean;
}

export function compareVersions({ baseline, saved, current }: ReviewJob): ReviewResult {
  let approximate = false;
  function align(a: string, b: string): Span[] {
    if (a === b) return [{ a: 0, b: a.length, from: 0, to: b.length, same: true }];
    const tokens = (s: string) => s.match(/[\p{L}\p{N}\p{M}]+|[^\S\n]+|\n|[^\s]/gu) ?? [];
    const changes = diffArrays(tokens(a), tokens(b), { timeout: 850 });
    if (!changes) {
      approximate = true;
      return [{ a: 0, b: a.length, from: 0, to: b.length, same: false }];
    }
    const spans: Span[] = [];
    let left = 0,
      right = 0;
    for (const change of changes) {
      const length = change.value.join("").length;
      const same = !change.added && !change.removed;
      const span = {
        a: left,
        b: left + (change.added ? 0 : length),
        from: right,
        to: right + (change.removed ? 0 : length),
        same,
      };
      const last = spans.at(-1);
      if (last && !same && !last.same) {
        last.b = span.b;
        last.to = span.to;
      } else spans.push(span);
      left = span.b;
      right = span.to;
    }
    return spans;
  }
  const old = align(baseline, saved).filter((s) => !s.same);
  const recent = align(saved, current);
  const marks: Revision[] = recent
    .filter((s) => !s.same)
    .map(({ from, to }) => ({ from, to, kind: "pending" }));
  let index = 0;
  for (const prior of old) {
    while (index < recent.length - 1 && recent[index].b < prior.from) index++;
    for (let i = index; i < recent.length && recent[i].a <= prior.to; i++) {
      const s = recent[i];
      if (!s.same) continue;
      const start = Math.max(s.a, prior.from),
        end = Math.min(s.b, prior.to);
      if (end > start || (start === end && prior.from === prior.to)) {
        marks.push({ from: s.from + start - s.a, to: s.from + end - s.a, kind: "saved" });
        if (prior.from === prior.to) break;
      }
    }
    if (!recent.length && prior.from === prior.to && !current.length)
      marks.push({ from: 0, to: 0, kind: "saved" });
  }
  return { marks: marks.sort((a, b) => a.from - b.from || a.to - b.to), approximate };
}
self.onmessage = ({ data }: MessageEvent<ReviewJob>) => self.postMessage(compareVersions(data));
