import { RefObject, useEffect, useState } from "react";

/** Ancho real del contenedor: el SVG se dibuja a su tamaño, sin escalar el texto. */
export function useWidth(ref: RefObject<HTMLElement>, fallback = 600) {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
