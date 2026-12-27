// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { PinkPlan } from './pinkPlan';
export interface PinkLandmarks {
  group: THREE.Group;
  update: (c: number) => void;
  setWeather: (mode: WeatherMode) => void;
  dispose: () => void;
}
export function buildPinkLandmarks(_plan: PinkPlan, _heightAt: (x: number, z: number) => number): PinkLandmarks {
  return { group: new THREE.Group(), update: () => {}, setWeather: () => {}, dispose: () => {} };
}
