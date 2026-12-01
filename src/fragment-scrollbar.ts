import { byId } from "./ui";

// Keep native scrolling on the manuscript. While cuts are visible, their scale and the
// draggable thumb share a measurable track, including on systems with overlay scrollbars.
export class FragmentScrollbar {
  private track = byId("fragment-scrollbar");
  private thumb = this.track.firstElementChild as HTMLElement;
  private viewport: HTMLElement;
  private leading = 0;
  private trailing = 0;
  private maximum = 0;
  private travel = 0;
  private thumbHeight = 0;

  constructor(private scroll: HTMLElement) {
    this.viewport = scroll.parentElement!;
    let grab = 0;
    this.track.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      this.track.focus({ preventScroll: true });
      const rect = this.thumb.getBoundingClientRect();
      if (e.target === this.thumb) {
        grab = e.clientY - rect.top;
        this.thumb.setPointerCapture(e.pointerId);
      } else {
        scroll.scrollTop += e.clientY < rect.top ? -scroll.clientHeight : scroll.clientHeight;
      }
    };
    this.track.onpointermove = (e) => {
      if (!this.thumb.hasPointerCapture(e.pointerId) || !this.travel) return;
      const offset = e.clientY - this.track.getBoundingClientRect().top - grab;
      scroll.scrollTop = (offset * this.maximum) / this.travel;
    };
    this.track.onkeydown = (e) => {
      const steps: Record<string, number> = {
        Home: -this.maximum,
        End: this.maximum,
        ArrowUp: -40,
        ArrowDown: 40,
        PageUp: -scroll.clientHeight,
        PageDown: scroll.clientHeight,
        " ": (e.shiftKey ? -1 : 1) * scroll.clientHeight,
      };
      if (!Object.hasOwn(steps, e.key)) return;
      e.preventDefault();
      scroll.scrollTop += steps[e.key];
    };
    this.track.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey) return;
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? scroll.clientHeight : 1;
        scroll.scrollBy(e.deltaX * unit, e.deltaY * unit);
        e.preventDefault();
      },
      { passive: false },
    );
    scroll.addEventListener(
      "scroll",
      () => {
        if (!this.track.hidden) this.paint();
      },
      { passive: true },
    );
  }
  show(visible: boolean) {
    this.track.hidden = !visible;
    this.viewport.classList.toggle("show-cuts", visible);
    if (!visible) {
      this.leading = this.trailing = 0;
      this.scroll.style.removeProperty("--cut-leading");
      this.scroll.style.removeProperty("--cut-trailing");
      return;
    }
    const gutter = this.scroll.offsetWidth - this.scroll.clientWidth;
    const width = gutter || 14;
    this.viewport.style.setProperty("--covered-gutter", width + "px");
    this.viewport.style.setProperty("--overlay-inset", width - gutter + "px");
    this.track.style.width = width + "px";
  }
  private centerInDocument(el: Element) {
    const rect = el.getBoundingClientRect();
    return (
      rect.top +
      rect.height / 2 -
      this.scroll.getBoundingClientRect().top -
      this.scroll.clientTop +
      this.scroll.scrollTop
    );
  }
  measure(first: Element, last: Element) {
    const height = this.scroll.clientHeight;
    const firstY = this.centerInDocument(first) - this.leading;
    const lastY = this.centerInDocument(last) - this.leading;
    const naturalHeight = this.scroll.scrollHeight - this.leading - this.trailing;
    // A cut near either end also needs to be reachable at the viewport midpoint.
    this.leading = Math.max(0, Math.ceil(height / 2 - firstY));
    this.trailing = Math.max(0, Math.ceil(lastY + height / 2 - naturalHeight));
    this.scroll.style.setProperty("--cut-leading", this.leading + "px");
    this.scroll.style.setProperty("--cut-trailing", this.trailing + "px");
    const extent = this.scroll.scrollHeight;
    this.maximum = Math.max(0, extent - height);
    this.thumbHeight = Math.min(height, Math.max(24, (height * height) / Math.max(1, extent)));
    this.travel = height - this.thumbHeight;
    this.track.style.height = height + "px";
    this.thumb.style.height = this.thumbHeight + "px";
    this.track.setAttribute("aria-valuemax", String(this.maximum));
    this.paint();
  }
  private offset(scrollTop: number) {
    return this.maximum ? Math.max(0, Math.min(1, scrollTop / this.maximum)) * this.travel : 0;
  }
  private paint() {
    this.thumb.style.top = this.offset(this.scroll.scrollTop) + "px";
    this.track.setAttribute("aria-valuenow", String(Math.round(this.scroll.scrollTop)));
  }
  markAt(contentY: number) {
    return this.thumbHeight / 2 + this.offset(contentY - this.scroll.clientHeight / 2);
  }
  center(el: Element) {
    this.scroll.scrollTop = this.centerInDocument(el) - this.scroll.clientHeight / 2;
  }
}
