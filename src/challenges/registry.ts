// SPDX-License-Identifier: GPL-3.0-or-later
//
// The thirteen challenges, as data, from the simplest to the most complex.
import { BOAT, BoatRules } from './rules/boat';
import { COACH2, Coach2Rules } from './rules/coach2';
import { FIRST_TRAIN, FirstTrainRules } from './rules/firsttrain';
import { RESCUE, RescueRules } from './rules/rescue';
import { EDAVAPATHI, EdavapathiRules, MAX_POINTS } from './rules/edavapathi';
import { EVERYBODY, GREY, GreyMorningRules } from './rules/greyMorning';
import { NO_POWER, NoPowerRules } from './rules/nopower';
import { DIWALI, DiwaliRules } from './rules/diwali';
import { paceGhost } from './rules/paceTrain';
import { RACE, RaceRules, bendsOf, raceClock } from './rules/race';
import { TEA, TeaRules } from './rules/tea';
import { CORRIDOR, CorridorRules, WORK } from './rules/corridor';
import { clock, type ChallengeGroup, type ChallengeId, type ChallengeInfo, type Medal } from './types';

export const GROUPS: Array<{ id: ChallengeGroup; name: string }> = [
  { id: 'easy', name: 'Easy' },
  { id: 'medium', name: 'Medium' },
  { id: 'hard', name: 'Hard' },
];

const corridorMedal = (m: Medal): string => `${clock(CORRIDOR.medals[m].sec)}, box at ${CORRIDOR.medals[m].box}`;

