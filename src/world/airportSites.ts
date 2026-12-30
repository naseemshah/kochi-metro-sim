// SPDX-License-Identifier: GPL-3.0-or-later
//
// Highlighted real-world buildings, hotels, institutions, showrooms, brands and terminals
// along the proposed Phase 3 Aluva -> Airport corridor. Coordinates are derived from OpenStreetMap
// (ODbL) ways/nodes projected into simulator coordinates; hidden facades & heights are estimated.
export interface AirportSite {
  key: string;
  /** Chainage along the Aluva -> Airport centreline (m). */
  c: number;
  /** Signed lateral offset from centreline (m, positive = right of forward heading). */
  right: number;
  /** Building height above street level (m). */
  h: number;
  /** OpenStreetMap way ID when a mapped building polygon exists in airport_corridor.json. */
  way?: number;
  /** Optional OSM way ID to suppress from generic buildings when using `size` instead. */
  clearWay?: number;
  /** Estimated frontage width & depth (m) used when no building polygon is mapped. */
  size: readonly [number, number];
  /** Optional extra yaw twist (rad) relative to facing the line. */
  turn?: number;
  /** Extra clear margin round the building (m). */
  pad?: number;
}

export const AIRPORT_SITES: readonly AirportSite[] = [
  // --- Aluva -> Thottakkattukara (Periyar north bank & Seminary corridor) ---
  { key: 'vivanta', c: 870, right: -48, h: 38, size: [42, 24], pad: 4 },
  { key: 'suzuki', c: 640, right: 48, h: 9.5, way: 935271543, size: [26, 36], pad: 3 },
  { key: 'ather', c: 1700, right: 34, h: 8.5, way: 1354947072, size: [22, 16], pad: 3 },
  { key: 'seminary', c: 1960, right: -163, h: 16, size: [110, 62], turn: 0.15, pad: 8 },

  // --- Kunnampuram -> Parambayam (NH 544 Auto Showroom Row & Fortune Hotel) ---
  { key: 'ats_honda', c: 2595, right: -34, h: 9, size: [28, 18], pad: 3 },
  { key: 'brd_carworld', c: 3025, right: -43, h: 10.5, size: [28, 22], pad: 3 },
  { key: 'mgf_hyundai', c: 3210, right: 30, h: 10, size: [36, 20], pad: 3 },
  { key: 'incheon_kia', c: 4165, right: -37, h: 10.5, size: [38, 20], pad: 3 },
  { key: 'fortune_itc', c: 4495, right: 52, h: 22, way: 1460358050, size: [46, 32], pad: 4 },

  // --- Nedumbassery -> Athani (BharatBenz, Hotel Al-Reem, Airport hotels & multiplex) ---
  { key: 'bharatbenz', c: 4854, right: -61, h: 11, clearWay: 583843345, size: [34, 24], pad: 4 },
  { key: 'al_reem', c: 5230, right: 34, h: 11.5, size: [32, 22], pad: 3.5 },
  { key: 'airport_grande', c: 6025, right: 179, h: 21, way: 1460337052, size: [42, 28], pad: 4 },
  { key: 'airlink_castle', c: 6315, right: 40, h: 17, size: [24, 22], pad: 3.5 },
  { key: 'carnival', c: 7755, right: 32, h: 15, size: [42, 26], pad: 4 },

  // --- Kariyad -> Nedumbassery Airport Tunnel Surface Complex (CIAL Convention, Courtyard, Taj, Flora) ---
  { key: 'cial_convention', c: 9140, right: 149, h: 15, way: 254109741, size: [74, 52], pad: 6 },
  { key: 'courtyard_marriott', c: 9855, right: -159, h: 22, size: [58, 34], pad: 5 },
  { key: 'taj_airport', c: 10595, right: -185, h: 21, way: 801957595, size: [64, 34], pad: 5 },
  { key: 'flora_airport', c: 10745, right: -273, h: 24, way: 583876537, size: [42, 54], pad: 5 },
];
