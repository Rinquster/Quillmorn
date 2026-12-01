import { bookStyle } from "./book-style";

const layoutCss =
  "body{max-width:48rem;margin:3rem auto;padding:0 1.25rem;line-height:1.6}img{max-width:100%;height:auto;display:block}figure{max-width:100%;margin-block:1.5em}figure[data-align=left]{margin-inline:0 auto}figure[data-align=center]{margin-inline:auto}figure[data-align=right]{margin-inline:auto 0}figcaption{text-align:center}pre{white-space:pre-wrap}table{border-collapse:collapse}td,th{border:1px solid;padding:.4em}";

export function publicationHtml(title: string, content: DocumentFragment, css: string, inline: boolean) {
  const page = document.implementation.createHTMLDocument(title);
  page.documentElement.lang = "ru";
  const meta = page.createElement("meta");
  meta.setAttribute("charset", "utf-8");
  page.head.prepend(meta);
  const widths = new Set(Array.from(content.querySelectorAll("figure"), (fig) => fig.dataset.width || "75"));
  const layout = page.createElement("style");
  layout.dataset.layout = "quillmorn";
  layout.textContent =
    layoutCss + [...widths].map((w) => `figure[data-width="${w}"]{width:${Number(w)}%}`).join("");
  page.head.append(layout);
  if (inline) {
    const style = page.createElement("style");
    style.textContent = bookStyle(css);
    page.head.append(style);
  } else {
    const link = page.createElement("link");
    link.rel = "stylesheet";
    link.setAttribute("href", "book.css");
    page.head.append(link);
  }
  page.body.append(content);
  return "<!doctype html>\n" + page.documentElement.outerHTML;
}
