// SPDX-License-Identifier: GPL-3.0-or-later
//
// Phones are driven sideways. A page cannot turn an iPhone's screen, so while the phone is held
// upright the whole game is drawn turned a quarter clockwise inside the upright screen.

/** A small touch screen. Tablets and touch laptops have room for the desktop layout. */
export const PHONE =
  typeof window !== 'undefined' &&
  window.matchMedia('(pointer: coarse)').matches &&
  Math.min(window.innerWidth, window.innerHeight) <= 540;

let turned = false;

/** Width and height of the picture as the player sees it. */
export function viewSize(): [number, number] {
  return turned ? [window.innerHeight, window.innerWidth] : [window.innerWidth, window.innerHeight];
}

/** Where a pointer is on the picture. */
export function viewPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
  return turned ? { x: e.clientY, y: window.innerWidth - e.clientX } : { x: e.clientX, y: e.clientY };
}

/** Where a pointer is within an element, from its top left corner as the player sees it. */
export function pointIn(el: Element, e: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return turned ? { x: e.clientY - r.top, y: r.right - e.clientX } : { x: e.clientX - r.left, y: e.clientY - r.top };
}

/** Keeps the picture sideways while a trip is on. */
export class PhoneStage {
  private sideways = false;
  private seen = '';

  constructor(private readonly app: HTMLElement) {
    document.documentElement.classList.add('phone');
  }

  /** Call from a tap: Android can then fill the screen and turn it. iPhones refuse, which is fine. */
  enter(): void {
    this.sideways = true;
    void (async () => {
      try {
        await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
        await (screen.orientation as unknown as { lock?: (to: string) => Promise<void> }).lock?.('landscape');
      } catch {
        // Not allowed here; the picture is turned instead
      }
    })();
  }

  leave(): void {
    if (!this.sideways) return;
    this.sideways = false;
    try {
      screen.orientation?.unlock?.();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    } catch {
      // Nothing was locked
    }
  }

  get turned(): boolean {
    return turned;
  }

  /** Checked every frame, because phones report a turn late and in different ways. True if the size changed. */
  sync(): boolean {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const turn = this.sideways && h > w;
    const key = `${w} ${h} ${turn}`;
    if (key === this.seen) return false;
    this.seen = key;
    turned = turn;
    document.documentElement.classList.toggle('turned', turn);
    Object.assign(this.app.style, turn
      ? { position: 'absolute', left: `${w}px`, top: '0', width: `${h}px`, height: `${w}px`, transform: 'rotate(90deg)', transformOrigin: '0 0' }
      : { position: '', left: '', top: '', width: '', height: '', transform: '', transformOrigin: '' });
    return true;
  }
}

/** Instructions written for a keyboard, said for the buttons on a phone. */
export function phoneWords(text: string): string {
  const tap = (what: string) => (m: string): string => `${m[0] === 'P' ? 'Tap' : 'tap'} ${what}`;
  return text
    .replace(/press E to shut the doors/gi, tap('Close doors'))
    .replace(/press E to secure the train/gi, tap('Secure train'))
    .replace(/(?<=3C board,? and )press E/g, 'tap Secure train')
    .replace(/press E\b/gi, tap('Close doors'))
    .replace(/\bshut them with E\b/gi, 'Tap Close doors')
    .replace(/press H\b/gi, tap('Horn'))
    .replace(/press T at once, then 2 for a station and 1 for medical help/gi, tap('Answer at once, then Relay to a station and Medical help'))
    .replace(/press T\b/gi, tap('Answer'))
    .replace(/\bput the cursor on\b/gi, tap('on'))
    .replace(/The right screen shows the couplers\./, 'Drag the view up to see the couplers on the right screen.')
    .replace(/\s*\((?:[A-Z]|[0-9]|Esc)\)/g, '')
    .replace(/\bB([1-3])\b/g, 'Brake $1')
    .replace(/\bP([1-3])\b/g, 'Power $1');
}
