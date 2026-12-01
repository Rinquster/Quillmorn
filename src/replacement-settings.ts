import { punctuationRules, type Preferences, type ReplacementRule } from "./model";
import { button, icon } from "./ui";

export function replacementSettings(host: HTMLElement, prefs: Preferences) {
  function preset(label: string, checked: boolean) {
    const field = document.createElement("label");
    field.className = "form-check";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = checked;
    field.append(toggle, label);
    host.append(field);
    return toggle;
  }
  const quotes = preset('Кавычки "…" и “…” → «…» по контексту', prefs.smartQuotes);
  const presets = punctuationRules.map(({ from, to, label }) => {
    const enabled = prefs.replacements.some((r) => r.from === from && r.to === to && r.enabled);
    return { from, to, toggle: preset(label, enabled) };
  });
  const rows = document.createElement("div");
  function add(rule: ReplacementRule) {
    const row = document.createElement("div");
    row.className = "setting-row";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = rule.enabled;
    toggle.setAttribute("aria-label", "Включить правило");
    const from = document.createElement("input"),
      to = document.createElement("input");
    for (const [field, label, initial] of [
      [from, "Набираемый текст", rule.from],
      [to, "Замена", rule.to],
    ] as const) {
      field.placeholder = label;
      field.setAttribute("aria-label", label);
      field.value = initial;
    }
    const remove = button("", () => row.remove(), "icon");
    remove.append(icon("close"));
    remove.setAttribute("aria-label", "Удалить правило");
    row.append(toggle, from, to, remove);
    rows.append(row);
  }
  for (const rule of prefs.replacements) {
    if (!presets.some((p) => p.from === rule.from && p.to === rule.to)) add(rule);
  }
  host.append(
    rows,
    button("Добавить правило", () => add({ from: "", to: "", enabled: true })),
  );
  return () => {
    const result: ReplacementRule[] = [];
    for (const row of rows.children) {
      const [toggle, from, to] = row.querySelectorAll("input");
      if (!from.value) {
        if (!to.value) continue;
        throw new Error("Укажите текст для замены.");
      }
      if (result.some((r) => r.from === from.value))
        throw new Error("Набираемый текст повторяется в двух правилах.");
      if (presets.some((p) => p.from === from.value && p.to === to.value))
        throw new Error("Такая замена уже есть в списке выше.");
      result.push({ from: from.value, to: to.value, enabled: toggle.checked });
    }
    // On the same trigger an enabled author rule takes precedence over a preset.
    const punctuation = presets.map(({ from, to, toggle }) => ({ from, to, enabled: toggle.checked }));
    return { replacements: [...punctuation, ...result], smartQuotes: quotes.checked };
  };
}
