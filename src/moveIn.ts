// SPDX-License-Identifier: GPL-3.0-or-later
//
// Runs before anything reads what is saved: src/boot.ts imports it first.
import { carryIn } from './carry';

let storage: Storage | null = null;
try {
  storage = localStorage;
} catch {
  // Not allowed here
}
const left = carryIn(location.hash, storage);
// Also keeps the visitor counts from ever seeing it
if (left !== null) history.replaceState(history.state, '', location.pathname + location.search + left);