export const CHALLENGES: ChallengeInfo[] = [
  {
    id: 'diwali', name: 'Diwali Sky', group: 'easy',
    line: 'Ride under the fireworks.',
    place: 'Thrippunithura to Ernakulam South', minutes: '12 min', skill: 'Just watch',
    hard: ['Nothing is hard here', 'Sit back and look out', 'Or take the photographs'],
    tale: 'Diwali, 8 pm. The driver has the train. You have the window.',
    stretch: ['ERNS', 'TRPT'], medals: null, sources: [12, 13, 14],
    play: {
      story: [
        {
          lines: ['Diwali, 8 pm.', 'The driver has the train. You have the window.'],
          weather: 'night', trainS: 21765, trainMs: 8, sec: 13, cue: 'lamp-balcony',
          from: [21803.9, -16.7, 12.15], to: [21803.3, -16.3, 11.95], look: [21798.2, -12.6, 12], lookTo: [21798.2, -12.2, 12.05],
        },
      ],
      briefing: {
        goal: 'Eight kilometres to Ernakulam South, with no stops. There is nothing to win. Look out.',
        rules: [
          'Fireworks go up all the way, and drones draw in the sky. Drag to look around, or tap the sky to add a firework.',
          'Press P for a picture. The album at the end holds six.',
          `The driver keeps to ${DIWALI.autoKmh} km/h. You can take the lever at any time, and give it back.`,
        ],
        keys: [['C', 'Another view'], ['P', 'Picture'], ['A', 'Take or give back the lever']],
      },
      setup: { from: 'TRPT', to: 'ERNS', north: true, weather: 'night', doorsOpen: false, nonStop: true, autoKmh: DIWALI.autoKmh },
      createRules: () => new DiwaliRules(),
    },
  },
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
    id: 'firsttrain', name: 'First Train Out', group: 'easy',
    line: 'Find what the storm left.',
    place: 'Aluva to Muttom', minutes: '10 min', skill: 'Sharp eyes',
    hard: ['You can only see so far', 'Too fast and you cannot stop', 'Too slow and the line opens late'],
    tale: 'The storm went out to sea at four. Nobody has seen the track since. You are the inspection.',
    stretch: ['ALVA', 'MUTT'],
    medals: { bronze: 'Under 14:00', silver: 'Under 11:30', gold: 'Under 10:00, all six found' }, sources: [11],
    play: {
      story: [
        {
          lines: ['Aluva, 5.45 am, wet platform, first grey light.', 'The storm went out to sea at four. Nobody has seen the track since.'],
          weather: 'night', trainS: 128.33, sec: 13, sightM: 120,
          from: [158, -9.5, 20], to: [140, -8.7, 19.5], look: [122, -6.3, 18.4],
        },
        {
          lines: ['Cab, headlights on the rail.', 'Your train is empty. You are the inspection.'],
          weather: 'night', trainS: 128.33, sec: 11, cab: true, sightM: 120,
          from: [100, 10, 14], to: [120, 7, 13.5], look: [200, 0, 12.5],
        },
        {
          lines: ['A clock at the platform.', 'The first passengers are already on the stairs.'],
          weather: 'night', trainS: 128.33, sec: 12, sightM: 135,
          from: [131, -7.2, 19.8], to: [122, -6.8, 19.6], look: [96, -6.4, 18.6],
        },
      ],
      briefing: {
        goal: 'Inspect the line from Aluva to Muttom before opening time. Report all six storm hazards and stop at Muttom within 10:00 for gold.',
        rules: [
          'Sight starts at 120 m in the pre-dawn mist and grows to 300 m by Muttom. Damp rail cuts B3 to 0.9 m/s².',
          'Hazards can be on your track, on the other track or beside the line. Slow to below 15 km/h, put the cursor on one and press H. You need not stop.',
          'A report on your own track takes 25 s to clear. Hitting it adds 20 s and puts you 300 m back. Passing any other unreported adds 15 s.',
        ],
        keys: [['W / S', 'Power and brake'], ['Cursor + H', 'Report hazard'], ['R', 'Forward / reverse, when stopped']],
      },
      setup: {
        from: 'ALVA',
        to: 'MUTT',
        north: false,
        weather: 'night',
        doorsOpen: false,
        nonStop: true,
        empty: true,
        alone: true,
        brakeFactor: FIRST_TRAIN.dampBrakeFactor,
      },
      createRules: () => new FirstTrainRules(),
      outro: (r) => [
        {
          lines: [
            r.medal === 'gold'
              ? 'Line clear at Muttom. The first passenger train pulls onto the platform.'
              : 'Inspection complete at Muttom.',
            `Total time: ${r.figure}.`,
          ],
          weather: 'day', trainS: 4798.93, sec: 13, sightM: 300,
          from: [4765, 15, 16.5], to: [4820, 12, 14.8], look: [4795, 0, 13],
        },
      ],
    },
  },
  {
    id: 'tea', name: 'The Chaya Test', group: 'medium',
    line: 'Keep the tea in the glass.',
    place: 'Town Hall to Vyttila', minutes: '13 min', skill: 'Steady hands',
    hard: ['Three 40 km/h curves', 'Every notch moves the tea', 'It also goes cold'],
    tale: 'One chaya, full glass, for the station controller at Vyttila. He says no driver has brought it full yet.',
    stretch: ['LSSE', 'VYTL'],
    medals: { bronze: `${TEA.medals.bronze}% left`, silver: `${TEA.medals.silver}% left`, gold: `${TEA.medals.gold}% left, and still hot` },
    play: {
      story: [
        {
          lines: ['A tea stall under the viaduct at Town Hall.', 'One chaya, full glass, for the station controller at Vyttila.'],
          weather: 'day', trainS: 15844.03, sec: 13, cue: 'tea-stall',
          from: [15897.8, 0.2, 2.7], to: [15899.9, -1.1, 2], look: [15905.2, -1.75, 1.72],
        },
        {
          lines: ['It rides on the desk, beside you.', 'He says no driver has brought it full yet.'],
          weather: 'day', trainS: 15844.03, sec: 11, cab: true, cue: 'tea-glass',
          from: [15800, 13, 17], to: [15820, 7, 15.4], look: [15900, -2, 13],
        },
        {
          lines: ['The curve before Ernakulam South. 40 km/h.', 'He also says it was cold.'],
          weather: 'day', trainS: 18960, sec: 13,
          from: [18992, 17, 23], to: [18978, 14.5, 18.5], look: [18930, -1, 13],
        },
      ],
      briefing: {
        goal: `Bring the glass to Vyttila with as much tea in it as you can. It stays hot for ${clock(TEA.hotSec)}.`,
        rules: [
          'Watch the glass on the desk. Power throws the tea back, brakes throw it forward, curves lean it over, and at speed the cab shakes it.',
          'P1 and B1 keep it under the brim. P2 and B2 spill a little once the cab shakes. P3 and B3 throw it over.',
          'Too slow and it goes cold. Press E as soon as boarding is done.',
        ],
        keys: [['W / S', 'Power and brake'], ['X', 'Lever to 0'], ['E', 'Doors']],
      },
      setup: { from: 'LSSE', to: 'VYTL', north: false, weather: 'day', doorsOpen: true, cabOnly: true },
      createRules: () => new TeaRules(),
      outro: (r) => [
        {
          lines: [
            'Vyttila. The station controller looks into the glass.',
            r.medal === 'gold' ? '“Full. And hot.” He looks at it for a long time.'
              : r.medal === 'silver' ? '“Nearly.” He drinks it anyway.'
                : r.medal === 'bronze' ? '“Is this the saucer or the glass?”' : '“Next time, bring me a biscuit instead.”',
          ],
          weather: 'day', trainS: 22827.95, sec: 9, cab: true, cue: 'tea-glass',
          from: [22822, 4.4, 15], to: [22817, 4.2, 14.8], look: [22801, 2.6, 13.9],
        },
      ],
    },
  },
  {
    id: 'nopower', name: 'No Power', group: 'medium',
    line: 'Coast to a platform.',
    place: 'Three short failures', minutes: '8 min', skill: 'Judgement',
    hard: ['No motors at all', 'Every touch of the brake costs you', 'The last climb decides it'],
    tale: 'The supply is gone and the fans stop. You are still moving. That is all you have.',
    stretch: ['MUTT', 'MGRD'],
    medals: { bronze: `${NO_POWER.medals.bronze} points`, silver: `${NO_POWER.medals.silver} points`, gold: `${NO_POWER.medals.gold} points` }, sources: [15],
    play: {
      story: [
        {
          lines: ['The supply is gone. The fans stop.', 'Everyone looks up.'],
          weather: 'night', trainS: 5702, sec: 13, aboard: true, cue: 'lights-out',
          from: [5674.5, 0.45, 11.44], to: [5673.75, 0.22, 11.36], look: [5672.5, -0.75, 11.2], lookTo: [5672.75, -1.03, 11.24],
        },
        {
          lines: ['You are still moving.', 'That is all you have.'],
          weather: 'night', trainS: 5702, trainMs: 12, sec: 12, cab: true, cue: 'lights-out',
          from: [5690, 10, 14], to: [5700, 7, 13], look: [5800, 0, 12],
        },
        {
          lines: ['Every station here is at the top of a climb.', 'Reach the platform, and nobody has to walk.'],
          weather: 'night', trainS: 5702, sec: 13,
          from: [6560, 17, 13], to: [6610, 14, 16.5], look: [6800, 0, 13.5],
        },
      ],
      briefing: {
        goal: 'The supply dies three times between stations. Each time, roll to the next platform and stop at the board.',
        rules: [
          'No motors, and every platform is at the top of a climb. The yellow triangle on the speedometer is the lowest speed that still gets you there. The third time it is not shown.',
          'The brakes use stored air, and harder braking uses it faster. When it is gone they come on by themselves.',
          `Within 3 m of the board is 30 points, within 10 m is 20. Never below ${NO_POWER.airGold} air is ${NO_POWER.airPoints} more. Over a limit by more than ${NO_POWER.slackKmh} km/h costs ${NO_POWER.overCost}.`,
        ],
        keys: [['S', 'Brake'], ['X', 'Let go of the brake'], ['E', 'Doors']],
      },
      setup: { from: 'MUTT', to: 'KLMT', north: false, weather: 'night', doorsOpen: false, alone: true },
      createRules: ({ trip }) => new NoPowerRules(trip),
      parts: ['Muttom', 'Town Hall', 'Kaloor'],
      untimed: true,
      scenes: {
        part2: [
          {
            lines: ['Kalamassery Town.', 'The supply comes back. For a while.'],
            weather: 'night', trainS: 6863.06, sec: 10,
            from: [6872, -9.3, 15.1], to: [6852, -8.5, 14.9], look: [6862, -6.3, 14],
          },
          {
            lines: ['Past Town Hall it goes again.', 'A 40 km/h turn, and the climb starts right behind it.'],
            weather: 'night', trainS: 16361, sec: 13,
            from: [16790, -15, 27], to: [16760, -13, 22], look: [16660, 0, 9.5],
          },
        ],
        part3: [
          {
            lines: ['Once more, and sooner. Town Hall has no lights.', 'It is closed. You cannot stop there.'],
            weather: 'night', trainS: 15555, sec: 13, cue: 'dark-station',
            from: [15690, 17, 23], to: [15720, 14, 19.5], look: [15830, 0, 13.5],
          },
          {
            lines: ['Through the dark, over the top, round the turn and up again.', 'You know the speed by now.'],
            weather: 'night', trainS: 15555, trainMs: 8, sec: 12, cab: true, cue: 'dark-station',
            from: [15540, 10, 14], to: [15550, 7, 13], look: [15650, 0, 12],
          },
        ],
      },
      outro: (r) => [
        {
          lines: [
            'M. G. Road. The doors open.',
            r.medal === 'gold' ? 'Nobody had to walk. Most of them never knew.' : 'People step out, look back at the dark train, and go home.',
          ],
          weather: 'night', trainS: 17048.58, sec: 14,
          from: [17058, -9.3, 15.1], to: [17036, -8.5, 14.9], look: [17046, -6.3, 14],
        },
      ],
    },
  },
  {
    id: 'coach2', name: 'Coach 2 Calling', group: 'medium',
    line: 'Every coach has a button. Today they all press it.',
    place: 'JLN Stadium to Civil Station Jn', minutes: '10 min', skill: 'Listening',
    hard: ['You drive and listen at the same time', 'Callers speak Malayalam, Hindi or English', `Help needs ${COACH2.helpSec} seconds to reach the platform`],
    tale: 'Monday, the morning rush. Six stops, six calls, and one that cannot wait.',
    stretch: ['JLSD', 'CVSJ'],
    medals: { bronze: `${COACH2.medals.bronze} of 100`, silver: `${COACH2.medals.silver} of 100`, gold: `${COACH2.medals.gold} of 100` },
    play: {
      story: [
        {
          lines: ['JLN Stadium, 8.40 on a Monday morning.', 'Hundreds of people are on this train.'],
          weather: 'day', on: 'pink', trainS: 259, sec: 13,
          from: [300, -15, 17.5], to: [286, -9, 15.4], look: [250, -2, 13.8],
        },
        {
          lines: ['There is a button by every door, for emergencies.', 'It rings in your cab.'],
          weather: 'day', on: 'pink', trainS: 259, sec: 12, cab: true,
          from: [259, 0, 15], to: [259, 0, 15], look: [300, 0, 14],
        },
        {
          lines: ['Latha: “Nobody presses it for fun. Somebody needs you.”', '“Listen first. Then drive.”'],
          weather: 'day', on: 'pink', trainS: 1835, sec: 12,
          from: [1900, 26, 27], to: [1885, 20, 25], look: [1810, 0, 22],
        },
      ],
      briefing: {
        goal: 'Six stops to Civil Station Junction. Answer every call, and get the right help to the right platform in time.',
        rules: [
          'A call comes in while you drive. The train does not stop for it.',
          'Some callers must be told what to do. Some need a person waiting at a station.',
          `<b>Help needs ${COACH2.helpSec} seconds.</b> If the next station is too close, ask the one after.`,
        ],
        keys: [['T', 'Answer'], ['1 to 4', 'Choose a reply']],
      },
      setup: { from: 'JLSD', to: 'CVSJ', north: true, weather: 'day', doorsOpen: true },
      createRules: ({ trip }) => new Coach2Rules(trip('JLSD', 'CVSJ')),
    },
  },
  {
    id: 'rescue', name: 'Rescue from CUSAT', group: 'medium',
    line: 'Tow a failed train home.',
    place: 'Yard, CUSAT, yard', minutes: '25 min', skill: 'Heavy train',
    hard: ['Two trains, one set of brakes', 'Signals that may be red', 'A ramp where B1 will not hold'],
    tale: 'A train has lost its brakes and cannot move. Yours is the only one that can reach it. Touch it softly.',
    stretch: ['MUTT', 'CCUV'],
    medals: { bronze: 'Bring it home', silver: `${RESCUE.silver} points`, gold: `${RESCUE.gold} points in ${clock(RESCUE.goldSec)}` }, sources: [7],
    play: {
      story: [
        {
          lines: ['7.40 am. A train has lost its brakes at CUSAT.', 'Everyone is off. It cannot move.'],
          weather: 'day', on: 'rescueOut', trainS: 4556, sec: 14, // behind the camera, so the track here is built in full
          from: [8098.4, 9.3, 17.6], to: [8115.4, 5.8, 15], look: [8133.4, 0, 14],
        },
        {
          lines: ['Behind it, the whole line is waiting.', 'In Muttom yard, one train has a driver.'],
          weather: 'day', on: 'rescueOut', trainS: 397, sec: 14,
          from: [3930, -284, 7], to: [3912, -290, 3.4], look: [3882, -299, 2.2],
        },
        {
          lines: ['Yours is the only train that can reach it.', 'Touch it softly.'],
          weather: 'day', on: 'rescueOut', trainS: 397, sec: 12,
          from: [3891, -291.5, 2.5], to: [3888, -294.5, 1.9], look: [3882.3, -298.8, 1.5],
        },
      ],
      briefing: {
        goal: 'Drive from the yard to CUSAT without a stop at the stations, couple up to the failed train, and tow it home. Four parts, 25 points each.',
        rules: [
          'Going over a limit by more than 3 km/h costs 5 points. Some signals are red: stop before them and wait for green. Passing one at red ends the try.',
          'Stop 20 to 35 m short of the train and sound the horn (H) to call control. Then touch it at 2 km/h or less.',
          'Towing, you have half the power and half the brakes. On the ramp, B1 will not hold you. Stop at the 3C board and press E.',
        ],
        keys: [['K', 'Turn the key'], ['W / S', 'Power and brake'], ['H', 'Horn: call control'], ['E', 'Secure the trains']],
      },
      createRules: ({ rescue }) => new RescueRules(rescue),
      parts: ['the yard', 'the last 250 m', 'where you called control', 'the start of the tow'],
      scenes: {
        coupled: [
          {
            lines: ['Coupled. The staff test the brakes.', 'Only yours work.'],
            weather: 'day', on: 'rescueTow', trainS: 445.47, sec: 10,
            from: [8125.4, 5.8, 14.9], to: [8127.4, 4.5, 14.3], look: [8132.2, 0, 13.3],
          },
          {
            lines: ['You walk through to the other cab.', 'Now it is two trains. Home is past two stations and down the ramp.'],
            weather: 'day', on: 'rescueTow', trainS: 445.47, sec: 12,
            from: [8050.4, 7.3, 17.1], to: [8044.4, 5.3, 16.1], look: [8097.4, 0, 14.1],
          },
        ],
      },
      outro: () => [
        {
          lines: ['Both trains are home.', 'On the line, the first train in half an hour pulls away.'],
          weather: 'day', on: 'rescueTow', trainS: 5163, sec: 14,
          from: [3724, -419.2, 6], to: [3707.5, -427.3, 3.4], look: [3662, -446.9, 2.4],
        },
      ],
    },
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
    id: 'edavapathi', name: 'Edavapathi', group: 'hard',
    line: 'Stop on wet rails.',
    place: 'Edappally to Town Hall', minutes: '10 min', skill: 'Grip',
    hard: ['The first drizzle is the slipperiest', 'Full brake makes the wheels slide', 'The stop board hides in the rain'],
    tale: 'First week of June. Everyone is looking up. The first drizzle turns the dust on the rail to paste.',
    stretch: ['EDAP', 'LSSE'],
    medals: { bronze: `${Math.ceil(EDAVAPATHI.medals.bronze * MAX_POINTS)} of ${MAX_POINTS} points`, silver: `${Math.ceil(EDAVAPATHI.medals.silver * MAX_POINTS)} points`, gold: `${Math.ceil(EDAVAPATHI.medals.gold * MAX_POINTS)} points` }, sources: [1, 2],
    play: {
      story: [
        {
          lines: ['Edappally. First week of June.', 'Everyone is looking up.'],
          weather: 'day', trainS: 10866.87, sec: 13, sky: { rain: 0, sightM: null },
          from: [10985, 13, 22], to: [10950, 10, 18], look: [10890, 0, 17], lookTo: [10890, -1, 29],
        },
        {
          lines: ['The first drizzle is the worst.', 'It turns the dust on the rail to paste.'],
          weather: 'day', trainS: 12330, trainMs: 9, sec: 13, cab: true, sky: { rain: 0.3, sightM: 500 },
          from: [12330, 10, 14], to: [12340, 7, 13], look: [12440, 0, 12],
        },
        {
          lines: ['Heavy rain washes the rail.', 'It also hides the platform.'],
          weather: 'day-rain', trainS: 15672, trainMs: 9, sec: 13, sky: { rain: 1, sightM: 78 },
          from: [15655, 11, 17.5], to: [15672, 8.5, 16], look: [15740, 0, 13],
        },
      ],
      briefing: {
        goal: 'Five stops, five kinds of rain. Stop at the board each time. The last stop counts five times as much as the first.',
        rules: [
          'The grip bar shows what the rail will hold. Ask for more, power or brake, and the wheels slide.',
          'A sliding train brakes worse, not better. Ease the lever until the wheels hold.',
          'You will not see the platform. The ATP speed on the dial knows the grip: stay under it. The train will not brake by itself.',
        ],
        keys: [['W / S', 'Power and brake'], ['X', 'Lever to 0'], ['E', 'Doors']],
      },
      setup: { from: 'EDAP', to: 'LSSE', north: false, weather: 'day', doorsOpen: true, noAutoBrake: true },
      createRules: () => new EdavapathiRules(),
      outro: (r) => [
        {
          lines: [
            'Town Hall. Everyone runs for the stairs.',
            r.medal === 'gold' ? '“Was it raining?” asks the last one off.'
              : r.medal ? 'It will rain until September. You will get better at this.' : 'It will rain again tomorrow.',
          ],
          weather: 'day-rain', trainS: 15844.03, sec: 11, sky: { rain: 0.8, sightM: 160 },
          from: [15872, -9.5, 15.3], to: [15854, -8.7, 14.9], look: [15838, -6.3, 13.9],
        },
      ],
    },
  },
  {
    id: 'corridor', name: 'Green Corridor', group: 'hard',
    line: 'Carry a heart 12 km without a stop.',
    place: 'Thrippunithura to Town Hall', minutes: '14 min', skill: 'Speed and care',
    hard: ['Eleven turns at 40 or 45 km/h', 'Five slippery slopes', 'A box that must not be shaken'],
    tale: 'What if the road were full, and the hospital 12 km away? Go fast. Keep the box still.',
    stretch: ['LSSE', 'TRPT'],
    medals: { bronze: corridorMedal('bronze'), silver: corridorMedal('silver'), gold: corridorMedal('gold') }, sources: [9, 10],
    play: {
      story: [
        {
          lines: ['What if a heart had come this far by road?', 'Thrippunithura, after rain. The roads into town are full.'],
          weather: 'day', on: 'return', trainS: 127.5, sec: 13, sky: { rain: 0, sightM: null },
          from: [27694, 4.3, 17], to: [27712, 1.8, 15.5], look: [27765, -2.2, 14],
        },
        {
          lines: ['Lisie Hospital is near Town Hall. Twelve kilometres.', 'Every signal is being cleared for you.'],
          weather: 'day', on: 'return', trainS: 127.5, sec: 12, sky: { rain: 0, sightM: null }, cue: 'heart-box',
          from: [27700, 0, 15], to: [27700, 0, 15], look: [27710, 0, 14],
        },
        {
          lines: ['Go fast. Keep the box still.', 'You will want to do both.'],
          weather: 'day', on: 'return', trainS: 4130, trainMs: 6, sec: 12, cab: true, sky: { rain: 0, sightM: null },
          from: [23700, 0, 15], to: [23700, 0, 15], look: [23600, 0, 13],
        },
      ],
      briefing: {
        goal: `Twelve kilometres to Town Hall without a stop. Gold needs ${clock(CORRIDOR.medals.gold.sec)} with the box at ${CORRIDOR.medals.gold.box} or more.`,
        rules: [
          `Five slopes are wet, and only B1 and P1 hold there. The box loses ${CORRIDOR.slideCost} for each second of wheel slide, ${CORRIDOR.fullBrakeCost} for each B3 and ${CORRIDOR.joltCost} for each automatic or emergency braking.`,
          `People stand near the edge at Vyttila, Kadavanthra and M. G. Road. Press H when you are told to, or it is ${CORRIDOR.platformKmh} km/h past the platform.`,
          `After Maharaja\u2019s College people work beside the track: ${WORK.kmh} km/h. The strip shows everything on the next ${CORRIDOR.stripM / 1000} km.`,
        ],
        keys: [['W / S', 'Power and brake'], ['X', 'Lever to 0'], ['H', 'Horn'], ['E', 'Doors, at Town Hall']],
      },
      setup: { from: 'TRPT', to: 'LSSE', north: true, weather: 'day', doorsOpen: false, nonStop: true, empty: true, alone: true },
      createRules: ({ trip }) => new CorridorRules(trip),
      parts: ['Thrippunithura', 'Vyttila'],
      outro: (r) => [
        {
          lines: r.medal
            ? ['Town Hall. The crew is already running.', r.medal === 'gold' ? 'Lisie Hospital is just past the platform, with time to spare.' : 'Lisie Hospital is just past the platform.']
            : ['Town Hall. A road ambulance is standing by.', 'The box goes on. You know this line better now.'],
          weather: 'day', on: 'return', trainS: 12158.5, sec: 13, sky: { rain: 0, sightM: null },
          from: [15700, -24, 30], to: [15740, -20, 26], look: [16090, 40, 16],
        },
      ],
    },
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
    id: 'race', name: 'Night Race', group: 'hard',
    line: 'Race your own best run.',
    place: 'Maharaja\u2019s College to Vyttila', minutes: '5 min', skill: 'Speed and wear',
    hard: ['No speed protection, and stronger motors', 'Worn wheels sway, slide and lift', 'One stop for repairs, and you choose where'],
    tale: 'The line is closed for the night. Two test trains, two tracks, five tight bends. The other train drives as you did on your best night.',
    stretch: ['MACE', 'VYTL'],
    medals: { bronze: raceClock(RACE.medals.bronze), silver: raceClock(RACE.medals.silver), gold: raceClock(RACE.medals.gold) }, sources: [16], friend: true,
    // Closed for now, like multiplayer. To bring Night Race back, remove this line.
    unavailable: true,
    play: {
      story: [
        {
          lines: ['1.30 am. The last passengers are home.', 'Two test trains stand at Maharaja\u2019s College.'],
          weather: 'night', trainS: 18220.93, sec: 13,
          from: [18268, -15, 17.5], to: [18252, -9, 15.2], look: [18214, -1.8, 13.6],
        },
        {
          lines: ['The speed protection is switched off.', 'The bends are not.'],
          weather: 'night', trainS: 18220.93, sec: 12, cab: true,
          from: [18225, 0, 15], to: [18225, 0, 15], look: [18300, 0, 13],
        },
      ],
      briefing: {
        goal: 'Be first past Vyttila. The first rival is a careful pace train; after that you race your own best run.',
        rules: [
          'Fast bends wear the wheels. Worn wheels pull less, brake less and sway at speed, even on the straight. If they lift off the rail, the train stops itself.',
          'Brake before a bend, not in it: sliding wheels get flat spots and thump. Brakes that get hot fade.',
          `Make one stop for repairs, at Ernakulam South (${RACE.repairSec.ERNS} s), Kadavanthra (${RACE.repairSec.KDVN} s) or Elamkulam (${RACE.repairSec.ELMK} s). The closer to the mark, the more is put right. No stop adds ${RACE.noStopSec} s.`,
        ],
        keys: [['W / S', 'Power and brake'], ['E', 'Doors open: repairs']],
      },
      setup: { from: 'MACE', to: 'VYTL', north: false, weather: 'night', doorsOpen: false, empty: true, alone: true, closed: true, unprotected: true },
      createRules: ({ blue, stations, ghosts }) => new RaceRules(bendsOf(blue), ghosts.best ?? paceGhost(blue, stations), ghosts),
    },
  },
  {
    id: 'greymorning', name: 'Grey Morning', group: 'hard',
    line: 'Bring them out of the smoke.',
    place: 'Infopark to Civil Station Jn', minutes: '12 min', skill: 'Driving blind',
    hard: ['You see 45 metres of track, no more', 'The protection shows your speed but does not brake', 'Every second with the doors open lets smoke in'],
    tale: '6 March 2023. The waste plant at Brahmapuram has burned for four days, two kilometres from Infopark.',
    stretch: ['INFO', 'CVSJ'], sources: [17, 18, 19],
    medals: {
      bronze: `${GREY.medals.bronze.people} of ${EVERYBODY} people out`,
      silver: `${GREY.medals.silver.people}, and ${GREY.medals.silver.air}% clean air`,
      gold: `${GREY.medals.gold.people}, and ${GREY.medals.gold.air}% clean air`,
    },
    play: {
      story: [
        {
          lines: ["Monday, 6 March 2023. There's smoke everywhere!"],
          weather: 'day', on: 'pinkReturn', trainS: 649.4, sec: 14, sky: { rain: 0, sightM: 230, smoke: 0.8 },
          from: [775, 34, 36], to: [745, 26, 27], look: [630, 0, 14],
        },
        {
          lines: ['Two kilometres from here, two hundred people are fighting a fire inside a hill of waste.'],
          weather: 'day', on: 'pinkReturn', trainS: 649.4, sec: 14, sky: { rain: 0, sightM: 300, smoke: 0.72 },
          from: [500, 0, 112], to: [480, 0, 122], look: [200, -200, 48],
        },
        {
          lines: ['There was no Pink Line that morning.', 'This is the train that could have run.'],
          weather: 'day', on: 'pinkReturn', trainS: 649.4, trainMs: 4, sec: 14, sky: { rain: 0, sightM: 75, smoke: 1 },
          from: [728, -4.6, 16.2], to: [724, -4.2, 15], look: [690, 0, 14],
        },
        {
          lines: ['The night shift at Infopark wants to go home.'],
          weather: 'day', on: 'pinkReturn', trainS: 649.4, sec: 14, sky: { rain: 0, sightM: 60, smoke: 1 },
          from: [600, -4.4, 15.5], to: [612, -4.4, 15.3], look: [650, -2.6, 14.3],
        },
      ],
      briefing: {
        goal: 'Four stops to Civil Station Junction. Bring out as many people as you can, and keep the air in the coaches clean.',
        rules: [
          'You can see only 45 metres ahead. From 30 km/h, the train needs 35 metres to stop.',
          'Sound the horn near a platform. The guard there answers with a whistle. Come in at the safe speed: people at the edge cannot see you.',
          'People are still on the stairs when the doors open. Wait for them, but smoke comes in all the while.',
          'There is a slow train somewhere ahead.',
        ],
        keys: [['H', 'Horn'], ['E', 'Doors'], ['S', 'Brake']],
      },
      setup: { from: 'INFO', to: 'CVSJ', north: false, weather: 'day', doorsOpen: true, noAutoBrake: true, alone: true },
      createRules: () => new GreyMorningRules(),
      trueStory: {
        words: ['The firefighters stayed for nearly two weeks.', 'Many of them were ill. Most of us never learned their names.'],
        facts: [
          { text: 'The waste plant at Brahmapuram caught fire on 2 March 2023, at about 4 pm.', source: 17 },
          { text: 'On the night of 4 March, a resident near Infopark could see about two feet.', source: 18 },
          { text: 'In the first week, more than 120 firefighters, 30 fire engines and two Navy helicopters fought it. At least 20 of them fell ill.', source: 19 },
        ],
        shot: {
          lines: [], weather: 'day', on: 'pinkReturn', trainS: 649.4, sec: 20, sky: { rain: 0, sightM: 90, smoke: 1 },
          from: [745, -12, 24], to: [735, -12, 22], look: [640, 0, 14],
        },
      },
    },
  },
];

