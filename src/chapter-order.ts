// The drop position is the chapter that will follow the moved chapter, or the end of the list.
export function chapterOrdering(nav: HTMLElement, move: (id: string, before: string | null) => void) {
  const rows = () => Array.from(nav.querySelectorAll<HTMLElement>(".chapter-row"));
  let dragged: HTMLElement | null = null;
  let indicator: HTMLElement | null = null;
  let touch: { id: number; row: HTMLElement; x: number; y: number } | null = null;
  let pointerX = 0,
    pointerY = 0,
    frame = 0;

  function clearIndicator() {
    indicator?.removeAttribute("data-drop");
    indicator = null;
  }
  function reset() {
    cancelAnimationFrame(frame);
    clearIndicator();
    dragged?.classList.remove("dragging");
    dragged = null;
    touch = null;
  }
  function start(row: HTMLElement) {
    dragged = row;
    row.classList.add("dragging");
  }
  function position(y: number) {
    const siblings = rows().filter((row) => row !== dragged);
    const next = siblings.find((row) => {
      const rect = row.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    const target = next ?? siblings.at(-1) ?? null;
    if (indicator !== target) {
      clearIndicator();
      indicator = target;
    }
    const side = next ? "before" : "after";
    if (indicator && indicator.dataset.drop !== side) indicator.dataset.drop = side;
    return next?.dataset.chapterId ?? null;
  }
  function drop(y: number) {
    const id = dragged?.dataset.chapterId;
    const before = position(y);
    reset();
    if (id) move(id, before);
  }
  nav.addEventListener("dragstart", (e) => {
    const row = e.target instanceof Element && e.target.closest<HTMLElement>(".chapter-row");
    if (!row || !row.draggable || !e.dataTransfer || touch) {
      e.preventDefault();
      return;
    }
    start(row);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-quillmorn-chapter", row.dataset.chapterId!);
  });
  nav.addEventListener("dragover", (e) => {
    if (!dragged || touch) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    position(e.clientY);
  });
  nav.addEventListener("dragleave", (e) => {
    if (!(e.relatedTarget instanceof Node) || !nav.contains(e.relatedTarget)) clearIndicator();
  });
  nav.addEventListener("drop", (e) => {
    if (!dragged || touch) return;
    e.preventDefault();
    drop(e.clientY);
  });
  nav.addEventListener("dragend", reset);
  nav.addEventListener("keydown", (e) => {
    const link = e.target instanceof Element && e.target.closest<HTMLButtonElement>(".chapter-link");
    if (!link || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const chapters = rows();
    const i = chapters.indexOf(link.closest(".chapter-row")!);
    const up = e.key === "ArrowUp";
    if (up ? i === 0 : i === chapters.length - 1) return;
    const id = chapters[i].dataset.chapterId!;
    move(id, chapters[up ? i - 1 : i + 2]?.dataset.chapterId ?? null);
    rows()
      .find((row) => row.dataset.chapterId === id)
      ?.querySelector("button")
      ?.focus();
  });

  function inside() {
    const r = nav.getBoundingClientRect();
    return pointerX >= r.left && pointerX <= r.right && pointerY >= r.top && pointerY <= r.bottom;
  }
  function touchScroll() {
    if (!touch || !dragged) return;
    if (inside()) {
      const r = nav.getBoundingClientRect();
      const edge = Math.min(28, r.height / 3);
      const step = Math.max(0, pointerY - r.bottom + edge) - Math.max(0, r.top + edge - pointerY);
      const previous = nav.scrollTop;
      if (step) nav.scrollTop += step / 3;
      position(pointerY);
      if (nav.scrollTop !== previous) frame = requestAnimationFrame(touchScroll);
    } else clearIndicator();
  }
  nav.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || !e.isPrimary || !(e.target instanceof Element)) return;
    const row = e.target.closest(".chapter-grip")?.closest<HTMLElement>(".chapter-row");
    if (!row?.draggable) return;
    touch = { id: e.pointerId, row, x: e.clientX, y: e.clientY };
  });
  nav.addEventListener("pointermove", (e) => {
    if (!touch || touch.id !== e.pointerId) return;
    pointerX = e.clientX;
    pointerY = e.clientY;
    if (!dragged) {
      if (Math.hypot(pointerX - touch.x, pointerY - touch.y) < 5) return;
      nav.setPointerCapture(e.pointerId);
      start(touch.row);
    }
    cancelAnimationFrame(frame);
    touchScroll();
  });
  nav.addEventListener("pointerup", (e) => {
    if (touch?.id !== e.pointerId) return;
    pointerX = e.clientX;
    pointerY = e.clientY;
    if (dragged && inside()) drop(pointerY);
    else reset();
  });
  nav.addEventListener("pointercancel", (e) => {
    if (touch?.id === e.pointerId) reset();
  });
  nav.addEventListener("lostpointercapture", (e) => {
    if (touch?.id === e.pointerId && e.target === nav) reset();
  });
}
