import { fontChoices } from "./model";
import { byId, icon, input } from "./ui";

export function fontField(label: string, id: string) {
  return `<div class="field font-field">
    <label for="${id}" id="${id}-label">${label}</label>
    <div class="font-control">
      <input id="${id}" type="text" role="combobox" aria-expanded="false" aria-haspopup="listbox"
        aria-controls="${id}-options" aria-autocomplete="none" aria-describedby="font-help" required autocomplete="off" spellcheck="false">
      <button type="button" class="icon" aria-label="Выбрать шрифт" aria-controls="${id}-options" tabindex="-1"></button>
    </div>
    <ul id="${id}-options" role="listbox" aria-labelledby="${id}-label" hidden></ul>
  </div>`;
}

export function initFontPicker(id: string, current: string) {
  const control = input(id);
  const host = control.closest<HTMLElement>(".font-field")!;
  const toggle = host.querySelector("button")!;
  const list = byId(id + "-options");
  let active = -1;
  control.value = current;
  toggle.append(icon("chevron"));
  const options = fontChoices.map((name, i) => {
    const option = document.createElement("li");
    option.id = id + "-option-" + i;
    option.setAttribute("role", "option");
    option.textContent = name;
    option.onmousedown = (e) => e.preventDefault();
    option.onclick = () => choose(i);
    list.append(option);
    return option;
  });
  function highlight(i: number) {
    active = i;
    options.forEach((option, n) => option.setAttribute("aria-selected", String(n === i)));
    if (i < 0) control.removeAttribute("aria-activedescendant");
    else control.setAttribute("aria-activedescendant", options[i].id);
  }
  function open() {
    list.hidden = false;
    control.setAttribute("aria-expanded", "true");
    highlight(fontChoices.findIndex((font) => font === control.value));
  }
  function close() {
    list.hidden = true;
    control.setAttribute("aria-expanded", "false");
    highlight(-1);
  }
  function choose(i: number) {
    control.value = fontChoices[i];
    control.focus({ preventScroll: true });
    close();
  }
  toggle.onmousedown = (e) => e.preventDefault();
  toggle.onclick = () => {
    control.focus({ preventScroll: true });
    if (list.hidden) open();
    else close();
  };
  control.onclick = open;
  control.oninput = () => {
    if (!list.hidden) highlight(-1);
  };
  control.onblur = close;
  control.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      if (list.hidden) open();
      const n = options.length;
      highlight(active < 0 ? (step > 0 ? 0 : n - 1) : (active + step + n) % n);
      options[active].scrollIntoView({ block: "nearest" });
    } else if (!list.hidden && (e.key === "Escape" || e.key === "Enter")) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Enter" && active >= 0) choose(active);
      else close();
    } else if (e.key === "Tab") close();
  };
}
