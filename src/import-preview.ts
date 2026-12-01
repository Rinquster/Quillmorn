import { button, byId, openDialog, dialogError } from "./ui";
import { inspectImport, type ImportPreview } from "./archive";
import { describeError, type Book } from "./model";

export function previewDialog(stage: ImportPreview, accept: (book: Book) => Promise<void>) {
  const paths = stage.pages.map((p) => p.path);
  openDialog(
    "Предпросмотр импорта",
    '<ol id="import-order" class="import-order"></ol><div id="import-extra"></div><details><summary>Исходный HTML</summary><select id="import-original-file" aria-label="Исходный файл"></select><pre id="import-original" class="original"></pre></details>',
    async () => accept(await stage.open(paths)),
    "Принять и открыть",
    true,
  );
  const list = byId("import-order");
  const source = byId<HTMLSelectElement>("import-original-file");
  for (const p of stage.pages) source.add(new Option(p.path, p.path));
  const showOriginal = () => {
    byId("import-original").textContent = stage.pages.find((p) => p.path === source.value)?.original ?? "";
  };
  source.onchange = showOriginal;
  showOriginal();
  function draw() {
    list.replaceChildren();
    paths.forEach((path, index) => {
      const p = stage.pages.find((p) => p.path === path)!;
      const li = document.createElement("li"),
        name = document.createElement("strong");
      name.textContent = path;
      li.append(name);
      for (const [step, label] of [
        [-1, "Выше"],
        [1, "Ниже"],
      ] as const) {
        const move = button(
          label,
          () => {
            paths.splice(index, 1);
            paths.splice(index + step, 0, path);
            draw();
          },
          "text-button",
        );
        move.disabled = index + step < 0 || index + step >= paths.length;
        li.append(move);
      }
      for (const notice of [...p.errors, ...p.notices]) {
        const line = document.createElement("div");
        line.textContent = notice;
        li.append(line);
      }
      list.append(li);
    });
  }
  draw();
  const extra = document.createElement("input");
  extra.type = "file";
  extra.multiple = true;
  extra.id = "import-add-files";
  extra.hidden = true;
  byId("import-extra").append(
    extra,
    button("Добавить файлы", () => extra.click()),
  );
  byId<HTMLButtonElement>("dialog-submit").disabled = stage.pages.some((p) => p.errors.length > 0);
  extra.onchange = async () => {
    const submit = byId<HTMLButtonElement>("dialog-submit");
    const disabled = submit.disabled;
    submit.disabled = true;
    const current = () => extra.isConnected && byId<HTMLDialogElement>("dialog").open;
    try {
      const updated = await inspectImport([...(extra.files ?? [])], stage, paths);
      if (!current()) return;
      if ("pages" in updated) previewDialog(updated, accept);
      else dialogError("Добавьте ресурсы текущего произведения.");
    } catch (e) {
      if (current()) dialogError(describeError(e));
    } finally {
      if (current()) submit.disabled = disabled;
    }
  };
}
