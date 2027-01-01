// SPDX-License-Identifier: GPL-3.0-or-later
//
// Every key of an ordinary ride, once, for the three places that list them: the panel beside the small
// map, the first screen and the settings. Keys of a single challenge are in its briefing.

export interface KeyRow {
  key: string;
  /** Another key for the same thing. */
  or?: string;
  does: string;
  /** In a word, for the panel beside the small map. Rows without one are left out there. */
  short?: string;
}

/** The panel fills its columns from the top in this order, four to a column. */
export const KEY_LIST: readonly KeyRow[] = [
  { key: 'W', or: '↑', does: 'More power, or less brake', short: 'Power' },
  { key: 'S', or: '↓', does: 'More brake, or less power', short: 'Brake' },
  { key: 'X', does: 'Coast', short: 'Coast' },
  { key: 'Space', does: 'Emergency brake', short: 'Emergency' },
  { key: 'K', does: 'Turn the key, to start from the yard', short: 'Key' },
  { key: 'E', does: 'Open or close the doors', short: 'Doors' },
  { key: 'H', does: 'Horn', short: 'Horn' },
  { key: 'A', does: 'Let the train drive itself, or take over', short: 'Autopilot' },
  { key: 'R', does: 'Reverse, when stopped', short: 'Reverse' },
  { key: 'C', does: 'Change the view', short: 'View' },
  { key: 'V', does: 'Look down at the desk, and up again', short: 'Desk' },
  { key: 'Esc', does: 'Pause and settings', short: 'Pause' },
  { key: '←', or: '→', does: 'Look round the cab' },
  { key: 'G', does: 'Open the big map' },
  { key: 'M', does: 'Sound on or off' },
  { key: '1', or: '2', does: 'Choose the line at JLN Stadium' },
];

/** As in "W or ↑". */
export const keyNames = ({ key, or }: KeyRow): string => (or ? `${key} or ${or}` : key);
