import { chapterAttributes, voidTags } from "./content";

type Angle = "<" | ">";
type Color = "tag" | "delimiter" | "attribute" | "value" | "comment" | "entity" | "text";
type Token = { color: Color; text: string; missing?: Angle };
type Tag = { from: number; to: number; name: string; closing: boolean; single: boolean };
type DamagedTag = Tag & { missing: Angle };

// A literal '>' is legal prose. Remember a bracket removed from a known tag, even
// when the result could also be read as text (for example, 'a>b' or 'wordem>').
function deletedBrackets(before: string, after: string, tags: Tag[], damaged: DamagedTag[]) {
  if (!damaged.length && before.length !== after.length + 1) return [];
  let start = 0,
    oldEnd = before.length,
    newEnd = after.length;
  while (start < oldEnd && start < newEnd && before[start] === after[start]) start++;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const delta = newEnd - oldEnd;
  const kept: DamagedTag[] = [];
  for (const tag of damaged) {
    const gap = tag.missing === "<" ? tag.from : tag.to;
    // At the gap the author may have completed the tag in a different way, e.g.
    // by typing an attribute and then '>'. Read its current syntax again.
    if ((start < tag.to && oldEnd > tag.from) || (start <= gap && oldEnd >= gap)) continue;
    const shift = oldEnd <= tag.from ? delta : 0;
    kept.push({ ...tag, from: tag.from + shift, to: tag.to + shift });
  }
  const char = before[start];
  if (newEnd === start && oldEnd === start + 1 && (char === "<" || char === ">")) {
    const tag = tags.find((t) => (char === "<" ? t.from === start : t.to - 1 === start));
    if (tag) kept.push({ ...tag, to: tag.to - 1, missing: char });
  }
  return kept
    .filter((t) => (t.missing === "<" ? after[t.from - 1] !== "<" : after[t.to] !== ">"))
    .sort((a, b) => a.from - b.from);
}

