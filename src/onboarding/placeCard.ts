// SPDX-License-Identifier: GPL-3.0-or-later
//
// Where a card goes beside the part of the screen it explains.
export interface Box { x: number; y: number; w: number; h: number }
export type Side = 'below' | 'above' | 'right' | 'left';
export interface Placed { x: number; y: number; side: Side | null; /** Of the arrow, along the edge it sits on. */ arrow: number }

const GAP = 22;
const EDGE = 14;
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(Math.max(a, b), v));

/** Round the box where there is room, below first; in the middle when there is nothing to point at. */
export function placeCard(box: Box | null, card: { w: number; h: number }, view: { w: number; h: number }): Placed {
  if (!box) return { x: (view.w - card.w) / 2, y: (view.h - card.h) / 2, side: null, arrow: 0 };
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const room: Record<Side, number> = {
    below: view.h - (box.y + box.h) - GAP - EDGE - card.h,
    above: box.y - GAP - EDGE - card.h,
    right: view.w - (box.x + box.w) - GAP - EDGE - card.w,
    left: box.x - GAP - EDGE - card.w,
  };
  const order: Side[] = ['below', 'above', 'right', 'left'];
  const side = order.find((s) => room[s] >= 0) ?? order.reduce((a, b) => (room[b] > room[a] ? b : a));
  const along = side === 'below' || side === 'above';
  const x = along ? clamp(cx - card.w / 2, EDGE, view.w - card.w - EDGE) : side === 'right' ? box.x + box.w + GAP : box.x - GAP - card.w;
  const y = along ? (side === 'below' ? box.y + box.h + GAP : box.y - GAP - card.h) : clamp(cy - card.h / 2, EDGE, view.h - card.h - EDGE);
  const px = clamp(x, EDGE, view.w - card.w - EDGE);
  const py = clamp(y, EDGE, view.h - card.h - EDGE);
  return { x: px, y: py, side, arrow: along ? clamp(cx - px, 28, card.w - 28) : clamp(cy - py, 28, card.h - 28) };
}
