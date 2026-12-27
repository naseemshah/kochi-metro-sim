// SPDX-License-Identifier: GPL-3.0-or-later
//
// The ten challenges, as data, from the simplest to the most complex.
import { BOAT, BoatRules } from './rules/boat';
import { clock, type ChallengeGroup, type ChallengeId, type ChallengeInfo } from './types';

export const GROUPS: Array<{ id: ChallengeGroup; name: string }> = [
  { id: 'easy', name: 'Easy' },
  { id: 'medium', name: 'Medium' },
  { id: 'hard', name: 'Hard' },
];

export const CHALLENGES: ChallengeInfo[] = [
  {
    id: 'boat', name: 'Catch the Boat', group: 'easy',
    line: 'Beat the ferry at Vyttila.',
    place: 'M. G. Road to Vyttila', minutes: '10 min', skill: 'Timing',
    hard: ['A clock that does not wait', 'People are still boarding', 'One choice at Ernakulam South'],
    tale: 'Sixty people on this train have a boat to catch. The ferry to Kakkanad leaves on time. It always does.',
    stretch: ['MGRD', 'VYTL'],
    medals: { bronze: `${BOAT.medals.bronze} people catch it`, silver: `${BOAT.medals.silver} people`, gold: `All ${BOAT.medals.gold}` },
    sources: [8],
    play: {
      story: [
        {
          lines: ['M. G. Road, 5.20 pm.', 'Sixty people on this train have a boat to catch at Vyttila.'],
          weather: 'day', trainS: 17048.6, sec: 14,
          from: [17120, 30, 25], to: [17085, 24, 20], look: [17015, 0, 14],
        },
        {
          lines: ['The ferry to Kakkanad leaves on time.', 'It always does.'],
          weather: 'day', trainS: 22700, sec: 14,
          from: [22538.5, -192, 17], to: [22533.5, -172, 7.5], look: [22549, -137, 2],
        },
        {
          lines: ['Five stations.', 'Go gently, but go.'],
          weather: 'day', trainS: 17048.6, sec: 12, cab: true,
          from: [17010, 13, 17], to: [17036, 7, 15.4], look: [17120, -2, 13],
        },
      ],
      briefing: {
        goal: `Open the doors at Vyttila before the ferry leaves. You have ${clock(BOAT.ferrySec)}, and people need one to two minutes to walk to the jetty.`,
        rules: [
          'The clock starts when the doors shut at M. G. Road.',
          'Doors shut only when boarding is done. Press E then; waiting for them loses time.',
          'At Ernakulam South, 20 more people are on the stairs. You decide whether to wait.',
        ],
        keys: [['W / S', 'Power and brake'], ['E', 'Doors']],
      },
      setup: { from: 'MGRD', to: 'VYTL', north: false, weather: 'day', doorsOpen: true },
      createRules: () => new BoatRules(),
      outro: (r) => [
        {
          lines: [
            `${r.figure} people caught the boat.`,
            r.medal === 'gold' ? 'Nobody was left behind.' : r.figure === '0' ? 'It left on time. The next one is in twenty minutes.' : 'The others can have a chaya. The next boat is in twenty minutes.',
          ],
          weather: 'day', trainS: 22700, sec: 20, cue: 'ferry-leaves',
          from: [22560, -162, 4], to: [22563, -186, 7], look: [22554.5, -137, 1.8], lookTo: [22551.5, -163, 1.5],
        },
      ],
    },
  },
  {
    id: 'tea', name: 'The Chaya Test', group: 'easy',
    line: 'Keep the tea in the glass.',
    place: 'Town Hall to Vyttila', minutes: '13 min', skill: 'Steady hands',
    hard: ['Three 40 km/h curves', 'Every notch moves the tea', 'It also goes cold'],
    tale: 'One chaya, full glass, for the station controller at Vyttila. He says no driver has brought it full yet.',
    stretch: ['LSSE', 'VYTL'],
    medals: { bronze: '40% left', silver: '70% left', gold: '90% left, and still hot' },
  },
  {
    id: 'diwali', name: 'Diwali Sky', group: 'easy',
    line: 'Ride under the fireworks.',
    place: 'Thrippunithura to Ernakulam South', minutes: '12 min', skill: 'Just watch',
    hard: ['Nothing is hard here', 'Sit back and look out', 'Or take the photographs'],
    tale: 'Diwali, 8 pm. The driver has the train. You have the window.',
    stretch: ['ERNS', 'TRPT'], medals: null, sources: [12, 13, 14],
  },
  {
    id: 'nopower', name: 'No Power', group: 'medium',
    line: 'Coast to a platform.',
    place: 'Three short failures', minutes: '8 min', skill: 'Judgement',
    hard: ['No motors at all', 'Every touch of the brake costs you', 'The last climb decides it'],
    tale: 'The supply is gone and the fans stop. You are still moving. That is all you have.',
    stretch: ['MUTT', 'MGRD'],
    medals: { bronze: '30 points', silver: '60 points', gold: '95 points' }, sources: [15],
  },
  {
    id: 'edavapathi', name: 'Edavapathi', group: 'medium',
    line: 'Stop on wet rails.',
    place: 'Edappally to Town Hall', minutes: '10 min', skill: 'Grip',
    hard: ['The first drizzle is the slipperiest', 'Full brake makes the wheels slide', 'The stop board hides in the rain'],
    tale: 'First week of June. Everyone is looking up. The first drizzle turns the dust on the rail to paste.',
    stretch: ['EDAP', 'LSSE'],
    medals: { bronze: '60% of the points', silver: '75%', gold: '90%' }, sources: [1, 2],
  },
  {
    id: 'firsttrain', name: 'First Train Out', group: 'medium',
    line: 'Find what the storm left.',
    place: 'Aluva to Muttom', minutes: '10 min', skill: 'Sharp eyes',
    hard: ['You can only see so far', 'Too fast and you cannot stop', 'Too slow and the line opens late'],
    tale: 'The storm went out to sea at four. Nobody has seen the track since. You are the inspection.',
    stretch: ['ALVA', 'MUTT'],
    medals: { bronze: 'Under 14:00', silver: 'Under 11:30', gold: 'Under 10:00, all six found' }, sources: [11],
  },
  {
    id: 'flood', name: 'The Flood Day', group: 'medium',
    line: 'Bring people out on 16 August 2018.',
    place: 'Aluva to Muttom', minutes: '13 min', skill: 'Story and care',
    hard: ['Weak power from far away', '25 km/h, held by hand', 'A full train and a dark platform'],
    tale: 'The water reached the yard at Muttom and the metro stopped. The next day, at 4 pm, the trains start again.',
    stretch: ['ALVA', 'MUTT'], medals: null, sources: [3, 4, 5, 6],
  },
  {
    id: 'corridor', name: 'Green Corridor', group: 'hard',
    line: 'Carry a heart 12 km without a stop.',
    place: 'Thrippunithura to Town Hall', minutes: '14 min', skill: 'Speed and care',
    hard: ['Ten turns at 40 km/h', 'Five slippery slopes', 'A box that must not be shaken'],
    tale: 'What if the road were full, and the hospital 12 km away? Go fast. Keep the box still.',
    stretch: ['LSSE', 'TRPT'],
    medals: { bronze: '16:30, box at 40', silver: '15:20, box at 60', gold: '14:20, box at 75' }, sources: [9, 10],
  },
  {
    id: 'nightshift', name: 'Night Shift at Muttom', group: 'hard',
    line: 'Park the fleet by dawn.',
    place: 'Muttom Yard', minutes: '3 shifts', skill: 'Puzzle',
    hard: ['Every train blocks another', 'Some need the washer', 'One is broken'],
    tale: 'The line sleeps. The yard does not. A train cannot leave through another.',
    stretch: ['MUTT', 'MUTT'],
    medals: { bronze: 'Two shifts by 5 am', silver: 'All three', gold: 'All three, fewest moves, no hints' },
  },
  {
    id: 'rescue', name: 'Rescue from Muttom', group: 'hard',
    line: 'Tow a failed train home.',
    place: 'Yard, main line, yard', minutes: '14 min', skill: 'Heavy train',
    hard: ['Two trains, one set of brakes', 'A ramp where B1 will not hold', 'A touch at 2 km/h'],
    tale: 'A train has lost its brakes and cannot move. Yours is the only one that can reach it. Touch it softly.',
    stretch: ['MUTT', 'KLMT'],
    medals: { bronze: 'Bring it home', silver: '75 points', gold: '90 points in 15:00' }, sources: [7],
  },
];

