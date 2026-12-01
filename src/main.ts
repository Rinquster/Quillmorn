import "./interface.css";
import "prosemirror-view/style/prosemirror.css";
import { redoDepth, undoDepth } from "prosemirror-history";
import type { Selection } from "prosemirror-state";
import { bookStyle } from "./book-style";
import { authorNotes, parseChapter, schema, serializeChapter, sourceForAuthor } from "./content";
import { ManuscriptEditor } from "./editor";
import { ChapterSearch } from "./search";
import {
  describeError,
  hasUnsavedText,
  initializeBook,
  newBook,
  newChapter,
  type Book,
  type Chapter,
} from "./model";
import { ChapterReview } from "./review";
import type { ChapterFragments } from "./fragment-dialog";
import { replacementSettings } from "./replacement-settings";
import { chapterOrdering } from "./chapter-order";
import { HtmlSourceMirror } from "./html-source";
import { selectionInHtml, selectionInProse, type CaretRange } from "./mode-selection";
import { revealRange } from "./rail";
import { SearchText } from "./search-text";
import { applyAppearance, appearanceFields, appearanceSettings } from "./appearance";
import { chapterText } from "./chapter-text";
import { Library, loadPreferences, savePreferences } from "./storage";
import {
  area,
  button,
  byId,
  closeDialog,
  dialogError,
  field,
  flash,
  icon,
  iconsIn,
  input,
  openDialog,
  select,
  value,
  wordForm,
} from "./ui";

const prefs = loadPreferences();
let library: Library | undefined;
let book: Book;
let editor: ManuscriptEditor;
let search: ChapterSearch | undefined;
let review: ChapterReview | undefined;
let fragments: ChapterFragments | undefined;
let version = 0,
  changes = 0,
  written = 0,
  saveTimer = 0;
let saving = Promise.resolve();
let mode: "text" | "html" = "text";
let modeBookmark: { html: string; prose: Selection; source: CaretRange } | undefined;
const source = byId<HTMLTextAreaElement>("source");
const sourceMirror = new HtmlSourceMirror(byId("source-mirror"), byId("source-bracket-status"));
const customStyle = document.createElement("style");
document.head.append(customStyle);
const chapter = (): Chapter => book.chapters.find((ch) => ch.id === book.current)!;
const tabKey = "quillmorn.tab.v1",
  rescueKey = "quillmorn.recovery.v1";
const tabGet = (key: string) => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const tabSet = (key: string, value: string | null) => {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* Optional tab recovery. */
  }
};
function status(text: string, error = false) {
  const node = byId("save-status");
  node.textContent = text;
  node.dataset.error = String(error);
}
function changed() {
  changes++;
  status("Есть изменения");
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    void flush().catch((e) => flash(describeError(e)));
  }, 200);
}
type Checkpoint = { field: "savedHtml" | "baselineHtml"; values: Map<string, string> };

function chapterStatus() {
  status(hasUnsavedText(chapter()) ? "Есть несохранённые правки" : "Сохранено в браузере");
}

function updateCheckpoint(target: Book, point?: Checkpoint) {
  if (!point) return;
  for (const ch of target.chapters) {
    const value = point.values.get(ch.id);
    if (value !== undefined) ch[point.field] = value;
  }
}

function flush(point?: Checkpoint): Promise<void> {
  clearTimeout(saveTimer);
  const owner = book;
  const write = async () => {
    if (owner !== book) return;
    while (written !== changes || point) {
      if (!library) throw new Error("Локальная запись недоступна. Скачайте рабочий ZIP.");
      const at = changes;
      const snapshot = structuredClone(owner);
      updateCheckpoint(snapshot, point);
      status("Запись…");
      const result = await library.write(snapshot, version);
      updateCheckpoint(owner, point);
      point = undefined;
      if (result.id !== owner.id) {
        owner.id = result.id;
        owner.title = result.title;
        flash("В другой вкладке есть правки. Ваша версия сохранена отдельной рукописью.");
        renderNavigation();
      }
      version = result.version;
      written = at;
      tabSet(tabKey, owner.id);
    }
    tabSet(rescueKey, null);
    chapterStatus();
    review?.refresh();
  };
  const pending = saving.then(write);
  saving = pending.catch(() => {
    /* The next write may retry. */
  });
  return pending.catch((error) => {
    status("Есть несохранённые правки · ошибка записи", true);
    throw error;
  });
}

