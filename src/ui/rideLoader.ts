// SPDX-License-Identifier: GPL-3.0-or-later
//
// Between the first screen and the ride: the picture of the first screen stays, a fact about the metro is
// written across its sky, and a small train runs along the trip that was picked while the rest of the game
// is made ready. Before that, the same element is the blurred picture that index.html shows until the first
// screen can be drawn.
import type { StationData } from '../types';
import { FactDeck, factText } from './rideFacts';

type Stop = Pick<StationData, 'name' | 'nameMl'>;

export interface RideView {
  /** Every station of the trip, or none where no trip has been picked. */
  stops: readonly Stop[];
  /** The sky of the picture is bright enough for dark lettering. */
  bright: boolean;
  /** The picture of the first screen. */
  picture: string;
  /** The train of this ride, where that is settled. */
  train?: string;
}

const RIDE_TITLE = 'Getting your ride ready';
const FAILED = 'The game could not be loaded. Look at your connection, then reload the page.';
/** The times in index.html and rideLoader.css, and a little more. */
const FADE_MS = 280;
const RUN_MS = 640;
/** The loader stays at least this long, so that the fact can be read. */
const STAY_MS = 3000;

const TRAIN = `<svg viewBox="0 0 90 32" aria-hidden="true"><path d="M3 30V14Q3 4 15 4H69Q84 4 88 22V30Z" fill="#08212b"/><path d="M11 11H25V20H11ZM30 11H44V20H30ZM49 11H63V20H49ZM68 11H75Q80 12 82 20H68Z" fill="#d5e4e4"/><path d="M3 25H88" stroke="#00a3a3" stroke-width="3"/></svg>`;

const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

export class RideLoader {
  private readonly head: HTMLElement;
  private readonly text: HTMLElement;
  private readonly line: HTMLElement;
  private readonly picture: HTMLElement;
  private at = 0;
  private failed = false;
  /** Set while the loader is up: it may be asked to show twice for one ride. */
  private told = false;
  private upSince = 0;

  constructor(private readonly root: HTMLElement, private readonly facts: FactDeck) {
    const panel = document.createElement('div');
    panel.id = 'ride-loader';
    panel.innerHTML = /* html */ `
      <div class="ride-picture"></div>
      <div class="ride-fact" role="status">
        <p class="ride-head"></p>
        <p class="ride-text"></p>
      </div>
      <div class="ride-trip">
        <div class="ride-line" role="progressbar" aria-label="${RIDE_TITLE}" aria-valuemin="0" aria-valuemax="100">
          <div class="ride-done"></div>
          <div class="ride-dots"></div>
          <div class="ride-train">${TRAIN}</div>
        </div>
        <div class="ride-ends"><div data-from></div><span aria-hidden="true">${RIDE_TITLE}</span><div data-to></div></div>
      </div>`;
    root.appendChild(panel);
    this.head = panel.querySelector('.ride-head')!;
    this.text = panel.querySelector('.ride-text')!;
    this.line = panel.querySelector('.ride-line')!;
    this.picture = panel.querySelector('.ride-picture')!;
  }

  /** Comes up over whatever is there. Resolves once nothing behind it can be seen. */
  async show(view: RideView): Promise<void> {
    const n = Math.max(2, view.stops.length);
    this.line.style.setProperty('--stops', String(n));
    this.line.querySelector('.ride-dots')!.innerHTML = '<i></i>'.repeat(n);
    const end = (sel: string, st: Stop | undefined): void => {
      const name = document.createElement('b');
      const ml = document.createElement('span');
      name.textContent = st?.name ?? '';
      ml.textContent = st?.nameMl ?? '';
      ml.lang = 'ml';
      this.root.querySelector(sel)!.replaceChildren(...(st ? [name, ' ', ml] : []));
    };
    end('[data-from]', view.stops[0]);
    end('[data-to]', view.stops[view.stops.length - 1]);
    this.picture.style.backgroundImage = `url("${view.picture}")`;
    this.root.classList.toggle('bright', view.bright);
    this.root.classList.add('riding');
    this.line.style.removeProperty('--run');
    if (!this.failed && !this.told) {
      this.told = true;
      this.upSince = performance.now();
      const fact = this.facts.next();
      this.head.textContent = fact.head;
      this.text.textContent = factText(fact, view.train);
    }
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

  /** Lets the train reach the last station, at an even pace over what is left of the time to read. */
  async arrive(): Promise<void> {
    const left = Math.max(RUN_MS, this.upSince + STAY_MS - performance.now());
    this.line.style.setProperty('--run', `${left}ms linear`);
    this.at = 1;
    this.draw(1);
    await wait(left);
  }

  /** Uncovers what is behind. The next ride starts from the first station again. */
  lift(): void {
    this.root.classList.add('loader-hidden');
    this.at = 0;
    this.told = false;
  }

  /** Says that the game cannot start, now or as soon as someone tries. */
  fail(): void {
    this.failed = true;
    this.head.textContent = FAILED;
    this.text.textContent = '';
    this.root.classList.add('failed');
    // Nothing of the first screen is there yet
    if (!this.root.classList.contains('loader-hidden')) this.root.classList.add('riding');
  }

  /** Where all is ready early, the train keeps to the time to read rather than wait near the end. */
  private draw(most = (performance.now() - this.upSince) / STAY_MS): void {
    const at = Math.min(this.at, most);
    this.line.style.setProperty('--at', String(at));
    this.line.setAttribute('aria-valuenow', String(Math.round(at * 100)));
  }
}
