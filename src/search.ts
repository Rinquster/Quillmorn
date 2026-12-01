import { drawRail, revealRange, selectRange } from "./rail";
import type { EditorView } from "prosemirror-view";
import { SearchText, offsetAfterEdit } from "./search-text";
import type { SearchJob, SearchResult } from "./search.worker";
import { byId } from "./ui";

export class ChapterSearch {
  private bar = byId<HTMLFormElement>("find-bar");
  private query = byId<HTMLInputElement>("find-query");
  private regex = byId<HTMLButtonElement>("find-regex");
  private caseButton = byId<HTMLButtonElement>("find-case");
  private toggle = byId<HTMLButtonElement>("find-toggle");
  private rail = byId("find-rail");
  private mirror = byId("source-mirror");
  private scroller = byId("document-scroll");
  private overlay = byId("find-overlay");
  private next = byId<HTMLButtonElement>("find-next");
  private prev = byId<HTMLButtonElement>("find-prev");
  private count = byId("find-count");
  private error = byId("find-error");
  private snapshot?: SearchText;
  private offsets: Uint32Array = new Uint32Array();
  private current = 0;
  private anchor = 0;
  private worker?: Worker;
  private delay = 0;
  private timeout = 0;
  private readFrame = 0;
  private layoutFrame = 0;
  private jumpOnResult = false;
  private nativeHighlights = typeof Highlight !== "undefined" && !!CSS.highlights;

