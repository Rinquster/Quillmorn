import {
  DOMParser as ModelParser,
  DOMSerializer,
  Schema,
  type MarkSpec,
  type Node as DocNode,
  type NodeSpec,
} from "prosemirror-model";
import { schema as basic } from "prosemirror-schema-basic";
import { addListNodes } from "prosemirror-schema-list";
import { parseFragment, type DefaultTreeAdapterTypes as Tree } from "parse5";

export const noteAttributes = { id: {}, note: { default: "" } };
const gap: NodeSpec = {
  inline: true,
  group: "inline",
  atom: true,
  selectable: true,
  attrs: { ...noteAttributes, label: { default: "" } },
  parseDOM: [
    {
      tag: "span[data-qm-gap]",
      getAttrs: (el) => ({
        id: el.dataset.qmGap,
        note: el.dataset.qmNote || "",
        label: (el.textContent || "").replace(/^\[|\]$/g, ""),
      }),
    },
  ],
  toDOM: (n) => ["span", { "data-qm-gap": n.attrs.id, "data-qm-note": n.attrs.note }, `[${n.attrs.label}]`],
  leafText: (n) => `[${n.attrs.label}]`,
};
const draft: MarkSpec = {
  inclusive: false,
  attrs: noteAttributes,
  parseDOM: [
    {
      tag: "span[data-qm-draft]",
      getAttrs: (el) => ({ id: el.dataset.qmDraft, note: el.dataset.qmNote || "" }),
    },
  ],
  toDOM: (m) => ["span", { "data-qm-draft": m.attrs.id, "data-qm-note": m.attrs.note }, 0],
};
const emptyDraft: NodeSpec = {
  inline: true,
  group: "inline",
  atom: true,
  attrs: noteAttributes,
  parseDOM: [
    {
      tag: "span[data-qm-draft]",
      priority: 65,
      getAttrs: (el) =>
        el.hasAttribute("data-qm-empty") || !el.textContent
          ? { id: el.dataset.qmDraft, note: el.dataset.qmNote || "" }
          : false,
    },
  ],
  toDOM: (n) => [
    "span",
    { "data-qm-draft": n.attrs.id, "data-qm-empty": "", "data-qm-note": n.attrs.note },
    "{}",
  ],
  leafText: () => "{}",
};

const figure: NodeSpec = {
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  attrs: {
    src: {},
    alt: { default: "" },
    caption: { default: "" },
    width: { default: 75 },
    align: { default: "center" },
    naturalWidth: { default: 0 },
    naturalHeight: { default: 0 },
  },
  parseDOM: [
    {
      tag: "figure",
      getAttrs: (el) => {
        const img = el.querySelector("img");
        if (!img) return false;
        return {
          src: img.getAttribute("src"),
          alt: img.alt || "",
          caption: el.querySelector("figcaption")?.textContent || "",
          width: Number(el.dataset.width || 75),
          align: el.dataset.align || "center",
          naturalWidth: Number(img.getAttribute("width")) || 0,
          naturalHeight: Number(img.getAttribute("height")) || 0,
        };
      },
    },
  ],
  toDOM: (n) => {
    const { src, alt, width, align, caption, naturalWidth, naturalHeight } = n.attrs;
    const image = ["img", { src, alt, width: naturalWidth || null, height: naturalHeight || null }] as const;
    return caption
      ? ["figure", { "data-width": width, "data-align": align }, image, ["figcaption", caption]]
      : ["figure", { "data-width": width, "data-align": align }, image];
  },
};
const cell = (tag: string): NodeSpec => ({
  content: "block+",
  isolating: true,
  parseDOM: [{ tag }],
  toDOM: () => [tag, 0],
});
const nodes = addListNodes(basic.spec.nodes.remove("image"), "paragraph block*", "block").append({
  gap,
  empty_draft: emptyDraft,
  figure,
  table: {
    group: "block",
    content: "row+",
    isolating: true,
    parseDOM: [{ tag: "table" }],
    toDOM: () => ["table", ["tbody", 0]],
  },
  row: { content: "(cell | header_cell)+", parseDOM: [{ tag: "tr" }], toDOM: () => ["tr", 0] },
  cell: cell("td"),
  header_cell: cell("th"),
});
const simpleMark = (tag: string): MarkSpec => ({ parseDOM: [{ tag }], toDOM: () => [tag, 0] });
export const schema = new Schema({
  nodes,
  marks: basic.spec.marks.append({
    underline: simpleMark("u"),
    sub: simpleMark("sub"),
    sup: simpleMark("sup"),
    draft,
  }),
});

