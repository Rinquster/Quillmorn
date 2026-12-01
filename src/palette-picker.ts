import type { Palette } from "./model";
import { button } from "./ui";

const fields = [
  { label: "Фон", key: "background", id: "palette-bg" },
  { label: "Текст", key: "text", id: "palette-ink" },
] as const;
const channels = ["Красный", "Зелёный", "Синий"];
const hexOf = (rgb: number[]) => "#" + rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
export const rgbOf = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

export function luminance(rgb: number[]) {
  const [r, g, b] = rgb.map((n) => {
    const c = n / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function paint(swatch: HTMLButtonElement, hex: string) {
  swatch.style.backgroundColor = hex;
  swatch.style.color = luminance(rgbOf(hex)) > 0.179 ? "#000" : "#fff";
  swatch.textContent = hex.toUpperCase();
}

export function palettePicker(host: HTMLElement, palette: Palette, preview: () => void) {
  const pair = document.createElement("div");
  pair.className = "palette-pair";
  const panel = document.createElement("fieldset");
  panel.id = "palette-picker";
  const legend = document.createElement("legend");
  const hexLabel = document.createElement("label");
  hexLabel.className = "field";
  const code = document.createElement("input");
  code.type = "text";
  code.id = "palette-hex";
  code.spellcheck = false;
  code.autocomplete = "off";
  code.required = true;
  code.pattern = "#?([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})";
  code.title = "Три или шесть шестнадцатеричных цифр";
  hexLabel.append("HEX", code);
  panel.append(legend);
  let active = -1;
  const sliders = channels.map((name, i) => {
    const row = document.createElement("label");
    row.className = "color-channel";
    const range = document.createElement("input");
    range.type = "range";
    range.max = "255";
    range.setAttribute("aria-label", name);
    const number = document.createElement("span");
    number.setAttribute("aria-hidden", "true");
    row.append(name, range, number);
    panel.append(row);
    range.oninput = () => {
      const rgb = rgbOf(palette[fields[active].key]);
      rgb[i] = range.valueAsNumber;
      change(hexOf(rgb), true);
    };
    return { range, number };
  });
  const swatches = fields.map((field, i) => {
    const caption = document.createElement("span");
    caption.textContent = field.label;
    caption.id = "palette-label-" + i;
    const swatch = button("", () => (active === i ? close() : open(i)), "palette-swatch");
    swatch.id = field.id;
    swatch.setAttribute("aria-labelledby", caption.id + " " + swatch.id);
    swatch.setAttribute("aria-expanded", "false");
    swatch.setAttribute("aria-controls", panel.id);
    paint(swatch, palette[field.key]);
    const item = document.createElement("div");
    item.append(caption, swatch);
    pair.append(item);
    return swatch;
  });
  function sync(hex: string, writeCode: boolean) {
    if (writeCode) code.value = hex.toUpperCase();
    const rgb = rgbOf(hex);
    sliders.forEach(({ range, number }, i) => {
      range.value = number.textContent = String(rgb[i]);
      const low = [...rgb],
        high = [...rgb];
      low[i] = 0;
      high[i] = 255;
      range.style.setProperty("--channel-low", hexOf(low));
      range.style.setProperty("--channel-high", hexOf(high));
    });
  }
  function change(hex: string, writeCode: boolean) {
    palette[fields[active].key] = hex;
    paint(swatches[active], hex);
    sync(hex, writeCode);
    preview();
  }
  function open(i: number) {
    if (active >= 0) swatches[active].setAttribute("aria-expanded", "false");
    active = i;
    panel.hidden = panel.disabled = false;
    legend.textContent = fields[i].label;
    swatches[i].setAttribute("aria-expanded", "true");
    sync(palette[fields[i].key], true);
    sliders[0].range.focus();
  }
  function close() {
    if (active >= 0) {
      swatches[active].setAttribute("aria-expanded", "false");
      swatches[active].focus();
    }
    active = -1;
    panel.hidden = panel.disabled = true;
  }
  code.oninput = () => {
    if (!code.validity.valid) return;
    const digits = code.value.replace(/^#/, "").toLowerCase();
    change("#" + (digits.length === 3 ? [...digits].map((c) => c + c).join("") : digits), false);
  };
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || (e.key === "Enter" && e.target === code)) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" || code.reportValidity()) close();
    }
  });
  panel.append(hexLabel);
  close();
  host.append(pair, panel);
}
