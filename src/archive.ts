import JSZip from "jszip";
import { publicationHtml } from "./publication";
import { readLexicon, type BookWord } from "./lexicon";
import { parse, parseFragment, serialize, type DefaultTreeAdapterTypes as Tree } from "parse5";
import { bookStyle } from "./book-style";
import {
  chapterAttributes,
  cleanFragment,
  isAssetPath,
  parseChapter,
  serializeChapter,
  safeLink,
} from "./content";
import { newBook, newChapter, readImage, supportedImages, type Book, type Chapter } from "./model";

interface ChapterEntry {
  id: string;
  title: string;
  file: string;
  notes: Record<string, string>;
  baselineHtml?: string;
  savedHtml?: string;
  sourceDraft?: string;
}
interface Manifest {
  format: "quillmorn";
  version: 1 | 2;
  cssDraft?: string;
  dictionary?: BookWord[];
  title: string;
  chapters: ChapterEntry[];
}
export type ExportOptions = { working: boolean; inline: boolean; chapterOnly: boolean };

// File extensions accepted by the image decoder.
const extensionTypes: Record<string, string> = Object.fromEntries(
  Object.entries(supportedImages).map(([type, ext]) => [ext, type]),
);
extensionTypes.jpeg = "image/jpeg";

export async function exportBook(book: Book, options: ExportOptions): Promise<Blob> {
  const zip = new JSZip();
  const chapters = book.chapters.filter((ch) => !options.chapterOnly || ch.id === book.current);
  const manifest: Manifest = { format: "quillmorn", version: 2, title: book.title, chapters: [] };
  const assets = new Set<string>();
  if (options.working && book.dictionary.length) manifest.dictionary = book.dictionary;
  if (book.cssDraft !== null) {
    if (!options.working) throw new Error("Примените или отмените правку CSS перед экспортом.");
    manifest.cssDraft = book.cssDraft;
  }
  if (!options.inline) zip.file("book.css", book.css);
  for (const chapter of chapters) {
    if (chapter.sourceDraft !== null && !options.working)
      throw new Error(`Примените HTML-правку главы «${chapter.title}» перед экспортом.`);
    const body = document.createElement("template");
    body.innerHTML = chapter.html;
    const notes: Record<string, string> = Object.create(null);
    if (options.working) {
      for (const mark of body.content.querySelectorAll<HTMLElement>("[data-qm-gap],[data-qm-draft]")) {
        notes[(mark.dataset.qmGap ?? mark.dataset.qmDraft)!] = mark.dataset.qmNote || "";
        mark.removeAttribute("data-qm-note");
      }
    } else cleanFragment(body.content);
    for (const img of body.content.querySelectorAll("img")) {
      const path = img.getAttribute("src") || "";
      if (!book.images[path]) throw new Error(`Для «${chapter.title}» не найден файл ${path}.`);
      assets.add(path);
    }
    zip.file(chapter.file, publicationHtml(chapter.title, body.content, book.css, options.inline));
    if (options.working) {
      const entry: ChapterEntry = { id: chapter.id, title: chapter.title, file: chapter.file, notes };
      if (chapter.baselineHtml !== chapter.html) entry.baselineHtml = chapter.baselineHtml;
      if (chapter.savedHtml !== chapter.html) entry.savedHtml = chapter.savedHtml;
      if (chapter.sourceDraft !== null) entry.sourceDraft = chapter.sourceDraft;
      const historical = document.createElement("template");
      for (const snapshot of [entry.savedHtml, entry.baselineHtml, entry.sourceDraft]) {
        if (!snapshot) continue;
        historical.innerHTML = snapshot;
        for (const img of historical.content.querySelectorAll("img[src]")) {
          const path = img.getAttribute("src")!;
          if (isAssetPath(path) && Object.hasOwn(book.images, path)) assets.add(path);
        }
      }
      manifest.chapters.push(entry);
    }
  }
  for (const path of assets) zip.file(path, await book.images[path].blob.arrayBuffer());
  if (options.working) zip.file("quillmorn.json", JSON.stringify(manifest, null, 2));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

type PackageFile = { text(): Promise<string>; blob(): Promise<Blob> };
function pathFrom(path: string, base: string) {
  if (/^[a-z][\w+.-]*:|^[/\\]|\\/i.test(path)) throw new Error(`Нужен файл из этого пакета: ${path}`);
  const url = new URL(path, "https://package.invalid/" + base);
  return decodeURIComponent(url.pathname.slice(1));
}

function elements(parent: Tree.ParentNode, tag?: string): Tree.Element[] {
  return parent.childNodes.filter((n): n is Tree.Element => "tagName" in n && (!tag || n.tagName === tag));
}
const attr = (el: Tree.Element, name: string) => el.attrs.find((a) => a.name === name)?.value;
const textOf = (el: Tree.Element) => el.childNodes.map((n) => ("value" in n ? n.value : "")).join("");

function chapterFilename(input: string, book: Book): string {
  const name = input.split("/").pop()!;
  if (
    name &&
    /^[^\\/:*?"<>|\u0000-\u001f]+\.html?$/i.test(name) &&
    !book.chapters.some((c) => c.file.toLowerCase() === name.toLowerCase())
  )
    return name;
  return newChapter(book.chapters.length + 1, book.chapters).file;
}

function putImagesBetweenBlocks(fragment: DocumentFragment) {
  for (;;) {
    const img = fragment.querySelector<HTMLImageElement>("img:not(figure > img)");
    if (!img) return;
    if (img.closest("figure")) throw new Error("Поместите img непосредственно внутрь figure.");
    const doc = fragment.ownerDocument;
    const figure = doc.createElement("figure");
    const paragraph = img.closest("p,h1,h2,h3,h4,h5,h6");
    if (!paragraph) {
      img.replaceWith(figure);
      figure.append(img);
      continue;
    }
    // Keep formatted text on each side of the insertion in its original order.
    const before = doc.createRange();
    before.selectNodeContents(paragraph);
    before.setEndBefore(img);
    const after = doc.createRange();
    after.selectNodeContents(paragraph);
    after.setStartAfter(img);
    const left = paragraph.cloneNode(false) as Element,
      right = paragraph.cloneNode(false) as Element;
    left.append(before.cloneContents());
    right.append(after.cloneContents());
    const keep = (node: Element) =>
      Boolean(node.textContent || node.querySelector("img,br,span[data-qm-gap],span[data-qm-draft]"));
    figure.append(img);
    paragraph.replaceWith(...(keep(left) ? [left] : []), figure, ...(keep(right) ? [right] : []));
  }
}

async function addFiles(files: Map<string, PackageFile>, input: File[]) {
  for (const file of input) {
    if (!/\.zip$/i.test(file.name)) {
      let path = file.webkitRelativePath || file.name;
      if (!file.webkitRelativePath && !files.has(path)) {
        const existing = [...files.keys()].filter((p) => p.split("/").pop() === file.name);
        if (existing.length === 1) path = existing[0];
      }
      files.set(path, { text: () => file.text(), blob: async () => file });
      continue;
    }
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    for (const entry of Object.values(zip.files)) {
      if (!entry.dir && !entry.name.startsWith("__MACOSX/"))
        files.set(entry.name, {
          text: () => entry.async("string"),
          blob: () => entry.async("blob"),
        });
    }
  }
}
function locateFile(files: Map<string, PackageFile>, path: string, base: string) {
  const resolved = pathFrom(path, base);
  if (files.has(resolved)) return resolved;
  const candidates = [...files.keys()].filter((k) => k.split("/").pop() === resolved.split("/").pop());
  if (candidates.length === 1) return candidates[0];
  throw new Error(`Добавьте в пакет файл ${path}.`);
}
async function readPackage(
  files: Map<string, PackageFile>,
  title: string,
  order: string[] = [],
): Promise<Book> {
  const locate = (path: string, base: string) => locateFile(files, path, base);
  const manifestPath = [...files.keys()].find((p) => /(^|\/)quillmorn\.json$/i.test(p));
  let manifest: Manifest | undefined;
  if (manifestPath) {
    const data = JSON.parse(await files.get(manifestPath)!.text());
    if (
      data.format !== "quillmorn" ||
      (data.version !== 1 && data.version !== 2) ||
      !Array.isArray(data.chapters) ||
      !data.chapters.length
    )
      throw new Error("Неизвестный формат рабочего архива.");
    manifest = data;
  }
  const sources = manifest
    ? manifest.chapters.map((entry) => ({ path: locate(entry.file, manifestPath!), entry }))
    : order.map((path) => ({ path, entry: undefined }));
  if (!sources.length) throw new Error("В выбранных файлах нет HTML-глав.");
  const book = newBook(manifest?.title || title);
  if (manifest?.version === 2) book.dictionary = readLexicon(manifest.dictionary);
  book.chapters = [];
  const styles = new Set<string>();
  const imagePaths = new Map<string, string>();
  async function restoreImages(container: DocumentFragment, path: string, unfinished = false) {
    for (const img of container.querySelectorAll("img")) {
      const ref = img.getAttribute("src") ?? "";
      if (unfinished && !isAssetPath(ref)) continue;
      let original: string;
      try {
        original = locate(ref, path);
      } catch (error) {
        if (unfinished) continue;
        throw error;
      }
      let destination = imagePaths.get(original);
      if (!destination) {
        const ext = original.split(".").pop()!.toLowerCase();
        if (!Object.hasOwn(extensionTypes, ext)) throw new Error(`Неподдерживаемое изображение ${original}.`);
        destination =
          manifest && isAssetPath(ref)
            ? ref
            : isAssetPath(original)
              ? original
              : `images/${crypto.randomUUID()}.${ext}`;
        const blob = await files.get(original)!.blob();
        book.images[destination] = await readImage(blob.slice(0, blob.size, extensionTypes[ext]));
        imagePaths.set(original, destination);
      }
      img.setAttribute("src", destination);
      img.width = book.images[destination].width;
      img.height = book.images[destination].height;
    }
  }
  for (const { path, entry } of sources) {
    const html = await files.get(path)!.text();
    const documentTree = parse(html);
    const root = elements(documentTree, "html")[0];
    const head = elements(root, "head")[0];
    const body = elements(root, "body")[0];
    for (const tag of elements(head)) {
      if (tag.tagName === "style" && attr(tag, "data-layout") !== "quillmorn") styles.add(textOf(tag));
      if (tag.tagName === "link" && attr(tag, "rel")?.toLowerCase() === "stylesheet") {
        styles.add(await files.get(locate(attr(tag, "href") || "", path))!.text());
      }
    }
    const template = document.createElement("template");
    template.innerHTML = serialize(body);
    await restoreImages(template.content, path);
    putImagesBetweenBlocks(template.content);
    if (entry) {
      for (const el of template.content.querySelectorAll<HTMLElement>("[data-qm-gap],[data-qm-draft]")) {
        const id = (el.dataset.qmGap ?? el.dataset.qmDraft)!;
        if (entry.notes && Object.hasOwn(entry.notes, id)) el.dataset.qmNote = String(entry.notes[id]);
      }
    }
    const titleTag = elements(head, "title")[0];
    const title =
      entry?.title ||
      (titleTag && textOf(titleTag)) ||
      template.content.querySelector("h1,h2")?.textContent ||
      path.split("/").pop()!;
    const appliedHtml = serializeChapter(parseChapter(template.innerHTML));
    const checkpoint = async (value: unknown) => {
      if (manifest?.version !== 2 || typeof value !== "string") return appliedHtml;
      template.innerHTML = value;
      await restoreImages(template.content, path);
      return serializeChapter(parseChapter(template.innerHTML));
    };
    const sourceDraft =
      manifest?.version === 2 && typeof entry?.sourceDraft === "string" ? entry.sourceDraft : null;
    if (sourceDraft !== null) {
      template.innerHTML = sourceDraft;
      await restoreImages(template.content, path, true);
    }
    const chapter: Chapter = {
      id: entry?.id || crypto.randomUUID(),
      file: chapterFilename(path, book),
      title,
      html: appliedHtml,
      savedHtml: await checkpoint(entry?.savedHtml),
      baselineHtml: await checkpoint(entry?.baselineHtml),
      sourceDraft,
    };
    if (book.chapters.some((ch) => ch.id === chapter.id))
      throw new Error("В архиве повторяется идентификатор главы.");
    book.chapters.push(chapter);
  }
  book.current = book.chapters[0].id;
  book.css = bookStyle([...styles].join("\n"));
  if (manifest?.version === 2 && typeof manifest.cssDraft === "string") book.cssDraft = manifest.cssDraft;
  return book;
}

interface PreviewPage {
  path: string;
  original: string;
  notices: string[];
  errors: string[];
}
export interface ImportPreview {
  files: Map<string, PackageFile>;
  title: string;
  pages: PreviewPage[];
  open(order: string[]): Promise<Book>;
}

function externalBody(body: Tree.Element, page: PreviewPage, resolve: (path: string) => string) {
  const template = document.createElement("template"),
    doc = template.content.ownerDocument;
  const notice = (el: Tree.Element, text: string) => {
    const message = `Строка ${el.sourceCodeLocation?.startLine ?? 1}. ${text}`;
    if (!page.notices.includes(message)) page.notices.push(message);
  };
  const transform = (child: Tree.ChildNode, target: Node) => {
    if (child.nodeName === "#text" && "value" in child) {
      target.appendChild(doc.createTextNode(child.value));
      return;
    }
    if (!("tagName" in child)) return;
    const tag = child.tagName;
    if (
      [
        "script",
        "style",
        "iframe",
        "embed",
        "object",
        "template",
        "link",
        "meta",
        "base",
        "noscript",
      ].includes(tag)
    ) {
      notice(child, `Элемент <${tag}> будет удалён.`);
      return;
    }
    const href = attr(child, "href");
    const unwrap =
      !Object.hasOwn(chapterAttributes, tag) ||
      (tag === "span" && !attr(child, "data-qm-gap") && !attr(child, "data-qm-draft")) ||
      (tag === "a" && (!href || !safeLink(href)));
    if (unwrap) {
      notice(child, `Обёртка <${tag}> будет снята, её текст сохранится.`);
      const inner = doc.createDocumentFragment();
      child.childNodes.forEach((n) => transform(n, inner));
      if (["div", "article", "section", "main", "header", "footer", "aside"].includes(tag)) {
        let paragraph: HTMLElement | null = null;
        for (const n of Array.from(inner.childNodes)) {
          if (n instanceof Element && n.matches("p,h1,h2,h3,h4,h5,h6,ul,ol,table,pre,figure,blockquote,hr")) {
            paragraph = null;
            target.appendChild(n);
          } else {
            if (!paragraph && !n.textContent?.trim() && n.nodeType === Node.TEXT_NODE) continue;
            if (!paragraph) {
              paragraph = doc.createElement("p");
              target.appendChild(paragraph);
            }
            paragraph.append(n);
          }
        }
      } else target.appendChild(inner);
      return;
    }
    const el = doc.createElement(tag);
    for (const a of child.attrs) {
      if (chapterAttributes[tag].includes(a.name)) el.setAttribute(a.name, a.value);
      else notice(child, `Атрибут ${a.name} у <${tag}> будет снят.`);
    }
    if (tag === "img") {
      try {
        const path = resolve(el.getAttribute("src") ?? "");
        if (!Object.hasOwn(extensionTypes, path.split(".").pop()!.toLowerCase()))
          throw new Error(`Неподдерживаемое изображение ${path}.`);
      } catch (e) {
        page.errors.push(`Строка ${child.sourceCodeLocation?.startLine ?? 1}. ${(e as Error).message}`);
      }
      if (child.parentNode?.nodeName !== "figure") notice(child, "Изображение займёт отдельный блок.");
    }
    child.childNodes.forEach((n) => transform(n, el));
    target.appendChild(el);
  };
  body.childNodes.forEach((n) => transform(n, template.content));
  return template.innerHTML;
}

export async function inspectImport(
  input: File[],
  prior?: ImportPreview,
  previousOrder: string[] = [],
): Promise<ImportPreview | Book> {
  const files = new Map(prior?.files);
  await addFiles(files, input);
  const title = prior?.title ?? input[0]?.name.replace(/\.[^.]+$/, "") ?? "Рукопись";
  if ([...files.keys()].some((path) => /(^|\/)quillmorn\.json$/i.test(path)))
    return readPackage(files, title);
  const paths = [...files.keys()]
    .filter((p) => /\.html?$/i.test(p))
    .sort((a, b) => a.localeCompare(b, "ru", { numeric: true }));
  if (!paths.length) throw new Error("В выбранных файлах нет HTML-глав.");
  const order = [
    ...previousOrder.filter((p) => paths.includes(p)),
    ...paths.filter((p) => !previousOrder.includes(p)),
  ];
  const converted = new Map(files),
    pages: PreviewPage[] = [];
  for (const path of order) {
    const original = await files.get(path)!.text();
    const page: PreviewPage = { path, original, notices: [], errors: [] };
    const tree = parse(original, { sourceCodeLocationInfo: true });
    const root = elements(tree, "html")[0],
      body = elements(root, "body")[0],
      head = elements(root, "head")[0];
    const resolve = (relative: string) => locateFile(files, relative, path);
    for (const el of elements(head)) {
      try {
        if (el.tagName === "link" && attr(el, "rel")?.toLowerCase() === "stylesheet")
          bookStyle(await files.get(resolve(attr(el, "href") ?? ""))!.text());
        if (el.tagName === "style" && attr(el, "data-layout") !== "quillmorn") bookStyle(textOf(el));
      } catch (e) {
        page.errors.push(`Оформление. ${(e as Error).message}`);
      }
    }
    const markup = externalBody(body, page, resolve);
    if (!page.errors.length) {
      try {
        const sample = document.createElement("template");
        sample.innerHTML = markup;
        // The real paths and intrinsic sizes are assigned when the package is accepted.
        for (const img of sample.content.querySelectorAll("img")) {
          img.setAttribute("src", "images/preview.png");
          img.width = 1;
          img.height = 1;
        }
        putImagesBetweenBlocks(sample.content);
        parseChapter(sample.innerHTML);
      } catch (error) {
        page.errors.push(`После преобразования. ${(error as Error).message}`);
      }
    }
    body.childNodes = parseFragment(markup).childNodes;
    const html = serialize(tree);
    converted.set(path, {
      text: async () => html,
      blob: async () => new Blob([html], { type: "text/html" }),
    });
    pages.push(page);
  }
  return { files, title, pages, open: (selection) => readPackage(converted, title, selection) };
}
