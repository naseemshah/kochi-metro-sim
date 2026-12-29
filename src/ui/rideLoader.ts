// SPDX-License-Identifier: GPL-3.0-or-later
//
// Between the first screen and the ride: a small train runs along the trip that was picked while the
// rest of the game is made ready. Before that, the same element is the blurred river that index.html
// shows until the first screen can be drawn.
import type { StationData } from '../types';

type Stop = Pick<StationData, 'name' | 'nameMl'>;

export interface RideView {
  /** Every station of the trip, or none where no trip has been picked. */
  stops: readonly Stop[];
  dark: boolean;
  /** The picture of the first screen, to be shown blurred. */
  picture: string | null;
}

export const RIDE_TITLE = 'Getting your ride ready';
const FAILED = 'The game could not be loaded. Look at your connection, then reload the page.';
/** The times in home.css, and a little more. */
const FADE_MS = 280;
const RUN_MS = 640;

const TRAIN = `<svg viewBox="0 0 90 32" aria-hidden="true"><path d="M3 30V14Q3 4 15 4H69Q84 4 88 22V30Z" fill="var(--ride-ink)"/><path d="M11 11H25V20H11ZM30 11H44V20H30ZM49 11H63V20H49ZM68 11H75Q80 12 82 20H68Z" fill="var(--ride-window)"/><path d="M3 25H88" stroke="var(--ride-teal)" stroke-width="3"/></svg>`;

const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

export class RideLoader {
  private readonly title: HTMLElement;
  private readonly line: HTMLElement;
  private readonly picture: HTMLElement;
  private at = 0;
  private failed = false;

  constructor(private readonly root: HTMLElement) {
    const panel = document.createElement('div');
    panel.id = 'ride-loader';
    panel.innerHTML = /* html */ `
      <div class="ride-picture"></div>
      <div class="ride-body">
        <div class="ride-title" role="status"></div>
        <div class="ride-trip">
          <div class="ride-line" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100">
            <div class="ride-done"></div>
            <div class="ride-dots"></div>
            <div class="ride-train">${TRAIN}</div>
          </div>
          <div class="ride-ends"></div>
        </div>
      </div>`;
    root.appendChild(panel);
    this.title = panel.querySelector('.ride-title')!;
    this.line = panel.querySelector('.ride-line')!;
    this.picture = panel.querySelector('.ride-picture')!;
  }

  /** Comes up over whatever is there. Resolves once nothing behind it can be seen. */
  async show(view: RideView): Promise<void> {
    const n = Math.max(2, view.stops.length);
    this.line.style.setProperty('--stops', String(n));
    this.line.querySelector('.ride-dots')!.innerHTML = '<i></i>'.repeat(n);
    const ends = this.root.querySelector('.ride-ends')!;
    ends.replaceChildren(
      ...(view.stops.length ? [view.stops[0], view.stops[view.stops.length - 1]] : []).map((st) => {
        const end = document.createElement('div');
        const name = document.createElement('b');
        const ml = document.createElement('span');
        name.textContent = st.name;
        ml.textContent = st.nameMl;
        ml.lang = 'ml';
        end.append(name, ml);
        return end;
      })
    );
    this.picture.style.backgroundImage = view.picture ? `url("${view.picture}")` : '';
    this.root.classList.toggle('dark', view.dark);
    this.root.classList.add('riding');
    this.title.textContent = this.failed ? FAILED : RIDE_TITLE;
    // Drawn once at the first station and out of sight, so that it fades in and the train sets off
    this.line.style.setProperty('--at', '0');
    void this.root.offsetWidth;
    this.root.classList.remove('loader-hidden');
    this.draw();
    await wait(FADE_MS);
  }

  /** How much is ready, 0 to 1. The train never runs backwards. */
  progress(share: number): void {
    if (share <= this.at) return;
    this.at = Math.min(1, share);
    this.draw();
  }

  /** Lets the train reach the last station. */
  async arrive(): Promise<void> {
    this.progress(1);
    await wait(RUN_MS);
  }

  /** Uncovers what is behind. The next ride starts from the first station again. */
  lift(): void {
    this.root.classList.add('loader-hidden');
    this.at = 0;
  }

  /** Says that the game cannot start, now or as soon as someone tries. */
  fail(): void {
    this.failed = true;
    this.title.textContent = FAILED;
    this.root.classList.add('failed');
    // Nothing of the first screen is there yet
    if (!this.root.classList.contains('loader-hidden')) this.root.classList.add('riding');
  }

  private draw(): void {
    this.line.style.setProperty('--at', String(this.at));
    this.line.setAttribute('aria-valuenow', String(Math.round(this.at * 100)));
  }
}
