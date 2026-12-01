import type { Node as DocNode } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import type { Preferences } from "./model";
import { normalizeWord, approvedWords, type BookWord } from "./lexicon";

export interface SpellRequest {
  id: number;
  directory: string;
  words: string[];
}
export interface SpellResult {
  id: number;
  incorrect: string[];
  error?: string;
}

const key = new PluginKey<DecorationSet>("spelling");
export const spellingPlugin = new Plugin<DecorationSet>({
  key,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, previous) => tr.getMeta(key) ?? previous.map(tr.mapping, tr.doc),
  },
  props: { decorations: (state) => key.getState(state) },
});

interface Word {
  word: string;
  from: number;
  to: number;
}
const blockWords = new WeakMap<DocNode, Word[]>();

function wordsInBlock(block: DocNode) {
  const cached = blockWords.get(block);
  if (cached) return cached;
  const words: Word[] = [];
  let text = "",
    start = 0;
  function finish() {
    for (const match of text.matchAll(
      /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’ʼ\u002d\u2010\u2011][\p{L}\p{M}\p{N}]+)*/gu,
    )) {
      if (/\p{N}/u.test(match[0]) || !/[а-яё\p{Script=Latin}]/iu.test(match[0])) continue;
      const word = normalizeWord(match[0]);
      const from = start + match.index;
      words.push({ word, from, to: from + match[0].length });
    }
    text = "";
  }
  block.forEach((child, offset) => {
    if (child.isText && !child.marks.some((m) => m.type.spec.code)) {
      if (!text) start = offset;
      text += child.text;
    } else finish();
  });
  finish();
  blockWords.set(block, words);
  return words;
}

function wordsInChapter(doc: DocNode) {
  const words: Word[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    if (!node.type.spec.code) {
      for (const { word, from, to } of wordsInBlock(node))
        words.push({ word, from: pos + 1 + from, to: pos + 1 + to });
    }
    return false;
  });
  return words;
}

export class Spelling {
  private approved = new Set<string>();
  private worker?: Worker;
  private generation = 0;
  private timer = 0;
  private mode?: Preferences["spellcheck"];
  private lastError = "";
  private readonly directory = new URL("./assets/dictionaries/", document.baseURI).href;

  constructor(
    private view: EditorView,
    private problem: (text: string) => void,
  ) {}

  configure(mode: Preferences["spellcheck"]) {
    if (this.mode === mode && !this.lastError) return;
    this.mode = mode;
    this.worker?.terminate();
    this.worker = undefined;
    this.lastError = "";
    this.refresh(true);
  }

  setDictionary(entries: BookWord[]) {
    this.approved = approvedWords(entries);
    this.refresh(true);
  }

  refresh(clear = false) {
    const id = ++this.generation;
    window.clearTimeout(this.timer);
    if (clear) this.paint([]);
    if (this.mode !== "local") return;
    const doc = this.view.state.doc;
    this.timer = window.setTimeout(() => {
      const words = wordsInChapter(doc).filter(({ word }) => !this.approved.has(word));
      if (!words.length) {
        this.paint([]);
        return;
      }
      try {
        this.worker ??= new Worker(new URL("./spelling.worker.ts", import.meta.url), { type: "module" });
        this.worker.onmessage = ({ data }: MessageEvent<SpellResult>) => {
          if (data.id !== id || this.generation !== id || this.view.state.doc !== doc) return;
          if (this.view.composing) {
            this.refresh();
            return;
          }
          const incorrect = new Set(data.incorrect);
          const marks = words
            .filter(({ word }) => incorrect.has(word))
            .map(({ from, to }) => Decoration.inline(from, to, { class: "spelling-error" }));
          this.paint(marks);
          this.report(data.error ?? "");
        };
        this.worker.onerror = () => {
          this.worker?.terminate();
          this.worker = undefined;
          this.report("Не удалось запустить проверку орфографии. Повторите её в настройках.");
        };
        const job: SpellRequest = {
          id,
          directory: this.directory,
          words: [...new Set(words.map((w) => w.word))],
        };
        this.worker.postMessage(job);
      } catch {
        this.report("Не удалось запустить проверку орфографии. Повторите её в настройках.");
      }
    }, 140);
  }

  private paint(marks: Decoration[]) {
    const { state } = this.view;
    if (!marks.length && key.getState(state) === DecorationSet.empty) return;
    const set = DecorationSet.create(state.doc, marks);
    this.view.dispatch(state.tr.setMeta(key, set).setMeta("addToHistory", false));
  }

  private report(message: string) {
    if (message && message !== this.lastError) this.problem(message);
    this.lastError = message;
  }
}
