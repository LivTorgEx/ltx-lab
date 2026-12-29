import { useEffect, useState } from "react";

/**
 * What the user points with: a finger (`touch`), or a mouse or a pen (`mouse`; klinecharts
 * reads a pen through its mouse events).
 */
export type PointerInput = "touch" | "mouse";

/** The input before any press on the page: touch when the primary pointer is coarse. */
function initialPointerInput(): PointerInput {
  return typeof window !== "undefined" &&
    window.matchMedia("(pointer: coarse)").matches
    ? "touch"
    : "mouse";
}

/**
 * The input of the latest press anywhere on the page, so a tool armed by a tap gets tap
 * wording. The press is read in the capture phase, before a menu can stop it.
 */
export function usePointerInput(): PointerInput {
  const [input, setInput] = useState<PointerInput>(initialPointerInput);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      setInput(event.pointerType === "touch" ? "touch" : "mouse");
    };
    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, {
        capture: true,
      });
    };
  }, []);

  return input;
}
