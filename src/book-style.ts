import postcss from "postcss";

const tags = new Set(
  "p h1 h2 h3 h4 h5 h6 blockquote pre code strong em u sub sup a ul ol li figure figcaption img table td th hr".split(
    " ",
  ),
);
const properties = new Set(
  (
    "color background-color font-family font-size font-style font-weight line-height " +
    "text-align text-indent text-decoration text-transform letter-spacing word-spacing white-space " +
    "margin margin-top margin-bottom margin-left margin-right margin-block margin-inline " +
    "padding padding-top padding-bottom padding-left padding-right padding-block padding-inline " +
    "border border-color border-style border-width border-left border-radius max-width list-style-type"
  ).split(" "),
);

export function bookStyle(source: string, scope = ""): string {
  const root = postcss.parse(source, { from: undefined });
  for (const rule of root.nodes) {
    if (rule.type === "comment") {
      rule.remove();
      continue;
    }
    const fail = (why: string): never => {
      throw new Error(`Строка ${rule.source?.start?.line ?? 1}. ${why}`);
    };
    if (rule.type !== "rule") throw new Error("В CSS произведения поддерживаются правила по имени тега.");
    if (!tags.has(rule.selector)) fail(`Укажите одно имя тега вместо «${rule.selector}».`);
    for (const item of rule.nodes) {
      if (item.type === "comment") {
        item.remove();
        continue;
      }
      if (item.type !== "decl") fail("Ожидается свойство оформления.");
      else {
        if (!properties.has(item.prop.toLowerCase())) fail(`Свойство «${item.prop}» не поддерживается.`);
        if (/[\\<>@{}]|url\s*\(|image-set\s*\(/i.test(item.value))
          fail("Укажите значение оформления без ссылок на ресурсы.");
      }
    }
    if (scope) rule.selector = `${scope} ${rule.selector}`;
  }
  return root.toString();
}
