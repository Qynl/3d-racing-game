/**
 * The live HUD state. Everything that wants to show something on screen writes here;
 * the HUD reads it once per frame. No DOM in this file, so game systems can import it
 * without dragging in the interface.
 */

export type BlipKind = 'mission' | 'police' | 'shop' | 'objective';

export interface Blip {
  x: number;
  z: number;
  kind: BlipKind;
  label?: string;
  /** Optional rotating marker (missions use this). */
  pulse?: boolean;
}

export const hud = {
  cash: 750,
  health: 100,
  wanted: 0,
  radio: '',
  inVehicle: false,
  vehicleName: '',
  speedKmh: 0,
  missionTitle: '' as string,
  missionObjective: '' as string,
  missionTime: null as number | null,
  prompt: '' as string,
  toastText: '' as string,
  toastUntil: 0,
  /** Set once the player has entered the world. */
  live: false,
  /** Notoriety ticks up with reckless driving; police use it. */
  heat: 0,
};

export const blips: Blip[] = [];

let toastTimer: number | null = null;

export function toast(text: string, ms = 3000): void {
  hud.toastText = text;
  hud.toastUntil = performance.now() + ms;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (performance.now() >= hud.toastUntil) hud.toastText = '';
  }, ms + 40);
}

export function addCash(n: number): void {
  hud.cash = Math.max(0, Math.round(hud.cash + n));
}

export function damage(amount: number): void {
  hud.health = Math.max(0, hud.health - amount);
}

export function setWanted(stars: number): void {
  hud.wanted = Math.max(0, Math.min(5, Math.round(stars)));
}

export function addBlip(blip: Blip): () => void {
  blips.push(blip);
  return () => {
    const i = blips.indexOf(blip);
    if (i >= 0) blips.splice(i, 1);
  };
}

export function clearBlips(kind?: BlipKind): void {
  for (let i = blips.length - 1; i >= 0; i--) {
    if (!kind || blips[i].kind === kind) blips.splice(i, 1);
  }
}

/** Cash formatted the way the HUD wants it. */
export function cashText(): string {
  return `$${hud.cash.toLocaleString('en-US')}`;
}