function rescue() {
  if (!book || written === changes) return;
  const { images: _images, ...content } = book;
  tabSet(rescueKey, JSON.stringify({ version, content }));
}
window.addEventListener("pagehide", rescue);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && book) {
    rescue();
    void flush().catch((e) => flash(describeError(e)));
  }
});

function applyPreferences() {
  applyAppearance(prefs);
  editor?.setSpellcheck(prefs.spellcheck);
  search?.layout();
  review?.refresh();
  fragments?.refresh();
}
function applyStyle() {
  customStyle.textContent = bookStyle(book.css, "#prose .ProseMirror");
  search?.layout();
  fragments?.refresh();
}

function renderNavigation() {
  fragments?.refresh();
  byId("book-header").textContent = book.title;
  byId("chapter-heading").textContent = chapter().title;
  byId("filename").textContent = chapter().file;
  document.title = `${chapter().title} · ${book.title} — Quillmorn`;
  const nav = byId("chapters");
  nav.replaceChildren();
  for (const ch of book.chapters) {
    const row = document.createElement("div");
    row.className = "chapter-row" + (ch.id === book.current ? " active" : "");
    row.dataset.chapterId = ch.id;
    row.draggable = book.chapters.length > 1;
    const link = button("", () => switchChapter(ch.id), "chapter-link");
    const span = document.createElement("span");
    span.textContent = ch.title;
    const grip = document.createElement("span");
    grip.className = "chapter-grip";
    grip.append(icon(row.draggable ? "reorder" : "chapter"));
    if (row.draggable) {
      grip.title = "Перетащить главу";
      link.title = "Перетащить главу или переместить с помощью Alt+↑ / Alt+↓";
      link.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    }
    link.append(grip, span);
    if (ch.id === book.current) link.setAttribute("aria-current", "page");
    const edit = button("", () => chapterDialog(ch), "icon row-more");
    edit.title = "Действия с главой";
    edit.setAttribute("aria-label", `Действия с главой «${ch.title}»`);
    edit.append(icon("more"));
    row.append(link, edit);
    nav.append(row);
  }
}
chapterOrdering(byId("chapters"), (id, beforeId) => {
  const chapters = book.chapters;
  const from = chapters.findIndex((ch) => ch.id === id);
  const before = beforeId === null ? chapters.length : chapters.findIndex((ch) => ch.id === beforeId);
  if (from < 0 || before < 0 || before === from || before === from + 1) return;
  const [ch] = chapters.splice(from, 1);
  chapters.splice(before > from ? before - 1 : before, 0, ch);
  changed();
  renderNavigation();
});
function toolbar() {
  if (!editor) return;
  const state = editor.view.state;
  const { $from, from, to } = state.selection;
  const marks: Record<string, string> = {
    bold: "strong",
    italic: "em",
    underline: "underline",
    sub: "sub",
    sup: "sup",
  };
  for (const el of document.querySelectorAll<HTMLButtonElement>("[data-cmd]")) {
    const cmd = el.dataset.cmd!;
    if (marks[cmd]) {
      const type = schema.marks[marks[cmd]];
      el.setAttribute(
        "aria-pressed",
        String(
          from === to
            ? Boolean(type.isInSet(state.storedMarks || $from.marks()))
            : state.doc.rangeHasMark(from, to, type),
        ),
      );
    }
    if (cmd === "undo" || cmd === "redo")
      el.disabled = !(cmd === "undo" ? undoDepth(state) : redoDepth(state));
  }
  byId<HTMLSelectElement>("block-type").value =
    $from.parent.type === schema.nodes.heading
      ? "h" + $from.parent.attrs.level
      : $from.parent.type === schema.nodes.code_block
        ? "pre"
        : "p";
}
function renderTextInfo() {
  if (!editor) return;
  fragments?.refresh();
  const doc = editor.view.state.doc;
  const text = chapterText(doc).text;
  const words = text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length || 0;
  const count = Array.from(text).length;
  byId("stats").textContent =
    `${words} ${wordForm(words, ["слово", "слова", "слов"])} · ${count} ${wordForm(count, ["знак", "знака", "знаков"])}`;
  const notes = authorNotes(doc);
  byId("note-count").textContent = String(notes.length);
  const list = byId("note-list");
  list.replaceChildren();
  if (!notes.length) {
    const hint = document.createElement("p");
    hint.className = "muted";
    hint.textContent = "Выделите фразу, чтобы оставить к ней пояснение.";
    list.append(hint);
  }
  for (const n of notes) {
    const item = button("", () => noteDialog(n.kind, n.id), "note-card");
    const title = document.createElement("strong"),
      kind = document.createElement("span");
    title.textContent = n.label || (n.kind === "gap" ? "Пропуск" : "Черновик");
    kind.className = n.kind === "gap" ? "kind gap-kind" : "kind draft-kind";
    kind.textContent = n.kind === "gap" ? "[]" : "{}";
    item.title = n.note || "Добавить пояснение";
    item.append(kind, title);
    list.append(item);
  }
  toolbar();
}
function renderSymbols() {
  const grid = byId("symbol-grid");
  grid.replaceChildren();
  for (const symbol of prefs.symbols) {
    const name = symbol === " " ? "Неразрывный пробел" : symbol;
    const el = button(
      symbol === " " ? "␣" : symbol,
      () => {
        if (value("symbol-action") === "insert") {
          if (mode === "html") {
            source.setRangeText(symbol, source.selectionStart, source.selectionEnd, "end");
            source.dispatchEvent(new Event("input"));
            source.focus();
          } else editor.insertText(symbol);
        } else
          void navigator.clipboard
            .writeText(symbol)
            .then(() => flash("Скопировано · " + name))
            .catch(() => flash("Браузер не разрешил запись в буфер."));
      },
      "",
    );
    el.title = name;
    el.setAttribute("aria-label", name);
    grid.append(el);
  }
}
function renderMode() {
  const html = mode === "html";
  byId("prose").hidden = html;
  byId("source-editor").hidden = !html;
  source.hidden = !html;
  byId("format-tools").hidden = html;
  byId("source-tools").hidden = !html;
  byId("mode-error").hidden = true;
  document
    .querySelectorAll<HTMLButtonElement>("[data-mode]")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
  for (const b of document.querySelectorAll<HTMLButtonElement>(
    "[data-action=gap],[data-action=draft],[data-action=clean-copy],.note-card",
  ))
    b.disabled = html;
  if (html) source.value = chapter().sourceDraft ?? sourceForAuthor(chapter().html);
  sourceMirror.render(html ? source.value : "");
  search?.scopeChanged();
  review?.refresh();
  fragments?.refresh();
}
function parseDraft(ch: Chapter, raw: string) {
  const notes = authorNotes(parseChapter(ch.html));
  const doc = parseChapter(raw, new Map(notes.map((n) => [n.id, n.note])));
  doc.descendants((node) => {
    if (node.type === schema.nodes.figure && !Object.hasOwn(book.images, node.attrs.src))
      throw new Error(`В рукописи нет рисунка ${node.attrs.src}.`);
  });
  return doc;
}
function applySource() {
  if (chapter().sourceDraft === null) return true;
  try {
    const doc = parseDraft(chapter(), source.value);
    editor.applySource(doc);
    chapter().html = serializeChapter(doc);
    chapter().sourceDraft = null;
    byId("mode-error").hidden = true;
    changed();
    return true;
  } catch (error) {
    const box = byId("mode-error");
    box.textContent = describeError(error);
    box.hidden = false;
    source.focus({ preventScroll: true });
    return false;
  }
}
function switchMode(next: "text" | "html") {
  if (mode === next) return;
  const { selectionStart, selectionEnd, selectionDirection } = source;
  let range =
    selectionDirection === "backward"
      ? { anchor: selectionEnd, head: selectionStart }
      : { anchor: selectionStart, head: selectionEnd };
  if (next === "text" && !applySource()) return;
  mode = next;
  renderMode();
  const view = editor.view;
  const doc = view.state.doc;
  const html = source.value;
  // Positions inside a tag can share one prose caret. Restore the exact pair on a round trip.
  const previous =
    modeBookmark?.html === html && modeBookmark.prose.$anchor.doc === doc ? modeBookmark : undefined;
  let prose = view.state.selection;
  if (next === "html") {
    range = previous?.prose.eq(prose) ? previous.source : selectionInHtml(doc, html, prose);
    const { anchor, head } = range;
    source.setSelectionRange(
      Math.min(anchor, head), Math.max(anchor, head), head < anchor ? "backward" : "forward",
    );
    source.focus({ preventScroll: true });
    const caret = SearchText.source(byId("source-mirror")).range(head, head);
    revealRange(byId("document-scroll"), caret);
  } else {
    prose =
      previous && previous.source.anchor === range.anchor && previous.source.head === range.head
        ? previous.prose
        : selectionInProse(doc, html, range);
    view.focus();
    view.dispatch(view.state.tr.setSelection(prose).scrollIntoView());
  }
  modeBookmark = { html, prose, source: range };
}
source.addEventListener("input", () => {
  chapter().sourceDraft = source.value;
  sourceMirror.render(source.value, "input");
  search?.sourceChanged();
  review?.refresh();
  byId("mode-error").hidden = true;
  changed();
});
function switchChapter(id: string) {
  modeBookmark = undefined;
  book.current = id;
  editor.switchChapter(book, chapter());
  mode = chapter().sourceDraft === null ? "text" : "html";
  renderNavigation();
  renderTextInfo();
  renderMode();
  dismissPanels();
  byId("document-scroll").scrollTop = 0;
  changed();
}
async function switchBook(next: Book, nextVersion: number) {
  initializeBook(next);
  if (library) {
    await flush();
    if (nextVersion === 0) {
      const result = await library.write(structuredClone(next), 0);
      next.id = result.id;
      next.title = result.title;
      nextVersion = result.version;
    } else await library.select(next.id);
    tabSet(tabKey, next.id);
  }
  book = next;
  modeBookmark = undefined;
  version = nextVersion;
  written = changes = 0;
  editor.switchChapter(book, chapter());
  mode = chapter().sourceDraft === null ? "text" : "html";
  renderNavigation();
  renderTextInfo();
  renderMode();
  applyStyle();
  dismissPanels();
  byId("document-scroll").scrollTop = 0;
  if (library) chapterStatus();
  else status("Для сохранения скачайте рабочий ZIP", true);
}