/** Medals that can be won in all, each silver counting as two and each gold as three. */
export const MEDAL_TOTAL = CHALLENGES.filter((c) => c.medals).length * 3;

export const challenge = (id: ChallengeId): ChallengeInfo => CHALLENGES.find((c) => c.id === id)!;

/** The next one that can be played, in the order they are listed. */
export function nextChallenge(id: ChallengeId): ChallengeInfo | null {
  const i = CHALLENGES.findIndex((c) => c.id === id);
  return CHALLENGES.slice(i + 1).find((c) => c.play) ?? null;
}

export interface Source {
  n: number;
  title: string;
  url: string;
}

export const SOURCES: Source[] = [
  { n: 1, title: 'Kerala Tourism, Monsoon', url: 'https://www.keralatourism.org/monsoon/' },
  { n: 2, title: 'Wikipedia, Slippery rail', url: 'https://en.wikipedia.org/wiki/Slippery_rail' },
  { n: 3, title: 'Deccan Chronicle, 17 August 2018', url: 'https://www.deccanchronicle.com/nation/current-affairs/170818/aluva-parts-of-kochi-submerged.html' },
  { n: 4, title: 'The News Minute, 16 August 2018', url: 'https://www.thenewsminute.com/kerala/kochi-metro-back-track-provide-free-rides-those-aluva-86714' },
  { n: 5, title: 'Onmanorama, 21 August 2018', url: 'https://www.onmanorama.com/travel/travel-news/2018/08/21/a-train-journey-that-gave-glimpse-kerala-flood-havoc.html' },
  { n: 6, title: 'Wikipedia, 2018 Kerala floods', url: 'https://en.wikipedia.org/wiki/2018_Kerala_floods' },
  { n: 7, title: 'Onmanorama, 25 February 2026', url: 'https://www.onmanorama.com/news/kerala/2026/02/25/technical-glitch-delays-kochi-metro.html' },
  { n: 8, title: 'Onmanorama, Water Metro at Christmas, 21 December 2026', url: 'https://www.onmanorama.com/travel/travel-news/2026/12/21/kochi-water-metro-christmas-services.html' },
  { n: 9, title: 'Deccan Herald, Hyderabad Metro, January 2025', url: 'https://www.deccanherald.com/india/telangana/hyderabad-metro-creates-green-corridor-for-heart-transplantation-covers-13-km-in-13-minutes-3361574' },
  { n: 10, title: 'Onmanorama, 11 September 2025', url: 'https://www.onmanorama.com/news/kerala/2025/09/11/heart-transplant-kochi-isaac-george-thiruvananthapuram.html' },
  { n: 11, title: 'Deccan Herald, Namma Metro, May 2026', url: 'https://www.deccanherald.com/india/karnataka/bengaluru/metal-sheets-from-nearby-structures-fall-on-namma-metro-tracks-disrupt-train-services-amid-gusty-winds-rains-4011618' },
  { n: 12, title: 'Wikipedia, Diwali', url: 'https://en.wikipedia.org/wiki/Diwali' },
  { n: 13, title: 'Onmanorama, cracker hours, 23 October 2024', url: 'https://www.onmanorama.com/news/kerala/2024/10/23/kerala-diwali-firecrackers-restriction-green.html' },
  { n: 14, title: 'Onmanorama, Deepavali in Kerala', url: 'https://onmanorama.com/travel/essential-kerala/celebrating-deepavali-in-kerala.html' },
  { n: 15, title: 'Free Press Journal, Chennai Metro, 2 December 2025', url: 'https://www.freepressjournal.in/india/chennai-metro-train-halts-in-tunnel-on-blue-line-amid-rain-due-to-cyclone-ditwah-passengers-walk-to-reach-nearest-station-video' },
];