export const chapterAttributes: Record<string, string[]> = {
  p: [],
  h1: [],
  h2: [],
  h3: [],
  h4: [],
  h5: [],
  h6: [],
  blockquote: [],
  pre: [],
  code: [],
  ul: [],
  ol: ["start"],
  li: [],
  em: [],
  i: [],
  strong: [],
  b: [],
  u: [],
  sub: [],
  sup: [],
  a: ["href", "title"],
  br: [],
  hr: [],
  span: ["data-qm-gap", "data-qm-draft", "data-qm-note", "data-qm-empty"],
  figure: ["data-width", "data-align"],
  img: ["src", "alt", "width", "height"],
  figcaption: [],
  table: [],
  tbody: [],
  tr: [],
  td: [],
  th: [],
};
export const voidTags = new Set(["img", "br", "hr"]);
export const isAssetPath = (path: string) =>
  /^images\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif|avif)$/i.test(path);
export function safeLink(value: string) {
  try {
    const url = new URL(value, "https://local.invalid/");
    return ["http:", "https:", "mailto:"].includes(url.protocol);
  } catch {
    return false;
  }
}

function validateElement(el: Tree.Element, line: number) {
  const name = el.tagName;
  const fail = (why: string): never => {
    throw new Error(`Строка ${line}. ${why}`);
  };
  if (!Object.hasOwn(chapterAttributes, name)) fail(`Тег <${name}> не поддерживается.`);
  if (!voidTags.has(name) && el.sourceCodeLocation && !el.sourceCodeLocation.endTag)
    fail(`Добавьте закрывающий тег </${name}>.`);
  const a = Object.fromEntries(el.attrs.map(({ name, value }) => [name, value]));
  for (const attr of el.attrs)
    if (!chapterAttributes[name].includes(attr.name))
      fail(`Атрибут ${attr.name} у <${name}> не поддерживается.`);
  if (name === "a" && (!a.href || !safeLink(a.href)))
    fail("Для ссылки нужен относительный адрес, HTTP(S) или mailto.");
  const children = el.childNodes.filter((child): child is Tree.Element => "tagName" in child);
  if (name === "figure") {
    if (el.childNodes.some((c) => "value" in c && c.value.trim()))
      fail("Поместите подпись рисунка в figcaption.");
    if (
      children.filter((c) => c.tagName === "img").length !== 1 ||
      children.some((c) => !["img", "figcaption"].includes(c.tagName)) ||
      children.filter((c) => c.tagName === "figcaption").length > 1
    )
      fail("Для рисунка нужен один img и необязательная подпись figcaption.");
    if (
      a["data-width"] &&
      (!Number.isFinite(+a["data-width"]) || +a["data-width"] < 1 || +a["data-width"] > 100)
    )
      fail("Ширина рисунка задаётся в процентах от 1 до 100.");
    if (a["data-align"] && !["left", "center", "right"].includes(a["data-align"]))
      fail("Выберите left, center или right для рисунка.");
  }
  if (name === "img" && (el.parentNode?.nodeName !== "figure" || !isAssetPath(a.src || "")))
    fail("Поместите img в figure и укажите файл из images/.");
  if (name === "figcaption" && (el.parentNode?.nodeName !== "figure" || children.length))
    fail("Подпись рисунка должна содержать обычный текст внутри figure.");
  if (name === "span") {
    const id = a["data-qm-gap"] || a["data-qm-draft"];
    if (!id || !/^[\w-]{1,100}$/.test(id) || Boolean(a["data-qm-gap"]) === Boolean(a["data-qm-draft"]))
      fail("Для span нужен идентификатор одной авторской пометки.");
    if (a["data-qm-gap"] && children.length) fail("Внутри пропуска допустим только текст.");
    if (
      "data-qm-empty" in a &&
      (!a["data-qm-draft"] || children.length || el.childNodes.some((c) => "value" in c && c.value !== "{}"))
    )
      fail("Для пустого черновика оставьте {} или уберите data-qm-empty.");
  }
}

export function parseChapter(html: string, previousNotes?: ReadonlyMap<string, string>): DocNode {
  const fragment = parseFragment(html, {
    sourceCodeLocationInfo: true,
    onParseError: (error) => {
      throw new Error(`Строка ${error.startLine}. Проверьте разметку (${error.code}).`);
    },
  });
  function walk(node: Tree.ChildNode) {
    if (node.nodeName === "#comment")
      throw new Error("Комментарии HTML можно перенести в авторскую пометку.");
    if (!("tagName" in node)) return;
    validateElement(node, node.sourceCodeLocation?.startLine ?? 1);
    node.childNodes.forEach(walk);
  }
  fragment.childNodes.forEach(walk);
  const template = document.createElement("template");
  template.innerHTML = html;
  if (previousNotes)
    for (const mark of template.content.querySelectorAll<HTMLElement>("[data-qm-gap],[data-qm-draft]")) {
      const id = (mark.dataset.qmGap ?? mark.dataset.qmDraft)!;
      if (!mark.hasAttribute("data-qm-note") && previousNotes.has(id))
        mark.dataset.qmNote = previousNotes.get(id);
    }
  const doc = ModelParser.fromSchema(schema).parse(template.content);
  doc.check();
  return doc;
}