const tagNames = Object.keys(chapterAttributes).join("|");
const markupStart =
  /<!--|<!\[CDATA\[|<!doctype\b|<\/?([a-z][^\t\n\f\r "'<>=/]*)|&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);|<\/?/;
const bareTag = `(/(?:${tagNames})(?=\\s*>)|(?:${tagNames})(?=>)|(?<![\\w:.-])(?:${tagNames})(?=/>|\\s+[a-z_:][\\w:.-]*\\s*=))`;
const markup = new RegExp(markupStart.source + "|" + bareTag, "gi");

function tokenize(source: string, tracked: DamagedTag[]) {
  const tokens: Token[] = [];
  const tags: Tag[] = [],
    damaged: DamagedTag[] = [];
  const scopes: { name: string; candidates?: Map<string, { token: Token; at: number }> }[] = [{ name: "" }];
  let firstIssue: { at: number; missing: Angle } | undefined;
  let written = 0;
  function color(from: number, to: number, kind: Color) {
    if (written < from) tokens.push({ color: "text", text: source.slice(written, from) });
    const token: Token = { color: kind, text: source.slice(from, to) };
    tokens.push(token);
    written = to;
    return token;
  }
  function warn(token: Token, at: number, missing: Angle) {
    token.missing = missing;
    if (!firstIssue || at < firstIssue.at) firstIssue = { at, missing };
  }
  function finishTag({ name, closing, single }: Tag) {
    if (!closing) {
      if (!single) scopes.push({ name });
      return;
    }
    const scope = scopes.at(-1)!;
    if (scope.name === name) scopes.pop();
    else {
      const candidate = scope.candidates?.get(name);
      if (candidate) {
        warn(candidate.token, candidate.at, "<");
        scope.candidates!.delete(name);
      }
    }
  }

  // Match a whole value after '='. A quoted value can contain '>' or continue to the end of a draft.
  const field =
    /[\t\n\f\r ]+|(\/?>)|=[\t\n\f\r ]*("[^"]*"?|'[^']*'?|[^\t\n\f\r <>]+)?|([^\t\n\f\r "'<>=/]+)|./sy;
  let cursor = 0,
    hintIndex = 0;
  while (cursor < source.length) {
    markup.lastIndex = cursor;
    const match = markup.exec(source);
    while (hintIndex < tracked.length && tracked[hintIndex].from < cursor) hintIndex++;
    const hint = tracked[hintIndex];
    if (hint && hint.from <= (match?.index ?? source.length)) {
      warn(color(hint.from, hint.to, "tag"), hint.missing === ">" ? hint.to : hint.from, hint.missing);
      finishTag(hint);
      damaged.push(hint);
      cursor = hint.to;
      hintIndex++;
      continue;
    }
    if (!match) break;
    const [opening, intactName, bare] = match;
    cursor = markup.lastIndex;
    if (opening[0] === "&") {
      color(match.index, cursor, "entity");
      continue;
    }
    if (opening.startsWith("<!")) {
      if (opening.toLowerCase() === "<!doctype") {
        const declaration = /(?:[^>"']|"[^"]*"?|'[^']*'?)*>?/y;
        declaration.lastIndex = cursor;
        declaration.exec(source);
        cursor = declaration.lastIndex;
      } else {
        const terminator = opening === "<!--" ? "-->" : "]]>";
        const close = source.indexOf(terminator, cursor);
        cursor = close < 0 ? source.length : close + terminator.length;
      }
      color(match.index, cursor, "comment");
      continue;
    }
    if (!intactName && !bare) {
      if (source[cursor] === ">") color(match.index, ++cursor, "delimiter");
      else if (opening === "</" || cursor === source.length || source[cursor] === "<")
        warn(color(match.index, cursor, "delimiter"), match.index, ">");
      continue;
    }
    const closing = opening.startsWith("</") || opening.startsWith("/");
    const spelling = intactName ?? bare.replace(/^\//, "");
    const name = spelling.toLowerCase();
    const attachedToWord = bare && match.index > 0 && /[\w:.-]/.test(source[match.index - 1]);
    if (bare && !closing && source[cursor] === ">" && (!voidTags.has(name) || attachedToWord)) {
      // On reopening a draft, distinguish 'p>Текст</p>' from a comparison such as 'a>b'.
      const token = color(match.index, ++cursor, "text");
      if (!attachedToWord && (cursor === source.length || source[cursor] === "\n"))
        warn(token, match.index, "<");
      else {
        const scope = scopes.at(-1)!;
        (scope.candidates ??= new Map()).set(name, { token, at: match.index });
      }
      continue;
    }
    const nameStart = cursor - spelling.length;
    const left = nameStart > match.index ? color(match.index, nameStart, "delimiter") : undefined;
    const label = color(nameStart, cursor, "tag");
    field.lastIndex = cursor;
    let end: Token | undefined;
    while (field.lastIndex < source.length && source[field.lastIndex] !== "<") {
      const part = field.exec(source)!;
      const [, endTag, value, attribute] = part;
      if (endTag) {
        end = color(part.index, field.lastIndex, "delimiter");
        const tag = {
          from: match.index,
          to: field.lastIndex,
          name,
          closing,
          single: voidTags.has(name) || endTag === "/>",
        };
        if (!bare) tags.push(tag);
        finishTag(tag);
        if (!closing && /^(script|style|textarea|title)$/i.test(name)) {
          const closing = new RegExp("</" + name + "(?=[\\t\\n\\f\\r />]|$)", "ig");
          closing.lastIndex = field.lastIndex;
          field.lastIndex = closing.exec(source)?.index ?? source.length;
        }
        break;
      }
      if (attribute) color(part.index, field.lastIndex, "attribute");
      if (value) color(field.lastIndex - value.length, field.lastIndex, "value");
    }
    cursor = field.lastIndex;
    if (bare) {
      warn(label, match.index, "<");
      if (end) end.missing = "<";
    } else if (!end) {
      warn(left!, match.index, ">");
      label.missing = ">";
    }
  }
  if (written < source.length) tokens.push({ color: "text", text: source.slice(written) });
  return { tokens, tags, damaged, firstIssue };
}

export class HtmlSourceMirror {
  private tokens: Token[] = [];
  private tags: Tag[] = [];
  private damaged: DamagedTag[] = [];
  private source = "";
  constructor(
    private element: HTMLElement,
    private status: HTMLElement,
  ) {}

  render(source: string, reason: "open" | "input" = "open") {
    const tracked = reason === "input" ? deletedBrackets(this.source, source, this.tags, this.damaged) : [];
    const { tokens: next, tags, damaged, firstIssue } = tokenize(source, tracked);
    this.tags = tags;
    this.damaged = damaged;
    this.source = source;
    const message = firstIssue
      ? `Строка ${source.slice(0, firstIssue.at).split("\n").length} · ожидается «${firstIssue.missing}»`
      : "";
    if (this.status.textContent !== message) this.status.textContent = message;
    const old = this.tokens;
    const same = (a: Token, b: Token) => a.color === b.color && a.text === b.text && a.missing === b.missing;
    let first = 0,
      oldEnd = old.length,
      newEnd = next.length;
    while (first < oldEnd && first < newEnd && same(old[first], next[first])) first++;
    while (oldEnd > first && newEnd > first && same(old[oldEnd - 1], next[newEnd - 1])) {
      oldEnd--;
      newEnd--;
    }
    if (oldEnd === first && newEnd === first) return;

    // Keep the unchanged ends of a long chapter in the DOM while the author types.
    const fragment = document.createDocumentFragment();
    for (let i = first; i < newEnd; i++) {
      const { color, text, missing } = next[i];
      if (color === "text" && !missing) fragment.append(text);
      else {
        const span = document.createElement("span");
        span.className = "syntax-" + color;
        if (missing) span.dataset.missing = missing;
        span.textContent = text;
        fragment.append(span);
      }
    }
    const range = document.createRange();
    range.setStart(this.element, first);
    range.setEnd(this.element, oldEnd);
    range.deleteContents();
    this.element.insertBefore(fragment, this.element.childNodes[first] ?? null);
    this.tokens = next;
  }
}