  constructor(
    private view: EditorView,
    private source: HTMLTextAreaElement,
  ) {
    this.toggle.onclick = () => (this.bar.hidden ? this.open() : this.close());
    byId("find-close").onclick = () => this.close();
    this.query.oninput = () => this.restart(true);
    for (const button of [this.regex, this.caseButton]) {
      button.onclick = () => {
        button.setAttribute("aria-pressed", String(!this.pressed(button)));
        this.restart(true);
        this.query.focus();
      };
    }
    this.bar.onsubmit = (event) => {
      event.preventDefault();
      this.move(1);
    };
    this.query.onkeydown = (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        this.move(event.shiftKey ? -1 : 1);
      }
    };
    this.prev.onclick = () => this.move(-1);
    this.rail.onclick = (event) => {
      if (event.target instanceof HTMLButtonElement) this.go(Number(event.target.dataset.index));
    };
    document.addEventListener("keydown", (e) => {
      if (e.isComposing || byId<HTMLDialogElement>("dialog").open) return;
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (e.code === "KeyF" || e.key.toLowerCase() === "f")
      ) {
        e.preventDefault();
        this.open();
      } else if (e.key === "Escape" && !this.bar.hidden) {
        e.preventDefault();
        this.close();
      }
    });
    new MutationObserver(() => {
      if (this.source.hidden) this.refresh();
    }).observe(view.dom, { subtree: true, childList: true, characterData: true });
    const resize = new ResizeObserver(() => this.layout());
    for (const el of [this.scroller, this.mirror, view.dom, this.scroller.firstElementChild!])
      resize.observe(el);
    this.scroller.addEventListener("load", () => this.layout(), true);
    document.fonts.addEventListener("loadingdone", () => this.layout());
  }

  private pressed(button: HTMLButtonElement) {
    return button.getAttribute("aria-pressed") === "true";
  }

  open() {
    if (this.bar.hidden) {
      const { from, to } = this.view.state.selection;
      const selection = this.source.hidden
        ? this.view.state.doc.textBetween(from, to, "\n")
        : this.source.value.slice(this.source.selectionStart, this.source.selectionEnd);
      if (selection && selection.length <= 256 && !selection.includes("\n") && !this.pressed(this.regex))
        this.query.value = selection;
      this.bar.hidden = false;
      this.toggle.setAttribute("aria-expanded", "true");
      this.restart(true);
    }
    this.query.focus();
    this.query.select();
  }

  private close() {
    const writing = this.view.dom.contains(document.activeElement) || document.activeElement === this.source;
    if (!writing && this.offsets.length && this.bindCurrentText()) this.selectCurrent();
    this.bar.hidden = true;
    this.toggle.setAttribute("aria-expanded", "false");
    this.restart(false);
    if (this.source.hidden) this.view.focus();
    else this.source.focus({ preventScroll: true });
  }

  sourceChanged() {
    this.refresh();
  }

  scopeChanged() {
    this.query.placeholder = this.source.hidden ? "Найти в главе" : "Найти в HTML";
    this.restart(false);
  }

  private restart(jump: boolean) {
    this.cancel();
    this.jumpOnResult = jump;
    this.snapshot = undefined;
    this.anchor = 0;
    this.resetResults();
    this.refresh();
  }

  private cancel() {
    window.clearTimeout(this.delay);
    window.clearTimeout(this.timeout);
    this.worker?.terminate();
    this.worker = undefined;
  }

  private resetResults() {
    this.current = 0;
    this.offsets = new Uint32Array();
    this.error.hidden = true;
    this.error.textContent = "";
    this.query.removeAttribute("aria-invalid");
    this.rail.replaceChildren();
    this.rail.hidden = true;
    this.count.textContent = "";
    this.prev.disabled = this.next.disabled = true;
    if (this.nativeHighlights) {
      CSS.highlights.delete("qm-find");
      CSS.highlights.delete("qm-find-current");
    }
    this.overlay.replaceChildren();
  }

  private read() {
    return this.source.hidden ? SearchText.prose(this.view.dom) : SearchText.source(this.mirror);
  }

  private bindCurrentText() {
    const snapshot = this.read();
    if (snapshot.text !== this.snapshot?.text) {
      this.refresh();
      return false;
    }
    this.snapshot = snapshot;
    return true;
  }
  private refresh() {
    if (this.readFrame || this.bar.hidden || !this.query.value) return;
    this.readFrame = requestAnimationFrame(() => {
      this.readFrame = 0;
      if (this.bar.hidden || !this.query.value) return;
      const previousText = this.snapshot?.text;
      this.snapshot = this.read();
      if (previousText === this.snapshot.text) {
        if (this.offsets.length) this.paint();
        return;
      }
      if (previousText !== undefined)
        this.anchor = offsetAfterEdit(previousText, this.snapshot.text, this.anchor);
      this.cancel();
      this.resetResults();
      this.count.textContent = "Поиск…";
      this.delay = window.setTimeout(() => this.run(), 90);
    });
  }

  private run() {
    if (!this.snapshot) return;
    const job: SearchJob = {
      text: this.snapshot.text,
      query: this.query.value,
      regex: this.pressed(this.regex),
      caseSensitive: this.pressed(this.caseButton),
    };
    const fail = (message: string) => {
      this.cancel();
      this.count.textContent = "";
      this.error.textContent = message;
      this.error.hidden = false;
    };
    try {
      const worker = new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" });
      this.worker = worker;
      this.timeout = window.setTimeout(
        () => fail("Поиск занял слишком много времени. Уточните выражение."),
        2500,
      );
      worker.onerror = () => {
        if (this.worker === worker) fail("Не удалось выполнить поиск.");
      };
      worker.onmessage = ({ data }: MessageEvent<SearchResult>) => {
        if (this.worker !== worker) return;
        this.cancel();
        if (data.error) {
          this.query.setAttribute("aria-invalid", "true");
          fail("Ошибка в выражении. " + data.error);
          return;
        }
        // Spellcheck may have split text nodes since the worker received its snapshot.
        const currentText = this.read();
        if (currentText.text !== job.text) {
          this.refresh();
          return;
        }
        this.snapshot = currentText;
        this.offsets = data.matches;
        if (data.emptyMatches) {
          this.error.textContent = "Совпадения нулевой длины пропущены.";
          this.error.hidden = false;
        }
        const total = this.offsets.length / 2;
        while (this.current + 1 < total && this.offsets[this.current * 2 + 1] <= this.anchor) this.current++;
        if (total) this.anchor = this.offsets[this.current * 2];
        this.prev.disabled = this.next.disabled = total === 0;
        this.rail.hidden = total === 0;
        this.paint();
        if (this.jumpOnResult && total) this.reveal();
        this.jumpOnResult = false;
      };
      worker.postMessage(job);
    } catch {
      fail("Не удалось запустить поиск.");
    }
  }

  private range(index: number) {
    return this.snapshot!.range(this.offsets[index * 2], this.offsets[index * 2 + 1]);
  }

  private paint() {
    if (this.nativeHighlights && this.snapshot) {
      const all = new Highlight();
      for (let i = 0; i < this.offsets.length; i += 2) {
        const from = this.offsets[i];
        // Adjacent matches share one painted span. Navigation keeps their individual offsets.
        while (i + 2 < this.offsets.length && this.offsets[i + 1] === this.offsets[i + 2]) i += 2;
        all.add(this.snapshot.range(from, this.offsets[i + 1]));
      }
      CSS.highlights.set("qm-find", all);
    }
    this.paintCurrent();
  }

  private paintCurrent() {
    const total = this.offsets.length / 2;
    this.count.textContent = total ? `${this.current + 1} / ${total}` : "Не найдено";
    if (this.nativeHighlights && total) {
      const current = new Highlight(this.range(this.current));
      current.priority = 1;
      CSS.highlights.set("qm-find-current", current);
    }
    this.layout();
  }

  private move(delta: number) {
    const total = this.offsets.length / 2;
    if (total) this.go((this.current + delta + total) % total);
  }

  private go(index: number) {
    if (!this.bindCurrentText()) return;
    this.current = index;
    this.anchor = this.offsets[index * 2];
    this.paintCurrent();
    this.selectCurrent();
    this.reveal();
    this.query.focus({ preventScroll: true });
  }

  private selectCurrent() {
    if (!this.source.hidden) {
      this.source.setSelectionRange(this.offsets[this.current * 2], this.offsets[this.current * 2 + 1]);
      return;
    }
    selectRange(this.view, this.range(this.current));
  }

  private reveal() {
    revealRange(this.scroller, this.range(this.current));
  }

  layout() {
    if (this.layoutFrame || !this.offsets.length) return;
    this.layoutFrame = requestAnimationFrame(() => {
      this.layoutFrame = 0;
      if (!this.offsets.length || this.readFrame) return;
      this.drawRail();
      if (!this.nativeHighlights) this.drawOverlay();
    });
  }

  private drawRail() {
    drawRail(
      this.rail,
      this.scroller,
      this.offsets.length / 2,
      this.current,
      (i) => this.range(i),
      (i) => "К совпадению " + (i + 1),
    );
  }

  private drawOverlay() {
    const base = this.overlay.getBoundingClientRect();
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < this.offsets.length / 2; i++) {
      for (const rect of this.range(i).getClientRects()) {
        const mark = document.createElement("i");
        if (i === this.current) mark.className = "current";
        mark.style.left = rect.left - base.left + "px";
        mark.style.top = rect.top - base.top + "px";
        mark.style.width = rect.width + "px";
        mark.style.height = rect.height + "px";
        fragment.append(mark);
      }
    }
    this.overlay.replaceChildren(fragment);
  }
}