/** Not finished yet: shown only while developing. */
export const DRAFTS: ChallengeInfo[] = [];

/** Medals that can be won in all, each silver counting as two and each gold as three. */
export const MEDAL_TOTAL = CHALLENGES.filter((c) => c.medals).length * 3;

export const challenge = (id: ChallengeId): ChallengeInfo => (CHALLENGES.find((c) => c.id === id) ?? DRAFTS.find((c) => c.id === id))!;

/** The next one that can be played, in the order they are listed. `open` leaves out those that are still locked. */
export function nextChallenge(id: ChallengeId, open: (id: ChallengeId) => boolean = () => true): ChallengeInfo | null {
  const i = CHALLENGES.findIndex((c) => c.id === id);
  return CHALLENGES.slice(i + 1).find((c) => c.play && !c.unavailable && open(c.id)) ?? null;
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
  { n: 16, title: 'Onmanorama, the railway crossing at Ernakulam South, 22 July 2019', url: 'https://www.onmanorama.com/news/kerala/2019/07/22/kochi-metro-complete-trial-run-canteliver-bridge.html' },
  { n: 17, title: 'Onmanorama, 4 March 2023', url: 'https://www.onmanorama.com/news/kerala/2023/03/04/brahmapuram-waste-plant-fire-flames-smoke.html' },
  { n: 18, title: 'The News Minute, 6 March 2023', url: 'https://www.thenewsminute.com/article/can-t-sleep-due-smell-burning-rubber-residents-affected-brahmapuram-fire-174155' },
  { n: 19, title: 'Gulf News, 9 March 2023', url: 'https://gulfnews.com/world/asia/india/kerala-waste-dump-fire-all-you-want-to-know-about-it-1.1678288387342' },
];
