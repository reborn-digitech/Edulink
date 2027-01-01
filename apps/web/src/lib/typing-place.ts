/**
 * WHERE THE TYPING CHIP STANDS (components/typing-switch.tsx). It is drawn over the page, so it stands inside the
 * right end of the box it speaks of, and the box's words stop before it. Above the box it lay over the label and over
 * the refusal of the box above; below it, over this box's own hint or refusal.
 */
export type TypingPlace = { top: number; right: number; /** What the box keeps free at its right end while it has the focus. */ keep: number | null; /** The language alone, without the words before it: a box too narrow for both. */ short: boolean };

/** As wide as the longest of its words: "Typing: मराठी" is 122 px, "मराठी" 53. */
const CHIP = { full: 126, short: 60, high: 46 };
/** Room for some words beside the chip. */
const WORDS = 120;

export function typingPlace(box: { top: number; bottom: number; left: number; right: number }, /** Without a scroll bar that takes room: what is fixed to the right is measured from where the bar begins. */ windowWidth: number, /** The box's own room at its right end, a clear button in it. */ own: number, /** What its left end keeps, for a magnifying glass. */ before = 0): TypingPlace {
  const wide = box.right - box.left;
  // A button of the box's own stands in the room the box keeps for it: the chip stands before that.
  const taken = own > 24 ? own : 1;
  // A tall box has the chip at its first line; one lower than the chip has it across its middle.
  const top = box.top + Math.min(1, (box.bottom - box.top - CHIP.high) / 2);
  const short = wide - before - taken - CHIP.full < WORDS;
  const chip = short ? CHIP.short : CHIP.full;
  // A box of a few letters has no room at all: beside it, on the side where the window has the room.
  if (wide - taken - CHIP.short < 60) {
    const after = windowWidth - box.right - CHIP.short - 4;
    return { top, right: after >= 0 ? after : windowWidth - box.left + 4, keep: null, short: true };
  }
  return { top, right: windowWidth - box.right + taken, keep: taken + chip + 4, short };
}