function noteDialog(kind: "gap" | "draft", id?: string) {
  if (mode !== "text") return;
  const n = id ? editor.notes().find((item) => item.id === id) : undefined;
  if (id && !n) return;
  const selection = editor.selectedText();
  openDialog(
    kind === "gap" ? "Пропуск" : "Черновик",
    field(kind === "gap" ? "Подпись в тексте" : "Фрагмент главы", "note-label") +
      area("Пояснение автора", "note-text") +
      '<div id="note-extra"></div>',
    () => {
      editor.saveNote(kind, value("note-label"), value("note-text"), n);
    },
    n ? "Сохранить пометку" : "Добавить пометку",
  );
  input("note-label").value = n?.label ?? selection;
  input("note-label").readOnly = kind === "draft" && Boolean(n ? n.label : selection);
  input("note-text").value = n?.note || "";
  if (n) {
    byId("note-extra").append(
      button(
        "Снять пометку",
        () => {
          editor.removeNote(n);
          closeDialog();
        },
        "text-button",
      ),
      button(
        "Оставить скобки текстом",
        () => {
          editor.removeNote(n, true);
          closeDialog();
        },
        "text-button",
      ),
    );
  }
  if (kind === "gap" || selection || n) input("note-text").focus();
}
function figureDialog(pos: number) {
  const n = editor.view.state.doc.nodeAt(pos);
  if (!n) return;
  openDialog(
    "Иллюстрация",
    field("Ширина, % от колонки", "figure-width", "number") +
      select("Выравнивание", "figure-align", [
        ["left", "Слева"],
        ["center", "По центру"],
        ["right", "Справа"],
      ]) +
      field("Подпись", "figure-caption") +
      field("Альтернативный текст", "figure-alt"),
    () => {
      const width = Number(value("figure-width"));
      if (!Number.isFinite(width) || width < 1 || width > 100)
        throw new Error("Укажите ширину от 1 до 100%.");
      editor.updateFigure(pos, {
        width,
        align: value("figure-align"),
        caption: value("figure-caption"),
        alt: value("figure-alt"),
      });
    },
  );
  input("figure-width").min = "1";
  input("figure-width").max = "100";
  input("figure-width").value = n.attrs.width;
  input("figure-align").value = n.attrs.align;
  input("figure-caption").value = n.attrs.caption;
  input("figure-alt").value = n.attrs.alt;
}
function chapterDialog(ch: Chapter) {
  openDialog(
    "Параметры главы",
    field("Название главы", "ch-title") + field("Имя HTML-файла", "ch-file"),
    () => {
      const title = value("ch-title").trim(),
        file = value("ch-file").trim();
      if (!title || !/^[^\\/:*?"<>|\u0000-\u001f]+\.html?$/i.test(file))
        throw new Error("Введите название и имя файла с расширением .html.");
      if (book.chapters.some((c) => c !== ch && c.file.toLowerCase() === file.toLowerCase()))
        throw new Error("Глава с таким именем файла уже есть.");
      if (file !== ch.file) renameLinks(ch.file, file);
      ch.title = title;
      ch.file = file;
      changed();
      renderNavigation();
    },
    "Сохранить",
  );
  input("ch-title").value = ch.title;
  input("ch-file").value = ch.file;
  byId("dialog-secondary").append(
    button("Удалить главу", () => deleteChapterDialog(ch), "text-button danger-action"),
  );
}
function deleteChapterDialog(ch: Chapter) {
  openDialog(
    `Удалить главу «${ch.title}»?`,
    book.chapters.length === 1
      ? "<p>Вместо последней главы откроется новая пустая глава.</p>"
      : "<p>Текст и авторские пометки этой главы будут удалены из рукописи.</p>",
    () => {
      const index = book.chapters.indexOf(ch);
      if (index < 0) return;
      book.chapters.splice(index, 1);
      if (!book.chapters.length) book.chapters.push(newChapter(1));
      if (ch.id === book.current) switchChapter(book.chapters[Math.min(index, book.chapters.length - 1)].id);
      else {
        changed();
        renderNavigation();
      }
      editor.forgetChapter(ch.id);
      flash(`Глава «${ch.title}» удалена`);
    },
    "Удалить",
  );
  byId("dialog-foot").querySelector<HTMLButtonElement>('[data-action="close"]')!.focus();
}
function renameLinks(oldName: string, newName: string) {
  if (book.chapters.some((c) => c.sourceDraft !== null))
    throw new Error("Завершите правку HTML перед переименованием файла.");
  for (const ch of book.chapters) {
    const template = document.createElement("template");
    template.innerHTML = ch.html;
    let touched = false;
    for (const a of template.content.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href")!;
      const parts = /^(\.\/)?([^?#]+)([?#].*)?$/.exec(href);
      if (!parts || (parts[2] !== oldName && parts[2] !== encodeURI(oldName))) continue;
      a.setAttribute("href", (parts[1] || "") + newName + (parts[3] || ""));
      touched = true;
    }
    if (touched) {
      const doc = parseChapter(template.innerHTML);
      ch.html = serializeChapter(doc);
      if (ch === chapter()) editor.applySource(doc);
    }
  }
}
async function libraryDialog() {
  const entries = library ? await library.list() : [];
  openDialog(
    "Рукописи",
    '<div id="book-list" class="dialog-actions"></div>' +
      field("Название текущей рукописи", "book-title") +
      '<div id="book-new"></div>',
    () => {
      if (!value("book-title").trim()) throw new Error("Введите название рукописи.");
      book.title = value("book-title").trim();
      changed();
      renderNavigation();
    },
    "Сохранить название",
  );
  input("book-title").value = book.title;
  for (const row of entries) {
    const btn = button(
      row.title,
      () => {
        void (async () => {
          if (row.id !== book.id) {
            await flush();
            const stored = await library!.load(row.id);
            if (stored) await switchBook(stored.book, stored.version);
          }
          closeDialog();
        })().catch((e) => dialogError(describeError(e)));
      },
      "library-item",
    );
    btn.setAttribute("aria-current", String(row.id === book.id));
    byId("book-list").append(btn);
  }
  byId("book-new").append(
    button("Новая рукопись", () => {
      openDialog(
        "Новая рукопись",
        field("Название", "new-title"),
        async () => {
          await switchBook(newBook(value("new-title").trim() || "Рукопись без названия"), 0);
        },
        "Создать",
      );
    }),
  );
}
function settingsDialog() {
  openDialog(
    "Настройки",
    appearanceFields() +
      select("Enter в обычном тексте", "enter", [
        ["paragraph", "Новый абзац"],
        ["break", "Перенос строки"],
      ]) +
      select("Проверка орфографии", "spell", [
        ["local", "Словари Quillmorn · русский и английский"],
        ["browser", "Словари браузера"],
        ["off", "Выключена"],
      ]) +
      '<label class="form-check"><input id="recognize" type="checkbox"> Распознавать [] и {черновик} в прозе</label><details><summary>Автозамена при наборе</summary><div id="replacement-settings"></div></details><a href="./assets/credits.html" target="_blank" rel="noopener">Шрифты, иконки и словари</a>',
    () => {
      const rules = readRules();
      Object.assign(prefs, readAppearance(), rules);
      prefs.enter = value("enter") === "break" ? "break" : "paragraph";
      prefs.recognizeNotes = input("recognize").checked;
      const spell = value("spell");
      prefs.spellcheck = spell === "browser" || spell === "off" ? spell : "local";
      savePreferences(prefs);
      applyPreferences();
    },
  );
  const readRules = replacementSettings(byId("replacement-settings"), prefs);
  const readAppearance = appearanceSettings(prefs);
  input("enter").value = prefs.enter;
  input("recognize").checked = prefs.recognizeNotes;
  input("spell").value = prefs.spellcheck;
}
function styleDialog() {
  openDialog(
    "Стиль произведения",
    area("CSS для всех глав", "book-css", 'class="code-input" spellcheck="false" rows="9"') +
      '<div id="css-revert"></div>',
    () => {
      const css = value("book-css");
      bookStyle(css);
      book.css = css;
      book.cssDraft = null;
      applyStyle();
      changed();
    },
    "Применить",
    true,
  );
  input("book-css").value = book.cssDraft ?? book.css;
  input("book-css").placeholder = "p {\n  line-height: 1.7;\n}";
  input("book-css").oninput = () => {
    book.cssDraft = value("book-css") === book.css ? null : value("book-css");
    changed();
  };
  byId("css-revert").append(
    button(
      "Вернуть применённый CSS",
      () => {
        input("book-css").value = book.css;
        book.cssDraft = null;
        changed();
      },
      "text-button",
    ),
  );
}
function symbolDialog() {
  openDialog(
    "Палитра символов",
    area("По одному символу или сочетанию на строку", "symbols-value", 'rows="8"'),
    () => {
      prefs.symbols = [
        ...new Set(
          value("symbols-value")
            .split(/\r?\n/)
            .filter((s) => s.length > 0),
        ),
      ];
      savePreferences(prefs);
      renderSymbols();
    },
  );
  input("symbols-value").value = prefs.symbols.join("\n");
}
function exportDialog() {
  if (mode === "html") applySource();
  openDialog(
    "Экспорт рукописи",
    select("Содержимое", "export-kind", [
      ["working", "Рабочий ZIP с авторскими пометками"],
      ["reader", "Читательский ZIP без пояснений"],
    ]) +
      select("Оформление глав", "export-css", [
        ["file", "Отдельный файл CSS"],
        ["inline", "Встроенные стили HTML"],
      ]) +
      select("Главы", "export-scope", [
        ["all", "Всё произведение"],
        ["one", "Текущая глава"],
      ]) +
      '<p class="muted" id="export-details"></p><div id="export-notes" class="dialog-actions"></div>',
    async () => {
      const { exportBook } = await import("./archive");
      const working = value("export-kind") === "working",
        one = value("export-scope") === "one";
      const blob = await exportBook(book, {
        working,
        inline: value("export-css") === "inline",
        chapterOnly: one,
      });
      const a = document.createElement("a");
      const url = URL.createObjectURL(blob);
      a.href = url;
      const name = (one ? chapter().title : book.title).replace(/[\\/:*?"<>|]/g, "-") || "Рукопись";
      a.download = name + (working ? " — рабочая" : " — для чтения") + ".zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    },
    "Скачать ZIP",
  );
  const details = () => {
    const scope = value("export-scope") === "one" ? [chapter()] : book.chapters;
    const notes = scope.flatMap((ch) => authorNotes(parseChapter(ch.html)).map((note) => ({ ch, note })));
    const count = notes.length;
    const list = byId("export-notes");
    list.replaceChildren();
    if (value("export-kind") === "reader")
      for (const [index, { ch, note }] of notes.entries()) {
        list.append(
          button(
            `${ch.title} · ${note.label || (note.kind === "gap" ? "Пропуск" : "Черновик")} (${index + 1})`,
            () => {
              closeDialog();
              if (book.current !== ch.id) switchChapter(ch.id);
              if (mode === "html") switchMode("text");
              if (mode !== "text") return;
              const found = editor.revealNote(note.id);
              if (found) noteDialog(found.kind, found.id);
            },
          ),
        );
      }
    byId("export-details").textContent =
      value("export-kind") === "working"
        ? "Сохраняет главы, картинки, порядок и пояснения для повторного открытия."
        : `Авторских пометок: ${count}. Черновики станут обычным текстом, пустые пропуски — […].`;
  };
  input("export-kind").onchange = details;
  input("export-scope").onchange = details;
  details();
}
function importDialog() {
  openDialog(
    "Импорт рукописи",
    '<p class="muted">Откройте рабочий ZIP или выберите HTML-главы вместе с их CSS и изображениями.</p><div class="dialog-actions" id="import-options"></div>',
  );
  byId("import-options").append(
    button("Выбрать файлы", () => input("import-input").click()),
    button("Выбрать папку", () => input("folder-input").click()),
  );
}
let importSequence = 0;
async function importSelection(field: HTMLInputElement) {
  const files = Array.from(field.files ?? []);
  field.value = "";
  if (!files.length) return;
  const sequence = ++importSequence,
    options = byId("import-options");
  const { inspectImport } = await import("./archive");
  const stage = await inspectImport(files);
  if (sequence !== importSequence || !options?.isConnected || !byId<HTMLDialogElement>("dialog").open) return;
  const accept = async (target: Book) => {
    await switchBook(target, 0);
    closeDialog();
    flash("Рукопись открыта");
  };
  if ("pages" in stage) {
    const { previewDialog } = await import("./import-preview");
    previewDialog(stage, accept);
  } else await accept(stage);
}
function dismissPanels() {
  document.body.classList.remove("rail-open", "nav-open");
  byId("shade").hidden = true;
  syncPanels();
}
function syncPanels() {
  const small = matchMedia("(max-width:980px)").matches;
  const visible = small
    ? document.body.classList.contains("rail-open")
    : !document.body.classList.contains("rail-closed");
  document.querySelector("[data-action=inspector]")?.setAttribute("aria-expanded", String(visible));
  byId("shade").hidden = !(
    small &&
    (document.body.classList.contains("rail-open") || document.body.classList.contains("nav-open"))
  );
}
async function action(name: string) {
  switch (name) {
    case "save": {
      if (mode === "html") applySource();
      const values = new Map<string, string>();
      for (const ch of book.chapters) {
        if (ch.sourceDraft !== null && ch !== chapter()) {
          try {
            ch.html = serializeChapter(parseDraft(ch, ch.sourceDraft));
            ch.sourceDraft = null;
            changed();
          } catch {
            /* Retain the unapplied source and its previous checkpoint. */
          }
        }
        if (ch.sourceDraft === null) values.set(ch.id, ch.html);
      }
      await flush({ field: "savedHtml", values });
      flash(
        values.size === book.chapters.length
          ? "Рукопись сохранена"
          : "Рукопись сохранена вместе с черновиком HTML",
      );
      break;
    }
    case "baseline":
      await flush({ field: "baselineHtml", values: new Map([[chapter().id, chapter().savedHtml]]) });
      flash("Новая сверка начата с сохранённой версии главы");
      break;
    case "chapter-new": {
      const ch = newChapter(book.chapters.length + 1, book.chapters);
      book.chapters.push(ch);
      switchChapter(ch.id);
      editor.view.focus();
      break;
    }
    case "chapter-edit":
      chapterDialog(chapter());
      break;
    case "chapter-delete":
      deleteChapterDialog(chapter());
      break;
    case "library":
      await libraryDialog();
      break;
    case "image":
      input("image-input").click();
      break;
    case "gap":
    case "draft":
      noteDialog(name);
      break;
    case "clean-copy":
      editor.copyPlain();
      flash("Текст скопирован без пояснений");
      break;
    case "settings":
      settingsDialog();
      break;
    case "fragments": {
      switchMode("text");
      if (mode !== "text") break;
      const { ChapterFragments } = await import("./fragment-dialog");
      fragments ??= new ChapterFragments(editor.view, () => book, chapter);
      fragments.open();
      break;
    }
    case "dictionary": {
      const { dictionaryDialog } = await import("./dictionary-dialog");
      dictionaryDialog(book, () => {
        changed();
        editor.dictionaryChanged();
      });
      break;
    }
    case "symbols":
      symbolDialog();
      break;
    case "css":
      styleDialog();
      break;
    case "export":
      exportDialog();
      break;
    case "import":
      importDialog();
      break;
    case "close":
      closeDialog();
      break;
    case "discard-source": {
      if (chapter().sourceDraft === null) {
        switchMode("text");
        break;
      }
      openDialog(
        "Отменить правку HTML?",
        '<p class="muted">Будет восстановлена последняя применённая версия главы.</p>',
        () => {
          chapter().sourceDraft = null;
          changed();
          mode = "text";
          renderMode();
          closeDialog();
          editor.view.focus();
          editor.view.dispatch(editor.view.state.tr.scrollIntoView());
        },
        "Восстановить",
      );
      break;
    }
    case "dismiss-panels":
      dismissPanels();
      break;
    case "chapters":
      document.body.classList.remove("rail-open");
      document.body.classList.toggle("nav-open");
      syncPanels();
      break;
    case "inspector": {
      document.body.classList.remove("nav-open");
      document.body.classList.toggle(matchMedia("(max-width:980px)").matches ? "rail-open" : "rail-closed");
      syncPanels();
      break;
    }
  }
}
async function boot() {
  iconsIn(document);
  applyPreferences();
  renderSymbols();
  syncPanels();
  let stored;
  try {
    library = await Library.open();
    const id = tabGet(tabKey) || (await library.current());
    if (id) stored = await library.load(id);
  } catch {
    flash("Хранилище браузера недоступно. Для сохранения используйте рабочий ZIP.");
  }
  book = stored?.book ?? newBook();
  version = stored?.version ?? 0;
  let restored = false;
  try {
    const raw = tabGet(rescueKey);
    if (raw) {
      const r = JSON.parse(raw);
      const { images: _images, ...persisted } = book;
      if (
        r.content.id === book.id &&
        r.content.chapters?.length &&
        JSON.stringify(r.content) !== JSON.stringify(persisted)
      ) {
        const originalId = book.id;
        book = { ...book, ...r.content, images: book.images };
        if (r.version !== version) {
          book.id = crypto.randomUUID();
          book.title += " (восстановлено)";
          version = 0;
        }
        tabSet(tabKey, book.id);
        restored = true;
        if (originalId !== book.id) flash("Последние правки вкладки восстановлены в отдельной копии.");
      }
    }
  } catch {
    /* The durable copy is still available. */
  }
  initializeBook(book);
  editor = new ManuscriptEditor(byId("prose"), book, chapter(), prefs, {
    change: (html) => {
      chapter().html = html;
      changed();
      renderTextInfo();
    },
    persistImages: async () => {
      if (library) {
        changed();
        await flush();
      }
    },
    selection: toolbar,
    openNote: (id) => {
      const n = editor.notes().find((item) => item.id === id);
      if (n) noteDialog(n.kind, id);
    },
    openFigure: figureDialog,
    problem: flash,
  });
  search = new ChapterSearch(editor.view, source);
  review = new ChapterReview(editor.view, source, chapter);
  mode = chapter().sourceDraft === null ? "text" : "html";
  renderNavigation();
  renderTextInfo();
  renderMode();
  applyStyle();
  if (!stored || restored) changed();
  else chapterStatus();
  if (library) await flush().catch((error) => status(describeError(error), true));
  document.addEventListener("mousedown", (e) => {
    if (
      e.target instanceof Element &&
      e.target.closest("[data-cmd], [data-action=clean-copy], #symbol-grid button")
    )
      e.preventDefault();
  });
  document.addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest<HTMLButtonElement>("button") : null;
    if (!btn) return;
    if (btn.dataset.mode) switchMode(btn.dataset.mode === "html" ? "html" : "text");
    else if (btn.dataset.cmd && mode === "text") editor.command(btn.dataset.cmd);
    else if (btn.dataset.action) void action(btn.dataset.action).catch((err) => flash(describeError(err)));
  });
  byId<HTMLSelectElement>("block-type").onchange = (e) =>
    editor.command((e.target as HTMLSelectElement).value);
  input("image-input").onchange = async (e) => {
    const el = e.target as HTMLInputElement;
    const files = Array.from(el.files ?? []);
    el.value = "";
    try {
      await editor.insertImages(files);
    } catch (err) {
      flash(describeError(err));
    }
  };
  for (const id of ["import-input", "folder-input"])
    input(id).onchange = (e) => {
      void importSelection(e.target as HTMLInputElement).catch((err) => dialogError(describeError(err)));
    };
  document.addEventListener("keydown", (e) => {
    if (
      (e.ctrlKey || e.metaKey) &&
      (e.code === "KeyS" || e.key.toLowerCase() === "s") &&
      !byId<HTMLDialogElement>("dialog").open
    ) {
      e.preventDefault();
      void action("save").catch((err) => flash(describeError(err)));
    }
    if (e.key === "Escape") dismissPanels();
  });
  matchMedia("(max-width:980px)").addEventListener("change", dismissPanels);
}
void boot().catch((err) => {
  status(describeError(err), true);
  flash(describeError(err));
});
