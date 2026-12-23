// The edge you drag to resize the downloads column or drawer.
import { appearance, setAppearance } from "../../lib/appearance";

/** The left edge of the downloads column or drawer: drag to make it wider or narrower (remembered in this browser). */
export function ResizeHandle() {
  const start = (e: PointerEvent) => {
    e.preventDefault(); // else the press starts a text selection that the drag then extends
    const x0 = e.clientX;
    const w0 = appearance.sideWidth;
    const move = (m: PointerEvent) => {
      const width = Math.round(Math.min(Math.max(w0 + x0 - m.clientX, 320), Math.min(900, window.innerWidth - 480)));
      setAppearance((s) => {
        s.sideWidth = width;
      });
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      document.body.style.removeProperty("user-select");
    };
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize downloads"
      title="Drag to resize; double-click to reset"
      onPointerDown={start}
      onDblClick={() =>
        setAppearance((s) => {
          s.sideWidth = 420;
        })
      }
      class="absolute top-0 bottom-0 -left-1 z-10 w-2 cursor-col-resize transition-colors hover:bg-primary/30"
    />
  );
}
