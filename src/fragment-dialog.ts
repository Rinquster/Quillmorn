import type { EditorView } from "prosemirror-view";
import { Selection } from "prosemirror-state";
import { drawRail } from "./rail";
import { FragmentScrollbar } from "./fragment-scrollbar";
import type { Book, Chapter } from "./model";
import { downloadFragments, planFragments, type FragmentOptions, type FragmentPlan } from "./fragments";
import { button, byId, closeDialog, field, input, openDialog, select, value } from "./ui";

export class ChapterFragments {
  private options: FragmentOptions = {
    limit: 5000,
    format: "txt",
    markup: false,
    inline: false,
    notes: false,
  };
  private plan?: FragmentPlan;
  private active = false;
  private frame = 0;
  private identity = "";
  private overlay = byId("chunk-overlay");
  private rail = byId("chunk-rail");
  private scroller = byId("document-scroll");
  private scrollbar = new FragmentScrollbar(this.scroller);
  private status = byId<HTMLButtonElement>("chunk-status");

  constructor(
    private view: EditorView,
    private book: () => Book,
    private chapter: () => Chapter,
  ) {
    const resize = new ResizeObserver(() => this.layout());
    resize.observe(this.view.dom.closest(".sheet")!);
    resize.observe(this.scroller);
    this.view.dom.addEventListener("load", () => this.layout(), true);
    document.fonts.addEventListener("loadingdone", () => this.layout());
    this.status.onclick = () => this.open();
    this.rail.onclick = (event) => {
      if (!(event.target instanceof HTMLButtonElement) || this.plan?.projection.doc !== this.view.state.doc)
        return;
      const index = Number(event.target.dataset.index);
      const part = this.plan.parts[index + 1];
      if (!part || !this.overlay.children[index]) return;
      const pos = this.plan.projection.lines[part.first].from;
      this.view.dispatch(
        this.view.state.tr
          .setSelection(Selection.near(this.view.state.doc.resolve(pos)))
          .setMeta("addToHistory", false),
      );
      this.view.focus();
      this.scrollbar.center(this.overlay.children[index]);
    };
  }
  private markRange(index: number) {
    const range = document.createRange();
    range.selectNode(this.overlay.children[index]);
    return range;
  }
  refresh() {
    if (!this.active || byId("prose").hidden) {
      cancelAnimationFrame(this.frame);
      this.overlay.replaceChildren();
      this.rail.replaceChildren();
      this.rail.hidden = true;
      this.scrollbar.show(false);
      this.status.hidden = true;
      return;
    }
    this.layout();
  }
  private current() {
    const ch = this.chapter(),
      css = this.book().css;
    const key = JSON.stringify([ch.id, ch.title, this.options]);
    if (this.identity !== key || this.plan?.projection.doc !== this.view.state.doc || this.plan.css !== css) {
      this.plan = planFragments(this.view.state.doc, ch.title, css, this.options);
      this.identity = key;
    }
    return this.plan;
  }
  private layout() {
    cancelAnimationFrame(this.frame);
    if (!this.active || byId("prose").hidden) return;
    this.frame = requestAnimationFrame(() => {
      if (!this.active || byId("prose").hidden) return;
      const plan = this.current();
      this.rail.hidden = !!plan.issues.length || plan.parts.length < 2;
      this.scrollbar.show(!this.rail.hidden);
      this.status.hidden = false;
      this.status.textContent = plan.issues.length
        ? "Есть строки сверх лимита"
        : `Фрагменты · ${plan.parts.length}`;
      const marks = document.createDocumentFragment(),
        top = this.overlay.getBoundingClientRect().top;
      if (!plan.issues.length)
        for (const [index, part] of plan.parts.entries()) {
          if (!index) continue;
          const mark = document.createElement("div"),
            pos = plan.projection.lines[part.first].from;
          mark.style.top = this.view.coordsAtPos(pos, 1).top - top - 2 + "px";
          mark.dataset.fragment = String(index + 1);
          marks.append(mark);
        }
      this.overlay.replaceChildren(marks);
      if (this.overlay.firstElementChild)
        this.scrollbar.measure(this.overlay.firstElementChild, this.overlay.lastElementChild!);
      drawRail(
        this.rail,
        this.scroller,
        this.overlay.childElementCount,
        -1,
        (i) => this.markRange(i),
        (i) => "К началу фрагмента " + (i + 2),
        { position: (y) => this.scrollbar.markAt(y) },
      );
    });
  }
  open() {
    const previous = { ...this.options };
    openDialog(
      "Нарезка главы",
      field("Лимит знаков", "chunk-limit", "number") +
        select("Файлы", "chunk-format", [
          ["txt", "Обычный текст (TXT)"],
          ["html", "Страницы HTML"],
        ]) +
        select("Считать", "chunk-count", [
          ["visible", "Знаки видимого текста"],
          ["markup", "Весь HTML вместе с разметкой"],
        ]) +
        select("Стиль произведения", "chunk-css", [
          ["file", "Общий файл CSS"],
          ["inline", "Встроить в каждый HTML"],
        ]) +
        '<label class="form-check"><input id="chunk-notes" type="checkbox"> Включить авторские пояснения</label><p id="chunk-summary" aria-live="polite"></p><ol id="chunk-lengths" class="import-order"></ol><div class="dialog-actions" id="chunk-actions"></div>',
      async () => {
        const plan = calculate();
        if (plan) {
          await downloadFragments(plan, this.book(), this.chapter().title);
          this.options = plan.options;
          this.refresh();
        }
      },
      "Скачать фрагменты",
      true,
    );
    input("chunk-limit").min = "1";
    input("chunk-limit").required = true;
    input("chunk-limit").value = String(previous.limit);
    input("chunk-format").value = previous.format;
    input("chunk-count").value = previous.markup ? "markup" : "visible";
    input("chunk-css").value = previous.inline ? "inline" : "file";
    input("chunk-notes").checked = previous.notes;
    let displayed: FragmentPlan | undefined;
    let lastKey = "";
    const show = button("Показать границы", () => {
      const plan = calculate();
      if (!plan || plan.issues.length) return;
      this.options = plan.options;
      this.plan = plan;
      this.identity = JSON.stringify([this.chapter().id, this.chapter().title, this.options]);
      this.active = true;
      closeDialog();
      this.refresh();
    });
    const hide = button("Скрыть границы", () => {
      this.active = false;
      this.refresh();
      closeDialog();
    });
    hide.hidden = !this.active;
    byId("chunk-actions").append(show, hide);
    const calculate = () => {
      const options: FragmentOptions = {
        limit: Number(value("chunk-limit")),
        format: value("chunk-format") === "html" ? "html" : "txt",
        markup: value("chunk-count") === "markup",
        inline: value("chunk-css") === "inline",
        notes: input("chunk-notes").checked,
      };
      const isHtml = options.format === "html";
      for (const id of ["chunk-css", "chunk-count"]) input(id).closest("label")!.hidden = !isHtml;
      const summary = byId("chunk-summary"),
        list = byId("chunk-lengths");
      const key = JSON.stringify(options);
      if (lastKey === key && displayed) return displayed;
      list.replaceChildren();
      lastKey = key;
      displayed = undefined;
      try {
        displayed = planFragments(this.view.state.doc, this.chapter().title, this.book().css, options);
        const plan = displayed;
        summary.textContent = plan.issues.length
          ? `Глава «${this.chapter().title}». Превышен лимит ${options.limit} знаков.`
          : `Фрагментов — ${plan.parts.length}.`;
        const details = plan.issues.length
          ? plan.issues.map((p) => `Строка ${p.line} — ${p.length} знаков`)
          : plan.parts.map((p) => `Строки ${p.first + 1}–${p.last + 1} · ${p.length} зн.`);
        for (const text of details) {
          const li = document.createElement("li");
          li.textContent = text;
          list.append(li);
        }
      } catch (e) {
        summary.textContent = e instanceof Error ? e.message : String(e);
      }
      show.disabled = byId<HTMLButtonElement>("dialog-submit").disabled =
        !displayed || !!displayed.issues.length;
      return displayed;
    };
    for (const id of ["chunk-limit", "chunk-format", "chunk-count", "chunk-css", "chunk-notes"])
      input(id).oninput = calculate;
    calculate();
  }
}
