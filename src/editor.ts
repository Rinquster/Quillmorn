import { chainCommands, baseKeymap, setBlockType, toggleMark, wrapIn, lift } from "prosemirror-commands";
import { history, undo, redo, closeHistory } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { type Node as DocNode, type ResolvedPos } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { EditorState, NodeSelection, Selection, TextSelection, type Command } from "prosemirror-state";
import { EditorView, type NodeView } from "prosemirror-view";
import { Spelling, spellingPlugin } from "./spelling";
import {
  authorNotes,
  cloneForClipboard,
  fragmentForSerialization,
  parseChapter,
  safeLink,
  schema,
  serializeChapter,
  type AuthorNote,
} from "./content";
import {
  describeError,
  readImage,
  supportedImages,
  type Book,
  type Chapter,
  type Preferences,
} from "./model";

interface EditorEvents {
  change(html: string): void;
  persistImages(): Promise<void>;
  selection(): void;
  openNote(id: string): void;
  openFigure(pos: number): void;
  problem(message: string): void;
}
type Bookmark = { pos: number };
const proseMark = "[data-qm-gap],[data-qm-draft]";
const noteId = (el: HTMLElement) => (el.dataset.qmGap ?? el.dataset.qmDraft)!;
function quoteAt(cursor: ResolvedPos) {
  const previous = cursor.nodeBefore;
  if (!previous || previous.type === schema.nodes.hard_break) return "«";
  const last = previous.text?.slice(-1) ?? "";
  if (/[\s([{—–]/u.test(last)) return "«";
  if (/[:;]/u.test(last)) {
    const before = cursor.parent.textBetween(0, cursor.parentOffset, "", (n) =>
      n.type === schema.nodes.hard_break ? "\n" : "\ufffc",
    );
    const line = before.slice(before.lastIndexOf("\n") + 1);
    if (line.lastIndexOf("«") <= line.lastIndexOf("»")) return "«";
  }
  return "»";
}
const hardBreak: Command = (state, send) => {
  if (!state.selection.$from.parent.isTextblock) return false;
  if (send) send(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());
  return true;
};
function chapterEdge(selection: (doc: DocNode) => Selection): Command {
  return (state, send) => {
    send?.(state.tr.setSelection(selection(state.doc)).scrollIntoView());
    return true;
  };
}

export class ManuscriptEditor {
  view: EditorView;
  private urls = new Map<string, string>();
  private states = new Map<string, EditorState>();
  private pending = new Set<Bookmark>();
  private chapterId: string;
  private tooltip: HTMLDivElement;
  private dropLine = document.createElement("div");
  private cleanCopy = false;
  private spelling: Spelling;

  constructor(
    host: HTMLElement,
    private book: Book,
    chapter: Chapter,
    private prefs: Preferences,
    private events: EditorEvents,
  ) {
    this.chapterId = chapter.id;
    this.tooltip = document.createElement("div");
    this.tooltip.className = "note-tooltip";
    this.tooltip.setAttribute("role", "tooltip");
    this.tooltip.hidden = true;
    document.body.append(this.tooltip);
    this.dropLine.className = "drop-line";
    this.dropLine.hidden = true;
    document.body.append(this.dropLine);
    this.view = new EditorView(host, {
      state: this.stateFrom(chapter),
      attributes: {
        "aria-label": "Текст главы",
        role: "textbox",
        "aria-multiline": "true",
        lang: "ru",
        spellcheck: String(prefs.spellcheck === "browser"),
      },
      dispatchTransaction: (tr) => {
        for (const bookmark of this.pending) bookmark.pos = tr.mapping.map(bookmark.pos);
        const next = this.view.state.apply(tr);
        this.view.updateState(next);
        if (tr.docChanged) {
          this.events.change(serializeChapter(next.doc));
          this.spelling.refresh();
        }
        this.events.selection();
        this.presentation();
      },
      nodeViews: { figure: (node) => this.figureView(node) },
      handleTextInput: (view, from, to, text) =>
        !view.composing &&
        (this.recognizeNote(view, from, to, text) || this.replaceTyping(view, from, to, text)),
      handleDOMEvents: {
        copy: (_view, event) => this.copyEvent(event, false),
        cut: (_view, event) => this.copyEvent(event, true),
        paste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []).filter((f) =>
            f.type.startsWith("image/"),
          );
          if (!files.length) return false;
          event.preventDefault();
          void this.insertImages(files).catch((e) => this.events.problem(describeError(e)));
          return true;
        },
        drop: (view, event) => {
          this.dropLine.hidden = true;
          const files = Array.from(event.dataTransfer?.files ?? []).filter((f) =>
            f.type.startsWith("image/"),
          );
          if (!files.length) return false;
          event.preventDefault();
          const target = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void this.insertImages(files, target?.pos).catch((e) => this.events.problem(describeError(e)));
          return true;
        },
        dragover: (view, event) => {
          if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return false;
          event.preventDefault();
          const target = view.posAtCoords({ left: event.clientX, top: event.clientY });
          if (target) {
            const rect = view.dom.getBoundingClientRect();
            this.dropLine.style.left = rect.left + "px";
            this.dropLine.style.width = rect.width + "px";
            this.dropLine.style.top = view.coordsAtPos(target.pos).bottom + "px";
            this.dropLine.hidden = false;
          }
          return true;
        },
        dragleave: (_view, event) => {
          if (!(event.relatedTarget instanceof Node) || !this.view.dom.contains(event.relatedTarget))
            this.dropLine.hidden = true;
          return false;
        },
        mouseover: (_view, event) => {
          this.hover(event.target);
          return false;
        },
        mouseout: () => {
          this.tooltip.hidden = true;
          return false;
        },
        focusin: (_view, event) => {
          this.hover(event.target);
          return false;
        },
        focusout: () => {
          this.tooltip.hidden = true;
          return false;
        },
        keydown: (_view, event) => {
          const target =
            event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(proseMark) : null;
          if (!target || event.key !== "Enter") return false;
          event.preventDefault();
          this.tooltip.hidden = true;
          this.events.openNote(noteId(target));
          return true;
        },
      },
      handleClickOn: (_view, _pos, node, nodePos, event, direct) => {
        const tag = event.target instanceof Element ? event.target.closest<HTMLElement>(proseMark) : null;
        if (tag) {
          this.tooltip.hidden = true;
          this.events.openNote(noteId(tag));
          return true;
        }
        if (direct && node.type === schema.nodes.figure) {
          this.view.dispatch(
            this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, nodePos)),
          );
          this.events.openFigure(nodePos);
          return true;
        }
        return false;
      },
      transformPastedHTML: (html) => this.preparePastedHTML(html),
    });
    this.spelling = new Spelling(this.view, events.problem);
    this.spelling.setDictionary(book.dictionary);
    this.spelling.configure(prefs.spellcheck);
    this.presentation();
  }

  private stateFrom(chapter: Chapter): EditorState {
    const keys: Record<string, Command> = {
      // Record an intentional jump even immediately after the HTML editor hands back focus.
      "Ctrl-Home": chapterEdge(Selection.atStart),
      "Ctrl-End": chapterEdge(Selection.atEnd),
      "Mod-z": undo,
      "Mod-y": redo,
      "Shift-Mod-z": redo,
      "Mod-b": toggleMark(schema.marks.strong),
      "Mod-i": toggleMark(schema.marks.em),
      "Mod-u": toggleMark(schema.marks.underline),
      Enter: (state, send, view) => {
        if (state.selection.$from.parent.type.spec.code) return false;
        if (this.prefs.enter === "break") return hardBreak(state, send, view);
        return splitListItem(schema.nodes.list_item)(state, send, view);
      },
      "Shift-Enter": (state, send, view) =>
        this.prefs.enter === "break" ? baseKeymap.Enter(state, send, view) : hardBreak(state, send, view),
      Tab: sinkListItem(schema.nodes.list_item),
      "Shift-Tab": liftListItem(schema.nodes.list_item),
    };
    return EditorState.create({
      doc: parseChapter(chapter.html),
      plugins: [history(), keymap(keys), keymap(baseKeymap), spellingPlugin],
    });
  }

  switchChapter(book: Book, chapter: Chapter) {
    this.states.set(this.chapterId, this.view.state);
    this.pending.clear();
    if (this.book.id !== book.id) {
      this.states.clear();
      for (const url of this.urls.values()) URL.revokeObjectURL(url);
      this.urls.clear();
    }
    this.book = book;
    this.chapterId = chapter.id;
    this.tooltip.hidden = true;
    const cached = this.states.get(chapter.id);
    this.view.updateState(
      cached && serializeChapter(cached.doc) === chapter.html ? cached : this.stateFrom(chapter),
    );
    this.spelling.setDictionary(book.dictionary);
    this.presentation();
  }

  forgetChapter(id: string) {
    this.states.delete(id);
  }

  private presentation() {
    this.view.dom.classList.toggle(
      "empty",
      this.view.state.doc.childCount === 1 &&
        this.view.state.doc.firstChild?.type === schema.nodes.paragraph &&
        this.view.state.doc.firstChild.content.size === 0,
    );
    for (const el of this.view.dom.querySelectorAll<HTMLElement>(proseMark)) el.tabIndex = 0;
  }

  private hover(target: EventTarget | null) {
    const el = target instanceof Element ? target.closest<HTMLElement>(proseMark) : null;
    if (!el) {
      this.tooltip.hidden = true;
      return;
    }
    this.tooltip.textContent = el.dataset.qmNote || "Добавить пояснение";
    this.tooltip.hidden = false;
    const rect = el.getBoundingClientRect();
    const box = this.tooltip.getBoundingClientRect();
    this.tooltip.style.left = Math.max(8, Math.min(rect.left, innerWidth - box.width - 8)) + "px";
    this.tooltip.style.top =
      (rect.bottom + box.height + 8 < innerHeight
        ? rect.bottom + 5
        : Math.max(4, rect.top - box.height - 5)) + "px";
  }

  private figureView(node: DocNode): NodeView {
    const dom = document.createElement("figure");
    const { src, alt, width, align, naturalWidth, naturalHeight, caption } = node.attrs;
    dom.dataset.align = align;
    dom.style.width = Number(width) + "%";
    const img = document.createElement("img");
    const asset = this.book.images[src];
    if (asset) {
      if (!this.urls.has(src)) this.urls.set(src, URL.createObjectURL(asset.blob));
      img.src = this.urls.get(src)!;
    }
    img.alt = alt;
    if (naturalWidth && naturalHeight) {
      img.width = naturalWidth;
      img.height = naturalHeight;
    }
    dom.append(img);
    if (caption) {
      const label = document.createElement("figcaption");
      label.textContent = caption;
      dom.append(label);
    }
    return { dom };
  }

  private replaceTyping(view: EditorView, from: number, to: number, text: string) {
    const quote = this.prefs.smartQuotes && /^["“”„]$/u.test(text);
    if (!text || (!quote && !this.prefs.replacements.some((r) => r.enabled))) return false;
    const cursor = view.state.doc.resolve(from);
    if (
      !cursor.parent.isTextblock ||
      cursor.parent.type.spec.code ||
      (from !== to &&
        (!quote ||
          !cursor.sameParent(view.state.doc.resolve(to)) ||
          view.state.doc.rangeHasMark(from, to, schema.marks.code))) ||
      (view.state.storedMarks ?? cursor.marks()).some((mark) => mark.type.spec.code)
    )
      return false;
    let rule: { from: string; to: string } | undefined;
    if (quote) rule = { from: text, to: quoteAt(cursor) };
    for (const candidate of this.prefs.replacements) {
      if (
        !candidate.enabled ||
        candidate.from.length < (rule?.from.length ?? 0) ||
        !candidate.from.endsWith(text)
      )
        continue;
      const start = cursor.parentOffset + text.length - candidate.from.length;
      if (
        start < 0 ||
        cursor.parent.textBetween(start, cursor.parentOffset, "", "\ufffc") + text !== candidate.from
      )
        continue;
      if (view.state.doc.rangeHasMark(from - (cursor.parentOffset - start), from, schema.marks.code))
        continue;
      rule = candidate;
    }
    if (!rule) return false;
    view.dispatch(view.state.tr.insertText(text, from, to));
    const end = from + text.length;
    view.dispatch(
      closeHistory(view.state.tr)
        .insertText(rule.to, end - rule.from.length, end)
        .scrollIntoView(),
    );
    view.dispatch(closeHistory(view.state.tr));
    return true;
  }

  private recognizeNote(view: EditorView, from: number, to: number, text: string) {
    if (!this.prefs.recognizeNotes || from !== to || (text !== "]" && text !== "}")) return false;
    const start = view.state.doc.resolve(from);
    if (
      !start.parent.isTextblock ||
      start.parent.type.spec.code ||
      start.marks().some((m) => m.type.spec.code || m.type === schema.marks.draft)
    )
      return false;
    const before = start.parent.textBetween(0, start.parentOffset, "", "\ufffc");
    const match = (text === "]" ? /\[([^\[\]{}\ufffc]*)$/ : /\{([^{}\[\]\ufffc]*)$/).exec(before);
    if (!match || before[match.index - 1] === "\\") return false;
    const begin = from - match[0].length;
    const tr = view.state.tr;
    const id = crypto.randomUUID();
    if (text === "]") tr.replaceWith(begin, from, schema.nodes.gap.create({ id, label: match[1] }));
    else if (match[1].length === 0) tr.replaceWith(begin, from, schema.nodes.empty_draft.create({ id }));
    else {
      tr.delete(begin, begin + 1);
      tr.addMark(begin, from - 1, schema.marks.draft.create({ id, note: "" }));
      tr.removeStoredMark(schema.marks.draft);
    }
    view.dispatch(tr.scrollIntoView());
    return true;
  }

  private preparePastedHTML(html: string): string {
    const template = document.createElement("template");
    template.innerHTML = html;
    const ids = new Map<string, string>();
    for (const el of template.content.querySelectorAll<HTMLElement>("*")) {
      if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "BASE"].includes(el.tagName)) {
        el.remove();
        continue;
      }
      for (const attr of Array.from(el.attributes)) {
        if (/^on/i.test(attr.name) || ["style", "srcset", "background"].includes(attr.name))
          el.removeAttribute(attr.name);
      }
      if (el.hasAttribute("href") && !safeLink(el.getAttribute("href")!)) el.removeAttribute("href");
      if (el.tagName === "IMG" && !Object.hasOwn(this.book.images, el.getAttribute("src") || "")) {
        el.remove();
        continue;
      }
      if (el.matches(proseMark)) {
        const id = noteId(el);
        if (!ids.has(id)) ids.set(id, crypto.randomUUID());
        if (el.hasAttribute("data-qm-gap")) el.dataset.qmGap = ids.get(id);
        else el.dataset.qmDraft = ids.get(id);
      }
    }
    for (const fig of template.content.querySelectorAll("figure"))
      if (!fig.querySelector("img")) fig.remove();
    return template.innerHTML;
  }

  private copyEvent(event: ClipboardEvent, cut: boolean) {
    if (this.view.state.selection.empty || !event.clipboardData) return false;
    const slice = this.view.state.selection.content();
    const { plain, html } = cloneForClipboard(fragmentForSerialization(slice.content), this.cleanCopy);
    event.clipboardData.setData("text/plain", plain);
    event.clipboardData.setData("text/html", html);
    event.preventDefault();
    if (cut) this.view.dispatch(this.view.state.tr.deleteSelection().scrollIntoView());
    return true;
  }

  copyPlain() {
    this.view.focus();
    if (this.view.state.selection.empty) throw new Error("Сначала выделите текст главы.");
    this.cleanCopy = true;
    try {
      if (!document.execCommand("copy")) throw new Error("Браузер не разрешил запись в буфер обмена.");
    } finally {
      this.cleanCopy = false;
    }
  }

  applySource(doc: DocNode) {
    const state = this.view.state;
    if (doc.eq(state.doc)) return;
    const tr = closeHistory(state.tr).replaceWith(0, state.doc.content.size, doc.content);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(state.selection.head, tr.doc.content.size))));
    this.view.dispatch(tr);
  }

  command(name: string) {
    const blocks: Record<string, Command> = {
      undo,
      redo,
      bold: toggleMark(schema.marks.strong),
      italic: toggleMark(schema.marks.em),
      underline: toggleMark(schema.marks.underline),
      sup: toggleMark(schema.marks.sup),
      sub: toggleMark(schema.marks.sub),
      list: chainCommands(liftListItem(schema.nodes.list_item), wrapInList(schema.nodes.bullet_list)),
      quote:
        this.view.state.selection.$from.depth > 1 &&
        this.view.state.selection.$from.node(-1).type === schema.nodes.blockquote
          ? lift
          : wrapIn(schema.nodes.blockquote),
      p: setBlockType(schema.nodes.paragraph),
      pre: setBlockType(schema.nodes.code_block),
      h1: setBlockType(schema.nodes.heading, { level: 1 }),
      h2: setBlockType(schema.nodes.heading, { level: 2 }),
      h3: setBlockType(schema.nodes.heading, { level: 3 }),
    };
    blocks[name]?.(this.view.state, this.view.dispatch, this.view);
    this.view.focus();
  }

  selectedText() {
    const { from, to } = this.view.state.selection;
    return this.view.state.doc.textBetween(from, to, "\n");
  }

  insertText(text: string) {
    this.view.dispatch(this.view.state.tr.insertText(text).scrollIntoView());
    this.view.focus();
  }
  notes() {
    return authorNotes(this.view.state.doc);
  }

  revealNote(id: string) {
    const note = this.notes().find((item) => item.id === id);
    if (!note) return;
    const state = this.view.state;
    const selection =
      state.doc.nodeAt(note.from)?.isAtom && !state.doc.nodeAt(note.from)?.isText
        ? NodeSelection.create(state.doc, note.from)
        : TextSelection.create(state.doc, note.from, note.to);
    this.view.dispatch(state.tr.setSelection(selection).setMeta("addToHistory", false).scrollIntoView());
    this.view.focus();
    return note;
  }

  saveNote(kind: "gap" | "draft", label: string, note: string, existing?: AuthorNote) {
    const { state } = this.view;
    const tr = state.tr;
    if (existing?.kind === "gap")
      tr.setNodeMarkup(existing.from, undefined, { id: existing.id, note, label });
    else if (existing && state.doc.nodeAt(existing.from)?.type === schema.nodes.empty_draft) {
      if (label)
        tr.replaceWith(
          existing.from,
          existing.to,
          schema.text(label, [schema.marks.draft.create({ id: existing.id, note })]),
        );
      else tr.setNodeMarkup(existing.from, undefined, { id: existing.id, note });
    } else if (existing) {
      state.doc.nodesBetween(existing.from, existing.to, (node, pos) => {
        const mark = schema.marks.draft.isInSet(node.marks);
        if (mark?.attrs.id === existing.id)
          tr.addMark(pos, pos + node.nodeSize, schema.marks.draft.create({ id: existing.id, note }));
      });
    } else {
      const id = crypto.randomUUID();
      if (kind === "gap") tr.replaceSelectionWith(schema.nodes.gap.create({ id, label, note }));
      else {
        const { from, to, $from, $to } = state.selection;
        if (!$from.sameParent($to) || !$from.parent.inlineContent)
          throw new Error("Выберите фрагмент одного абзаца.");
        if (from === to && !label) tr.replaceSelectionWith(schema.nodes.empty_draft.create({ id, note }));
        else {
          if (from === to) tr.insertText(label, from);
          tr.addMark(from, from === to ? from + label.length : to, schema.marks.draft.create({ id, note }));
          tr.removeStoredMark(schema.marks.draft);
        }
      }
    }
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
  }

  removeNote(note: AuthorNote, keepBrackets = false) {
    const tr = this.view.state.tr;
    if (note.kind === "gap") tr.insertText(keepBrackets ? `[${note.label}]` : note.label, note.from, note.to);
    else if (tr.doc.nodeAt(note.from)?.type === schema.nodes.empty_draft)
      tr.insertText(keepBrackets ? "{}" : "", note.from, note.to);
    else {
      this.view.state.doc.nodesBetween(note.from, note.to, (node, pos) => {
        const mark = schema.marks.draft.isInSet(node.marks);
        if (mark?.attrs.id === note.id) tr.removeMark(pos, pos + node.nodeSize, mark);
      });
      if (keepBrackets) {
        tr.insertText("}", note.to);
        tr.insertText("{", note.from);
      }
    }
    this.view.dispatch(tr);
    this.view.focus();
  }

  async insertImages(files: File[], pos = this.view.state.selection.from) {
    if (!files.length) return;
    const bookmark = { pos };
    this.pending.add(bookmark);
    try {
      const loaded = await Promise.all(files.map(readImage));
      if (!this.pending.has(bookmark))
        throw new Error("Глава изменилась во время загрузки. Вставьте рисунок ещё раз.");
      const owner = this.book;
      const paths = loaded.map(
        (image) => `images/${crypto.randomUUID()}.${supportedImages[image.blob.type]}`,
      );
      loaded.forEach((image, index) => {
        owner.images[paths[index]] = image;
      });
      // The recovery copy can reference each asset as soon as the figure appears.
      try {
        await this.events.persistImages();
      } catch (error) {
        for (const path of paths) delete owner.images[path];
        throw error;
      }
      if (!this.pending.has(bookmark))
        throw new Error("Глава изменилась во время загрузки. Вставьте рисунок ещё раз.");
      const tr = this.view.state.tr;
      tr.setSelection(TextSelection.near(tr.doc.resolve(bookmark.pos)));
      for (const [index, image] of loaded.entries()) {
        const path = paths[index];
        tr.replaceSelectionWith(
          schema.nodes.figure.create({ src: path, naturalWidth: image.width, naturalHeight: image.height }),
        );
      }
      if (tr.doc.lastChild?.type === schema.nodes.figure)
        tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
      this.view.dispatch(tr.scrollIntoView());
      this.view.focus();
    } finally {
      this.pending.delete(bookmark);
    }
  }

  updateFigure(pos: number, attrs: Record<string, unknown>) {
    const node = this.view.state.doc.nodeAt(pos);
    if (node?.type !== schema.nodes.figure) throw new Error("Рисунок перемещён. Выберите его снова.");
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
    this.view.focus();
  }

  setSpellcheck(mode: Preferences["spellcheck"]) {
    this.view.setProps({
      attributes: { ...this.view.props.attributes, spellcheck: String(mode === "browser") },
    });
    this.spelling.configure(mode);
  }

  dictionaryChanged() {
    this.spelling.setDictionary(this.book.dictionary);
  }
}
