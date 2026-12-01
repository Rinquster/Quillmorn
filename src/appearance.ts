import type { Palette, Preferences } from "./model";
import { fontField, initFontPicker } from "./font-picker";
import { luminance, palettePicker, rgbOf } from "./palette-picker";
import { byId, button, field, input, select, value } from "./ui";

const defaultColors = { dark: ["#13181c", "#e7eae8"], light: ["#edf0ed", "#24302a"] };
function sourceColors(palette: Palette) {
  const ink = rgbOf(palette.text);
  // The custom paper surface mixes 6% of the author's ink into the background.
  const paper = luminance(rgbOf(palette.background).map((n, i) => Math.round(n * 0.94 + ink[i] * 0.06)));

  function choose(tones: string[], neighbors: number[][], minDistance: number) {
    let best = "#000000";
    let bestDistance = -1;
    for (const hex of [...tones, "#000000", "#ffffff"]) {
      const rgb = rgbOf(hex);
      const light = luminance(rgb);
      if ((Math.max(light, paper) + 0.05) / (Math.min(light, paper) + 0.05) < 4.5) continue;
      const distance = Math.min(
        ...neighbors.map((other) => Math.hypot(...rgb.map((n, i) => n - other[i]))),
      );
      if (distance >= minDistance) return hex;
      if (distance > bestDistance) {
        bestDistance = distance;
        best = hex;
      }
    }
    return best;
  }

  const tag = choose(
    ["#42a5ff", "#0057ba", "#ff81bd", "#a01966", "#b4e1ff", "#12244e", "#fff1f6", "#290923"],
    [ink], 105,
  );
  const delimiter = choose(
    ["#8996a3", "#626e7a", "#b4bcc4", "#404b57", "#dde3e8", "#1f2933"],
    [ink, rgbOf(tag)], 60,
  );
  return { tag, delimiter };
}
function fontStack(name: string, fallback: string) {
  const generic =
    name === "IBM Plex Serif"
      ? "serif"
      : name === "Inter"
        ? "sans-serif"
        : name === "Source Code Pro"
          ? "monospace"
          : fallback;
  return `"${CSS.escape(name)}", ${generic}`;
}
export function applyAppearance(prefs: Preferences) {
  const root = document.documentElement;
  const palette = prefs.palettes.find((p) => p.id === prefs.paletteId);
  const syntax = palette && sourceColors(palette);
  root.dataset.theme = palette?.mode ?? prefs.theme;
  root.toggleAttribute("data-custom-palette", !!palette);
  for (const [name, color] of [
    ["--custom-bg", palette?.background],
    ["--custom-ink", palette?.text],
    ["--syntax-tag", syntax?.tag],
    ["--syntax-delimiter", syntax?.delimiter],
  ] as const) {
    if (color) root.style.setProperty(name, color);
    else root.style.removeProperty(name);
  }
  for (const [name, val] of [
    ["--write-size", prefs.fontSize + "px"],
    ["--source-size", prefs.sourceSize + "px"],
    ["--write-font", fontStack(prefs.font, '"IBM Plex Serif", serif')],
    ["--source-font", fontStack(prefs.sourceFont, '"Source Code Pro", monospace')],
    ["--text-width", prefs.textWidth + "px"],
    ["--line-height", String(prefs.lineHeight)],
  ])
    root.style.setProperty(name, val);
}
export function appearanceFields() {
  return (
    '<section class="theme-settings"><div class="field theme-select"><div class="theme-heading"><label for="theme">Тема</label><div id="palette-actions"></div></div><select id="theme"></select></div><div id="palette-editor"></div></section>' +
    fontField("Шрифт рукописи", "font") +
    '<small id="font-help" class="muted">Можно ввести название шрифта, установленного на этом устройстве.</small>' +
    field("Кегль рукописи, px", "font-size", "number") +
    "<details><summary>Колонка и шрифт HTML</summary>" +
    fontField("Шрифт HTML", "source-font") +
    field("Кегль HTML, px", "source-size", "number") +
    field("Ширина колонки, px", "text-width", "number") +
    field("Межстрочный интервал рукописи", "line-height", "number") +
    "</details>"
  );
}
export function appearanceSettings(prefs: Preferences) {
  let palettes = structuredClone(prefs.palettes);
  const theme = byId<HTMLSelectElement>("theme"),
    host = byId("palette-editor");
  const mode = (): Palette["mode"] =>
    theme.value === "light" ? "light" : theme.value === "dark" ? "dark" : (selected()?.mode ?? prefs.theme);
  const selected = () => palettes.find((p) => p.id === theme.value);
  const drawOptions = (id: string) => {
    theme.replaceChildren(new Option("Тёмная", "dark"), new Option("Светлая", "light"));
    for (const p of palettes)
      theme.add(new Option(p.name + " · " + (p.mode === "dark" ? "тёмная" : "светлая"), p.id));
    theme.value = id;
  };
  const remove = button(
    "Удалить тему",
    () => {
      const p = selected();
      if (p) {
        palettes = palettes.filter((x) => x !== p);
        drawOptions(p.mode);
        draw();
        theme.focus();
      }
    },
    "text-button danger-action",
  );
  const create = button(
    "Создать тему",
    () => {
      const parent = selected(),
        category = mode();
      const [background, text] = defaultColors[category];
      const p: Palette = {
        id: crypto.randomUUID(),
        name: "Моя тема",
        mode: category,
        background: parent?.background ?? background,
        text: parent?.text ?? text,
      };
      palettes.push(p);
      drawOptions(p.id);
      draw();
      input("palette-name").select();
    },
    "text-button",
  );
  byId("palette-actions").append(create, remove);
  function draw() {
    host.replaceChildren();
    const p = selected();
    remove.hidden = !p;
    if (!p) return;
    host.innerHTML =
      field("Название темы", "palette-name") +
      select("Тип темы", "palette-mode", [
        ["dark", "Тёмная"],
        ["light", "Светлая"],
      ]) +
      '<div id="palette-colors"></div><p id="palette-sample">Строка рукописи</p>';
    input("palette-name").value = p.name;
    input("palette-mode").value = p.mode;
    const sample = byId("palette-sample");
    const preview = () => {
      sample.style.backgroundColor = p.background;
      sample.style.color = p.text;
    };
    palettePicker(byId("palette-colors"), p, preview);
    preview();
    const update = () => {
      p.name = value("palette-name").trim();
      p.mode = value("palette-mode") === "light" ? "light" : "dark";
      theme.selectedOptions[0].textContent =
        (p.name || "Моя тема") + " · " + (p.mode === "dark" ? "тёмная" : "светлая");
    };
    for (const id of ["palette-name", "palette-mode"]) input(id).oninput = update;
    update();
  }
  drawOptions(prefs.paletteId || prefs.theme);
  draw();
  theme.onchange = draw;
  initFontPicker("font", prefs.font);
  initFontPicker("source-font", prefs.sourceFont);
  for (const [id, n, min, max, step] of [
    ["font-size", prefs.fontSize, 14, 32, 1],
    ["source-size", prefs.sourceSize, 12, 40, 1],
    ["text-width", prefs.textWidth, 360, 1600, 1],
    ["line-height", prefs.lineHeight, 1, 3, 0.01],
  ] as const) {
    const control = input(id);
    control.value = String(n);
    control.min = String(min);
    control.max = String(max);
    control.step = String(step);
    control.required = true;
  }
  return () => {
    if (palettes.some((p) => !p.name)) throw new Error("Введите название каждой темы.");
    const font = value("font").trim(),
      sourceFont = value("source-font").trim();
    if (!font || !sourceFont) throw new Error("Введите название шрифта.");
    return {
      palettes,
      paletteId: selected()?.id ?? "",
      theme: mode(),
      font,
      sourceFont,
      fontSize: Number(value("font-size")),
      sourceSize: Number(value("source-size")),
      textWidth: Number(value("text-width")),
      lineHeight: Number(value("line-height")),
    };
  };
}
