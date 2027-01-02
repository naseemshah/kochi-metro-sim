// SPDX-License-Identifier: GPL-3.0-or-later
//
// Runs before anything reads what is saved: src/boot.ts imports it first.
import { carryIn } from './carry';

// The browser's own question, as the page must not read on before it is answered
const ask = (came: number, here: number): boolean => {
  const num = (n: number): string => n.toLocaleString('en-US');
  return window.confirm(`This link brings saved progress with ${num(came)} points. You have ${num(here)} points here.\n\nBring it in? Whatever is better in the link replaces yours, and this cannot be undone. If you did not come from the game's old address, press Cancel.`);
};

let storage: Storage | null = null;
try {
  storage = localStorage;
} catch {
  // Not allowed here
}
const left = carryIn(location.hash, storage, ask);
// Also keeps the visitor counts from ever seeing it
if (left !== null) history.replaceState(history.state, '', location.pathname + location.search + left);
