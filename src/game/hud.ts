/**
 * Kōlea Bay HUD.
 *
 * One DOM overlay, one canvas (the radar) and no external assets. Everything is
 * driven by `hudstate.ts`, so any system can push a notification, add a blip or
 * raise the wanted level without knowing this file exists.
 *
 * The radar is drawn in world space each frame: rotate the whole street grid by the
 * player's heading, clip it to a circle, then stamp blips and the player arrow on
 * top. That keeps the map honest — a road on the radar is the road under the car.
 */
import './hud.css';
import { blips, hud, type Blip } from './hudstate';
import { BLOCKS, PLATFORM, ROAD_RECTS, ROADS } from '../world/cityplan';

export interface HudView {
  x: number;
  z: number;
  yaw: number;
  inVehicle: boolean;
  speedKmh: number;
}

export interface Hud {
  update(dt: number, view: HudView): void;
  dispose(): void;
  flash(text: string): void;
}

const TAU = Math.PI * 2;
/** World metres from the centre of the radar to its rim. */
const MAP_RADIUS_M = 108;
const SPEED_MAX = 200;
const STARS = 5;

export function createHud(container: HTMLElement): Hud {
  const root = document.createElement('div');
  root.className = 'khud';
  root.innerHTML = `
    <div class="khud__map">
      <div class="khud__dish">
        <canvas class="khud__canvas"></canvas>
      </div>
      <div class="khud__street khud__panel"></div>
    </div>

    <div class="khud__status khud__panel">
      <div class="khud__stars" aria-hidden="true">
        ${Array.from({ length: STARS }, () => '<span>☆</span>').join('')}
      </div>
      <div class="khud__cash"><i>$</i><b class="khud__cashnum">0</b></div>
      <div class="khud__bar"><i></i></div>
    </div>

    <div class="khud__mission khud__panel">
      <div class="khud__mission-head">
        <span class="khud__mission-title"></span>
        <span class="khud__mission-time"></span>
      </div>
      <div class="khud__mission-obj"></div>
    </div>

    <div class="khud__speedo">
      <div class="khud__dial">
        <svg class="khud__gauge" viewBox="0 0 120 120" aria-hidden="true">
          <g class="khud__ticks"></g>
          <path class="khud__arc khud__arc--track"
            d="M 27.5 92.5 A 46 46 0 1 1 92.5 92.5" pathLength="100" />
          <path class="khud__arc khud__arc--fill"
            d="M 27.5 92.5 A 46 46 0 1 1 92.5 92.5" pathLength="100" />
        </svg>
        <div class="khud__core">
          <b class="khud__kmh">0</b>
          <span class="khud__unit">km/h</span>
        </div>
      </div>
      <div class="khud__vehicle"></div>
      <div class="khud__radio"></div>
    </div>

    <div class="khud__foot khud__panel is-off">
      <span class="khud__dot"></span>on foot
    </div>

    <div class="khud__toast khud__panel"></div>
    <div class="khud__prompt khud__panel">
      <span class="khud__key"></span>
      <span class="khud__action"></span>
    </div>
  `;
  container.appendChild(root);

  const q = <T extends Element>(sel: string): T => {
    const el = root.querySelector(sel);
    if (!el) throw new Error(`HUD element missing: ${sel}`);
    return el as unknown as T;
  };

  const canvas = q<HTMLCanvasElement>('.khud__canvas');
  const canvasCtx = canvas.getContext('2d');
  if (!canvasCtx) throw new Error('HUD needs a 2D context');
  const ctx: CanvasRenderingContext2D = canvasCtx;

  const streetEl = q<HTMLDivElement>('.khud__street');
  const starsEl = q<HTMLDivElement>('.khud__stars');
  const starEls = Array.from(starsEl.querySelectorAll('span'));
  const cashEl = q<HTMLDivElement>('.khud__cash');
  const cashNum = q<HTMLElement>('.khud__cashnum');
  const barFill = q<HTMLElement>('.khud__bar i');

  const missionEl = q<HTMLDivElement>('.khud__mission');
  const missionTitle = q<HTMLElement>('.khud__mission-title');
  const missionObj = q<HTMLElement>('.khud__mission-obj');
  const missionTime = q<HTMLElement>('.khud__mission-time');

  const speedoEl = q<HTMLDivElement>('.khud__speedo');
  const footEl = q<HTMLDivElement>('.khud__foot');
  const kmhEl = q<HTMLElement>('.khud__kmh');
  const arcFill = q<SVGPathElement>('.khud__arc--fill');
  const vehicleEl = q<HTMLElement>('.khud__vehicle');
  const radioEl = q<HTMLElement>('.khud__radio');

  const promptEl = q<HTMLDivElement>('.khud__prompt');
  const keyEl = q<HTMLElement>('.khud__key');
  const actionEl = q<HTMLElement>('.khud__action');
  const toastEl = q<HTMLDivElement>('.khud__toast');

  // Dial tick marks, generated once.
  {
    const ticks = q<SVGGElement>('.khud__ticks');
    let markup = '';
    for (let i = 0; i <= 10; i++) {
      const ang = ((135 + 27 * i) * Math.PI) / 180;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const x1 = (60 + cos * 51.5).toFixed(2);
      const y1 = (60 + sin * 51.5).toFixed(2);
      const x2 = (60 + cos * 55).toFixed(2);
      const y2 = (60 + sin * 55).toFixed(2);
      markup += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`;
    }
    ticks.innerHTML = markup;
  }

  /* ------------------------------------------------------------- canvas size */

  let mapPx = 0;
  let mapDpr = 1;
  const resize = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width ?? 0;
    if (!width) return;
    mapPx = width;
    mapDpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * mapDpr));
    canvas.height = Math.max(1, Math.round(width * mapDpr));
  });
  resize.observe(canvas);

  /* ------------------------------------------------------------------ state */

  let pulse = 0;
  let lastCash = -1;
  let lastHealth = -1;
  let lastWanted = -1;
  let lastMissionKey = '';
  let lastPrompt = '';
  let lastToast = '';
  let lastStreet = '';
  let lastSpeed = -1;
  let lastInCar: boolean | null = null;
  let lastVehicle = '';
  let lastRadio = '';
  let flashText = '';
  let flashUntil = 0;
  let bumpTimer = 0;

  /* -------------------------------------------------------------- utilities */

  function streetAt(x: number, z: number): string {
    const block = BLOCKS.find((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);
    if (block?.kind === 'park') return 'Kōlea Park';
    if (block?.kind === 'civic') return 'Civic Center';

    let best = '';
    let bestDist = 34;
    for (const road of ROADS) {
      if (road.axis === 'x') {
        if (x < road.from - 8 || x > road.to + 8) continue;
        const d = Math.abs(z - road.center);
        if (d < bestDist) {
          bestDist = d;
          best = road.name;
        }
      } else {
        if (z < road.from - 8 || z > road.to + 8) continue;
        const d = Math.abs(x - road.center);
        if (d < bestDist) {
          bestDist = d;
          best = road.name;
        }
      }
    }
    return best;
  }

  function formatClock(seconds: number): string {
    const s = Math.max(0, Math.ceil(seconds));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  /* ------------------------------------------------------------------ radar */

  function drawRadar(view: HudView): void {
    if (mapPx <= 0) return;
    const size = mapPx;
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2;
    const k = r / MAP_RADIUS_M;
    const cos = Math.cos(view.yaw);
    const sin = Math.sin(view.yaw);

    ctx.setTransform(mapDpr, 0, 0, mapDpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.clip();

    // Land under everything, then the bay and the beach.
    ctx.fillStyle = '#3d4a3d';
    ctx.fillRect(0, 0, size, size);

    // Screen right is world (-cos, sin): the camera looks along (sin, cos), so a
    // mirrored matrix here would put north on the wrong side of the radar.
    const a = -cos * k;
    const c = sin * k;
    const b = -sin * k;
    const d = -cos * k;
    const e = cx - a * view.x - c * view.z;
    const f = cy - b * view.x - d * view.z;
    ctx.setTransform(mapDpr * a, mapDpr * b, mapDpr * c, mapDpr * d, mapDpr * e, mapDpr * f);

    ctx.fillStyle = '#17485c';
    ctx.fillRect(-1400, 146, 2800, 1400);
    ctx.fillStyle = '#c8b287';
    ctx.fillRect(-1400, 94, 2800, 52);

    // City shelf.
    ctx.fillStyle = '#2b3732';
    ctx.fillRect(PLATFORM.x0, PLATFORM.z0, PLATFORM.x1 - PLATFORM.x0, PLATFORM.z1 - PLATFORM.z0);

    // A faint survey grid, so the map has texture without noise.
    ctx.strokeStyle = 'rgba(246, 231, 203, 0.055)';
    ctx.lineWidth = 1 / k;
    ctx.beginPath();
    for (let gx = -300; gx <= 300; gx += 50) {
      ctx.moveTo(gx, -80);
      ctx.lineTo(gx, 170);
    }
    for (let gz = -80; gz <= 170; gz += 50) {
      ctx.moveTo(-300, gz);
      ctx.lineTo(300, gz);
    }
    ctx.stroke();

    // Park first, then every block, then the streets on top.
    ctx.fillStyle = '#2e4a30';
    for (const block of BLOCKS) {
      if (block.kind !== 'park') continue;
      ctx.fillRect(block.x0, block.z0, block.x1 - block.x0, block.z1 - block.z0);
    }

    ctx.fillStyle = '#3a463f';
    ctx.strokeStyle = 'rgba(246, 231, 203, 0.06)';
    ctx.lineWidth = 1.2 / k;
    for (const block of BLOCKS) {
      ctx.fillRect(block.x0, block.z0, block.x1 - block.x0, block.z1 - block.z0);
      ctx.strokeRect(block.x0, block.z0, block.x1 - block.x0, block.z1 - block.z0);
    }

    ctx.fillStyle = '#6f7569';
    for (const road of ROAD_RECTS) {
      ctx.fillRect(road.x0, road.z0, road.x1 - road.x0, road.z1 - road.z0);
    }

    // Seawall line: the only edge that matters when you are driving fast.
    ctx.strokeStyle = 'rgba(255, 242, 214, 0.24)';
    ctx.lineWidth = 1.8 / k;
    ctx.beginPath();
    ctx.moveTo(-124, 96);
    ctx.lineTo(124, 96);
    ctx.stroke();

    // Blips and the player, back in screen space.
    ctx.setTransform(mapDpr, 0, 0, mapDpr, 0, 0);

    for (const blip of blips) drawBlip(blip, view, cx, cy, r, k, cos, sin);

    // Player arrow, always dead centre and always pointing up.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(0, -8.5);
    ctx.lineTo(5.6, 6.2);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-5.6, 6.2);
    ctx.closePath();
    ctx.fillStyle = '#f8ecd6';
    ctx.strokeStyle = 'rgba(6, 16, 18, 0.9)';
    ctx.lineWidth = 1.6;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Vignette inside the rim.
    const shade = ctx.createRadialGradient(cx, cy, r * 0.52, cx, cy, r);
    shade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(1, 'rgba(3, 10, 12, 0.55)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, size, size);

    ctx.restore();

    // Ring, ticks, north marker.
    ctx.setTransform(mapDpr, 0, 0, mapDpr, 0, 0);
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * TAU;
      const major = i % 6 === 0;
      const outer = r - 1.5;
      const inner = major ? r - 9 : r - 5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * outer, cy + Math.sin(ang) * outer);
      ctx.lineTo(cx + Math.cos(ang) * inner, cy + Math.sin(ang) * inner);
      ctx.strokeStyle = major ? 'rgba(246, 231, 203, 0.5)' : 'rgba(246, 231, 203, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1, 0, TAU);
    ctx.strokeStyle = 'rgba(246, 231, 203, 0.3)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(246, 231, 203, 0.75)';
    ctx.fillText('N', cx - sin * (r - 17), cy + cos * (r - 17));
  }

  function drawBlip(
    blip: Blip,
    view: HudView,
    cx: number,
    cy: number,
    r: number,
    k: number,
    cos: number,
    sin: number,
  ): void {
    const dx = blip.x - view.x;
    const dz = blip.z - view.z;
    let sx = cx + (-dx * cos + dz * sin) * k;
    let sy = cy - (dx * sin + dz * cos) * k;

    const ox = sx - cx;
    const oy = sy - cy;
    const dist = Math.hypot(ox, oy);
    const limit = r - 11;
    if (dist > limit && dist > 0.001) {
      sx = cx + (ox / dist) * limit;
      sy = cy + (oy / dist) * limit;
    }

    if (blip.kind === 'police') {
      const glow = 0.55 + Math.sin(pulse * 5) * 0.2;
      ctx.beginPath();
      ctx.arc(sx, sy, 7.5, 0, TAU);
      ctx.fillStyle = `rgba(130, 203, 230, ${0.16 + glow * 0.18})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, 3.4, 0, TAU);
      ctx.fillStyle = '#8fd4ee';
      ctx.strokeStyle = 'rgba(6, 16, 18, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();
      return;
    }

    if (blip.kind === 'mission' || blip.kind === 'objective') {
      if (blip.pulse || blip.kind === 'objective') {
        const s = 1 + Math.sin(pulse * 4) * 0.22;
        ctx.beginPath();
        ctx.arc(sx, sy, 9 * s, 0, TAU);
        ctx.strokeStyle = 'rgba(240, 181, 74, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#f2b64b';
      ctx.strokeStyle = 'rgba(8, 18, 20, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(-4.2, -4.2, 8.4, 8.4);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.arc(sx, sy, 3, 0, TAU);
    ctx.fillStyle = '#a8d8a0';
    ctx.strokeStyle = 'rgba(6, 16, 18, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.fill();
    ctx.stroke();
  }

  /* ------------------------------------------------------------------- sync */

  function sync(view: HudView): void {
    // Wallet.
    if (hud.cash !== lastCash) {
      cashNum.textContent = hud.cash.toLocaleString('en-US');
      if (lastCash >= 0 && hud.cash !== lastCash) {
        cashEl.classList.add('is-bump');
        window.clearTimeout(bumpTimer);
        bumpTimer = window.setTimeout(() => cashEl.classList.remove('is-bump'), 220);
      }
      lastCash = hud.cash;
    }

    // Health.
    const hp = Math.max(0, Math.min(100, hud.health));
    if (hp !== lastHealth) {
      barFill.style.width = `${hp}%`;
      const hue = 6 + (hp / 100) * 132;
      barFill.style.backgroundColor = `hsl(${hue.toFixed(1)} 62% 52%)`;
      lastHealth = hp;
    }

    // Wanted stars.
    if (hud.wanted !== lastWanted) {
      for (let i = 0; i < starEls.length; i++) {
        const on = i < hud.wanted;
        starEls[i].textContent = on ? '★' : '☆';
        starEls[i].classList.toggle('on', on);
      }
      starsEl.classList.toggle('is-hot', hud.wanted > 0);
      lastWanted = hud.wanted;
    }

    // Mission.
    const missionKey = `${hud.missionTitle}\u0000${hud.missionObjective}\u0000${
      hud.missionTime ?? ''
    }`;
    if (missionKey !== lastMissionKey) {
      const active = !!hud.missionTitle;
      missionEl.classList.toggle('is-on', active);
      missionTitle.textContent = hud.missionTitle;
      missionObj.textContent = hud.missionObjective;
      if (hud.missionTime === null || Number.isNaN(hud.missionTime)) {
        missionTime.textContent = '';
        missionTime.style.display = 'none';
        missionTime.classList.remove('is-low');
      } else {
        missionTime.style.display = '';
        missionTime.textContent = formatClock(hud.missionTime);
        missionTime.classList.toggle('is-low', hud.missionTime <= 10);
      }
      lastMissionKey = missionKey;
    }

    // Speedometer, or the on-foot pill.
    const inCar = view.inVehicle;
    if (inCar !== lastInCar) {
      speedoEl.classList.toggle('is-off', !inCar);
      footEl.classList.toggle('is-off', inCar);
      lastInCar = inCar;
    }
    if (inCar) {
      const kmh = Math.max(0, Math.round(view.speedKmh));
      if (kmh !== lastSpeed) {
        kmhEl.textContent = String(kmh);
        const t = Math.min(1, kmh / SPEED_MAX);
        arcFill.style.strokeDashoffset = String(100 - t * 100);
        arcFill.style.stroke = kmh > 140 ? '#e2604f' : '#f0b54a';
        lastSpeed = kmh;
      }
      const vehicle = hud.vehicleName || 'Vehicle';
      if (vehicle !== lastVehicle) {
        vehicleEl.textContent = vehicle;
        lastVehicle = vehicle;
      }
      const radio = hud.radio ? `Radio · ${hud.radio}` : '';
      if (radio !== lastRadio) {
        radioEl.textContent = radio;
        lastRadio = radio;
      }
    }

    // Radar.
    drawRadar(view);
    const street = streetAt(view.x, view.z);
    if (street !== lastStreet) {
      streetEl.textContent = street;
      lastStreet = street;
    }

    // Interaction prompt.
    if (hud.prompt !== lastPrompt) {
      lastPrompt = hud.prompt;
      if (!lastPrompt) {
        promptEl.classList.remove('is-on');
      } else {
        const match = lastPrompt.match(/^([A-Za-z0-9]{1,3})\s*(?:—|-|:)\s*(.+)$/);
        const key = match ? match[1] : '';
        const action = match ? match[2] : lastPrompt;
        keyEl.textContent = key;
        keyEl.classList.toggle('is-on', !!key);
        actionEl.textContent = action;
        promptEl.classList.add('is-on');
      }
    }

    // Toast / flash.
    const now = performance.now();
    const message =
      flashUntil > now ? flashText : hud.toastUntil > now ? hud.toastText : '';
    if (message !== lastToast) {
      lastToast = message;
      toastEl.textContent = message;
      toastEl.classList.toggle('is-on', !!message);
    }
  }

  /* -------------------------------------------------------------------- api */

  const api: Hud = {
    update(dt: number, view: HudView) {
      pulse += dt;
      root.classList.toggle('is-live', !!hud.live);
      if (!hud.live) return;
      sync(view);
    },
    dispose() {
      resize.disconnect();
      window.clearTimeout(bumpTimer);
      root.remove();
    },
    flash(text: string) {
      flashText = text;
      flashUntil = performance.now() + 2600;
    },
  };

  return api;
}
