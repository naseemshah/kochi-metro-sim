// SPDX-License-Identifier: GPL-3.0-or-later
//
// Facts about Kochi Metro for the loader before a ride. Each was read on the page named beside it.
export interface RideFact {
  id: string;
  /** A few words, set very large. */
  head: string;
  text: string;
}

export const RIDE_FACTS: readonly RideFact[] = [
  // alstom.com, "Alstom's first Make in India metro inaugurated in Kochi", June 2017
  { id: 'cbtc', head: 'India’s first metro run by radio', text: 'In 2017 Kochi became the first metro in the country with CBTC, which controls trains by radio.' },
  // en.wikipedia.org/wiki/Kochi_Metro
  { id: 'line', head: '25 stations in 28 kilometres', text: 'The Blue Line runs from Aluva to Thrippunithura Terminal.' },
  // railwaygazette.com, "Metro trains to feature 'elephant tusk' inspired lighting", September 2015
  { id: 'tusks', head: 'Look for the tusks', text: 'The lights at the front of the train are shaped like the tusks of an elephant.' },
  // kochimetro.org/newsletter/dec-19
  { id: 'milu', head: 'Meet Milu', text: 'The metro’s mascot is a baby blue elephant, named in December 2019.' },
  // en.wikipedia.org/wiki/Kochi_Water_Metro
  { id: 'water', head: 'The metro has a sister on the water', text: 'Kochi’s Water Metro, the first in India, opened in April 2023.' },
  // corporate.kochimetro.org/the-project
  { id: 'rivers', head: 'Trains that carry the names of rivers', text: 'Nila, Periyar and Kaveri are three of the 25.' },
  // thenewsminute.com, "Kerala cinema to cuisine: 6 Kochi Metro stations to have themes", May 2019
  { id: 'food', head: 'A station about food', text: 'People voted on social media for Thaikoodam’s theme: the food of Kerala.' },
  { id: 'cinema', head: 'A station for film lovers', text: 'Elamkulam’s theme is the history of Malayalam cinema.' },
  // en.wikipedia.org/wiki/Aluva_metro_station
  { id: 'periyar', head: 'A river under your feet', text: 'Aluva station takes the Periyar as its theme, and its floors are designed to recall water.' },
  // kochimetro.org/newsletter/dec-19
  { id: 'jengu', head: 'Milu has a friend', text: 'Jengu, a blue and yellow fish, is the mascot of the Water Metro.' },
  // onmanorama.com, "PM Modi flags off Kochi Metro from the 'royal' Thripunithura Terminal station", March 2024
  { id: 'royal', head: 'A station fit for royalty', text: 'Thrippunithura Terminal is themed around royal heritage and traditional Kerala dance forms.' },
];

/** In the metro's list of rivers, but words for the wind, or no river that we could find. */
const NOT_RIVERS = /^(vaayu|maarut|pavan|dhwanil|aruth)$/i;

/** The sentence under the headline. The one about rivers also names the train of the ride, if that is one. */
export const factText = (f: RideFact, train?: string): string =>
  f.id === 'rivers' && train && !NOT_RIVERS.test(train) ? `${f.text} Today you drive ${train}.` : f.text;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const KEY = 'kochi_metro_facts_v1';

/** Deals the facts in a random order. None comes back before all have been seen, also on another day. */
export class FactDeck {
  private seen: string[] = [];

  constructor(private readonly storage: Storage | null, private readonly random: () => number = Math.random) {
    try {
      const raw: unknown = JSON.parse(storage?.getItem(KEY) || '[]');
      if (Array.isArray(raw)) this.seen = raw.filter((id) => RIDE_FACTS.some((f) => f.id === id));
    } catch {
      // Unreadable: begin again
    }
  }

  next(): RideFact {
    const last = this.seen[this.seen.length - 1];
    let left = RIDE_FACTS.filter((f) => !this.seen.includes(f.id));
    if (!left.length) {
      this.seen = [];
      left = RIDE_FACTS.filter((f) => f.id !== last);
    }
    const fact = left[Math.floor(this.random() * left.length)];
    this.seen.push(fact.id);
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.seen));
    } catch {
      // Private windows may refuse; it then lasts until the page closes
    }
    return fact;
  }
}