export function sourceForAuthor(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const mark of template.content.querySelectorAll("[data-qm-note]"))
    mark.removeAttribute("data-qm-note");
  return template.innerHTML;
}

export function serializeChapter(doc: DocNode): string {
  const fragment = fragmentForSerialization(doc.content);
  return Array.from(fragment.children, (child) => child.outerHTML).join("\n");
}

export function fragmentForSerialization(content: DocNode["content"]): DocumentFragment {
  // Images in the portable HTML use archive paths. Only the live node view may load an image.
  const fragment = document.createElement("template").content;
  DOMSerializer.fromSchema(schema).serializeFragment(content, { document: fragment.ownerDocument }, fragment);
  return fragment;
}

export interface AuthorNote {
  id: string;
  kind: "gap" | "draft";
  note: string;
  label: string;
  from: number;
  to: number;
}

export function authorNotes(doc: DocNode): AuthorNote[] {
  const notes = new Map<string, AuthorNote>();
  doc.descendants((node, pos) => {
    if (node.type === schema.nodes.gap) {
      notes.set(node.attrs.id, {
        id: node.attrs.id,
        kind: "gap",
        label: node.attrs.label,
        note: node.attrs.note,
        from: pos,
        to: pos + 1,
      });
    }
    if (node.type === schema.nodes.empty_draft) {
      notes.set(node.attrs.id, {
        id: node.attrs.id,
        kind: "draft",
        label: "",
        note: node.attrs.note,
        from: pos,
        to: pos + 1,
      });
    }
    const mark = schema.marks.draft.isInSet(node.marks);
    if (!mark) return;
    const existing = notes.get(mark.attrs.id);
    if (existing) {
      existing.label += node.textContent;
      existing.to = pos + node.nodeSize;
    } else
      notes.set(mark.attrs.id, {
        id: mark.attrs.id,
        kind: "draft",
        label: node.textContent,
        note: mark.attrs.note,
        from: pos,
        to: pos + node.nodeSize,
      });
  });
  return [...notes.values()];
}

export function cleanFragment(root: ParentNode) {
  for (const tag of root.querySelectorAll<HTMLElement>("[data-qm-gap], [data-qm-draft]")) {
    if (tag.hasAttribute("data-qm-gap"))
      tag.replaceWith(document.createTextNode(tag.textContent === "[]" ? "[…]" : tag.textContent || "[…]"));
    else if (tag.hasAttribute("data-qm-empty")) tag.remove();
    else tag.replaceWith(...tag.childNodes);
  }
}

function clipboardText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
  if (node.nodeName === "BR") return "\n";
  if (node instanceof HTMLImageElement) return node.alt;
  const isBlock = (child: Node) =>
    /^(P|H[1-6]|PRE|UL|OL|LI|TABLE|TR|FIGURE|FIGCAPTION|BLOCKQUOTE|HR)$/.test(child.nodeName);
  let result = "";
  Array.from(node.childNodes).forEach((child, index, siblings) => {
    if (index && (isBlock(child) || isBlock(siblings[index - 1]))) result += "\n";
    else if (index && node.nodeName === "TR") result += "\t";
    result += clipboardText(child);
  });
  return result;
}

export function noteDescription(kind: "gap" | "draft", body: string) {
  return `${kind === "gap" ? "Пропуск" : "Черновик"} — ${body || "без пояснения"}`;
}

export function annotateFragment(root: ParentNode) {
  const elements = Array.from(root.querySelectorAll<HTMLElement>("[data-qm-gap],[data-qm-draft]"));
  const notes = new Map<string, { index: number; line: string; last: HTMLElement }>();
  for (const el of elements) {
    const id = (el.dataset.qmGap ?? el.dataset.qmDraft)!;
    const previous = notes.get(id);
    if (previous) {
      previous.last = el;
      continue;
    }
    const index = notes.size + 1;
    notes.set(id, {
      index,
      last: el,
      line: `[${index}] ${noteDescription(el.hasAttribute("data-qm-gap") ? "gap" : "draft", el.dataset.qmNote ?? "")}`,
    });
  }
  for (const el of elements) {
    const note = notes.get((el.dataset.qmGap ?? el.dataset.qmDraft)!)!;
    const content =
      el.hasAttribute("data-qm-gap") && el.textContent === "[]" ? [] : Array.from(el.childNodes);
    if (note.last === el) content.push(el.ownerDocument.createTextNode(`[${note.index}]`));
    el.replaceWith(...content);
  }
  return [...notes.values()].map((n) => n.line);
}

export function cloneForClipboard(root: DocumentFragment | HTMLElement, clean = false) {
  const wrapper = root.ownerDocument.createElement("div");
  wrapper.append(root);
  if (clean) cleanFragment(wrapper);
  const html = wrapper.innerHTML;
  const lines = clean ? [] : annotateFragment(wrapper);
  const plain = clipboardText(wrapper) + (lines.length ? "\n\n" + lines.join("\n") : "");
  return { plain, html };
}
