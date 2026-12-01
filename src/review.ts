import type { EditorView } from "prosemirror-view";
import { chapterText } from "./chapter-text";
import { parseChapter, sourceForAuthor } from "./content";
import type { Chapter } from "./model";
import { drawRail, rangeRect, revealRange, selectRange } from "./rail";
import type { ReviewJob, ReviewResult, Revision } from "./review.worker";
import { SearchText } from "./search-text";
import { byId } from "./ui";

export class ChapterReview {
  private toggle = byId<HTMLButtonElement>("review-toggle");
  private rail = byId("review-rail");
  private overlay = byId("review-overlay");
  private scroll = byId("document-scroll");
  private mirror = byId("source-mirror");
  private status = byId("review-status");
  private enabled = false;
  private frame = 0;
  private worker?: Worker;
  private input?: ReviewJob;
  private scope = "";
  private marks: Revision[] = [];
  private active = -1;
  private cache = new Map<string, string>();
  private native = typeof Highlight !== "undefined" && !!CSS.highlights;

  constructor(
    private view: EditorView,
    private source: HTMLTextAreaElement,
    private chapter: () => Chapter,
  ) {
    this.toggle.onclick = () => {
      this.enabled = !this.enabled;
      this.toggle.setAttribute("aria-pressed", String(this.enabled));
      byId("review-tools").hidden = !this.enabled;
      this.input = undefined;
      this.stop();
      if (this.enabled) this.refresh();
    };
    this.rail.onclick = (event) => {
      if (!(event.target instanceof HTMLButtonElement)) return;
      this.go(Number(event.target.dataset.index));
    };
    byId("review-prev").onclick = () => this.go(this.active < 0 ? this.marks.length - 1 : this.active - 1);
    byId("review-next").onclick = () => this.go(this.active + 1);
    const resize = new ResizeObserver(() => this.refresh());
    for (const el of [this.scroll, this.mirror, view.dom, this.scroll.firstElementChild!]) resize.observe(el);
    new MutationObserver(() => this.refresh()).observe(view.dom, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    document.fonts.addEventListener("loadingdone", () => this.refresh());
    this.scroll.addEventListener("load", () => this.refresh(), true);
  }

  private clear() {
    this.overlay.replaceChildren();
    this.rail.replaceChildren();
    this.rail.hidden = true;
    if (this.native) for (const k of ["saved", "pending"]) CSS.highlights.delete("qm-" + k);
  }
  private stop() {
    this.worker?.terminate();
    this.worker = undefined;
    this.marks = [];
    this.active = -1;
    this.clear();
    for (const id of ["review-prev", "review-next"]) byId<HTMLButtonElement>(id).disabled = true;
  }
  private flat(html: string, raw: boolean) {
    const key = (raw ? "H" : "T") + html;
    if (!this.cache.has(key)) {
      if (this.cache.size >= 8) this.cache.clear();
      this.cache.set(key, raw ? sourceForAuthor(html) : chapterText(parseChapter(html)).text);
    }
    return this.cache.get(key)!;
  }
  refresh() {
    if (!this.enabled || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.enabled) this.update();
    });
  }
  private update() {
    const ch = this.chapter(),
      raw = !this.source.hidden;
    const job = {
      baseline: this.flat(ch.baselineHtml, raw),
      saved: this.flat(ch.savedHtml, raw),
      current: raw ? this.source.value : chapterText(this.view.state.doc).text,
    };
    const scope = ch.id + (raw ? "/html" : "/text");
    if (
      scope === this.scope &&
      this.input?.baseline === job.baseline &&
      this.input.saved === job.saved &&
      this.input.current === job.current
    ) {
      this.paint();
      return;
    }
    this.stop();
    this.scope = scope;
    this.input = job;
    if (job.baseline === job.current && job.saved === job.current) {
      this.status.textContent = "Правок нет";
      return;
    }
    this.status.textContent = "Сравнение…";
    const worker = new Worker(new URL("./review.worker.ts", import.meta.url), { type: "module" });
    this.worker = worker;
    worker.onmessage = ({ data }: MessageEvent<ReviewResult>) => {
      if (!this.enabled || this.worker !== worker) return;
      worker.terminate();
      this.worker = undefined;
      this.marks = data.marks;
      const saved = this.marks.filter((m) => m.kind === "saved").length;
      this.status.replaceChildren();
      for (const [kind, label, count] of [
        ["saved", "Сохранённые", saved],
        ["pending", "Несохранённые", this.marks.length - saved],
      ] as const) {
        const key = document.createElement("span");
        key.className = "review-key";
        key.dataset.kind = kind;
        key.textContent = label + " · " + count;
        this.status.append(key, " ");
      }
      if (data.approximate) this.status.append("(укрупнённо)");
      for (const id of ["review-prev", "review-next"])
        byId<HTMLButtonElement>(id).disabled = !this.marks.length;
      this.paint();
    };
    worker.onerror = () => {
      if (this.worker === worker) {
        this.stop();
        this.status.textContent = "Не удалось сравнить версии";
      }
    };
    worker.postMessage(job);
  }
  private snapshot() {
    const snapshot = this.source.hidden ? SearchText.prose(this.view.dom) : SearchText.source(this.mirror);
    return snapshot.text === this.input?.current &&
      this.scope === this.chapter().id + (this.source.hidden ? "/text" : "/html")
      ? snapshot
      : null;
  }
  private go(index: number) {
    const n = this.marks.length,
      snapshot = this.snapshot();
    if (!n || !snapshot) return;
    this.active = (index + n) % n;
    const m = this.marks[this.active],
      range = snapshot.range(m.from, m.to);
    if (this.source.hidden) {
      selectRange(this.view, range);
      this.view.focus();
    } else {
      this.source.setSelectionRange(m.from, m.to);
      this.source.focus({ preventScroll: true });
    }
    revealRange(this.scroll, range);
    this.paint();
  }
  private paint() {
    if (!this.marks.length) return;
    const snapshot = this.snapshot();
    if (!snapshot) {
      this.clear();
      return;
    }
    this.rail.hidden = false;
    const highlights = this.native ? { saved: new Highlight(), pending: new Highlight() } : null;
    const base = this.overlay.getBoundingClientRect();
    const fragment = document.createDocumentFragment();
    const rangeAt = (i: number) => snapshot.range(this.marks[i].from, this.marks[i].to);
    for (const [i, m] of this.marks.entries()) {
      const range = rangeAt(i);
      if (highlights && m.to !== m.from) {
        highlights[m.kind].add(range);
        continue;
      }
      for (const r of m.from === m.to ? [rangeRect(range)] : range.getClientRects()) {
        const el = document.createElement("i");
        el.className = m.from === m.to ? "deletion" : "replacement";
        el.dataset.kind = m.kind;
        Object.assign(el.style, {
          left: r.left - base.left + "px",
          top: r.top - base.top + "px",
          width: (m.to === m.from ? 2 : r.width) + "px",
          height: (r.height || 16) + "px",
        });
        fragment.append(el);
      }
    }
    if (highlights)
      for (const k of ["saved", "pending"] as const) {
        highlights[k].priority = -1;
        CSS.highlights.set("qm-" + k, highlights[k]);
      }
    this.overlay.replaceChildren(fragment);
    drawRail(
      this.rail,
      this.scroll,
      this.marks.length,
      this.active,
      rangeAt,
      (i) => (this.marks[i].kind === "saved" ? "Сохранённая" : "Несохранённая") + " правка " + (i + 1),
      { kind: (i) => this.marks[i].kind },
    );
  }
}
