export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function icon(name: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "icon-glyph");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 24 24");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", `./assets/solar.svg#${name}`);
  svg.append(use);
  return svg;
}

export function iconsIn(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>("[data-icon]")) el.replaceWith(icon(el.dataset.icon!));
}

export function button(text: string, handler: () => void, className = "button secondary"): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = text;
  btn.className = className;
  btn.addEventListener("click", handler);
  return btn;
}

const dialog = byId<HTMLDialogElement>("dialog");
const form = byId<HTMLFormElement>("dialog-form");
let submit: (() => void | Promise<void>) | undefined;

export function openDialog(
  title: string,
  markup: string,
  apply?: () => void | Promise<void>,
  label = "Готово",
  wide = false,
) {
  submit = apply;
  byId("dialog-title").textContent = title;
  byId("dialog-body").innerHTML = markup; // Callers supply fixed UI templates and set user values via DOM properties.
  byId("dialog-foot").hidden = !apply;
  byId("dialog-secondary").replaceChildren();
  byId("dialog-submit").textContent = label;
  byId<HTMLButtonElement>("dialog-submit").disabled = false;
  byId("dialog-error").hidden = true;
  dialog.classList.toggle("wide", wide);
  if (!dialog.open) dialog.showModal();
  const field = byId("dialog-body").querySelector<HTMLElement>("input,textarea,select,button");
  field?.focus();
}
export function closeDialog() {
  dialog.close();
}
export function dialogError(message: string) {
  const box = byId("dialog-error");
  box.textContent = message;
  box.hidden = false;
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!submit) return;
  const btn = byId<HTMLButtonElement>("dialog-submit");
  btn.disabled = true;
  try {
    await submit();
    closeDialog();
  } catch (error) {
    dialogError(error instanceof Error ? error.message : String(error));
  } finally {
    btn.disabled = false;
  }
});
dialog.addEventListener("click", (event) => {
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
    closeDialog();
});

export const field = (label: string, id: string, type = "text") =>
  `<label class="field">${label}<input type="${type}" id="${id}"></label>`;
export const area = (label: string, id: string, extra = "") =>
  `<label class="field">${label}<textarea id="${id}" ${extra}></textarea></label>`;
export const select = (label: string, id: string, options: string[][]) =>
  `<label class="field">${label}<select id="${id}">${options.map(([value, name]) => `<option value="${value}">${name}</option>`).join("")}</select></label>`;
export const input = (id: string) => byId<HTMLInputElement>(id);
export const value = (id: string) => input(id).value;
export function flash(message: string) {
  const target = byId("toast");
  target.textContent = message;
  target.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    target.hidden = true;
  }, 3300);
}
let timer = 0;
export function wordForm(n: number, forms: [string, string, string]) {
  const ten = n % 10,
    hundred = n % 100;
  return forms[hundred >= 11 && hundred <= 14 ? 2 : ten === 1 ? 0 : ten >= 2 && ten <= 4 ? 1 : 2];
}
