/**
 * Missions.
 *
 * Three repeatable jobs around Kōlea Bay, each with a marker you stand in and press E:
 * a three-drop delivery, a taxi fare across town and a five-gate coastal sprint.
 * Nothing here knows how the player moves or whether they are in a car — the caller
 * reports position, speed and `inVehicle` once a frame and the mission layer does the
 * rest. All of the world geometry it draws is additive, unlit and cheap.
 *
 * Gate coordinates are snapped onto the asphalt with `nearestRoad` so a checkpoint can
 * never end up inside a shop; markers sit on the pavement so they are always walkable.
 */
import * as THREE from 'three';
import { addBlip, addCash, hud, toast } from './hudstate';
import { citySurfaceAt } from '../world/cityroads';
import { nearestRoad } from '../world/cityplan';
import type { Heightfield } from '../world/heightfield';

export interface MissionView {
  x: number;
  z: number;
  inVehicle: boolean;
  speed: number;
}

export interface MissionSystem {
  group: THREE.Group;
  update(dt: number, view: MissionView): void;
  /** E pressed: start the mission whose marker you stand in, or abort the active one. */
  interact(): boolean;
  readonly marker: { x: number; z: number } | null;
  readonly active: boolean;
}

const MARKER_RADIUS = 2.6;
const GATE_RADIUS = 7;
const COOLDOWN_SUCCESS = 20;
const COOLDOWN_FAIL = 8;

interface GateDef {
  x: number;
  z: number;
  label: string;
}

interface MissionDef {
  id: string;
  title: string;
  objective: string;
  marker: { x: number; z: number };
  time: number;
  reward: number;
  needsCar: boolean;
  color: number;
  gates: GateDef[];
}

interface ActiveRun {
  def: MissionDef;
  gate: number;
  timeLeft: number;
}

/* --------------------------------------------------------------- definitions */

const MISSIONS: MissionDef[] = [
  {
    id: 'delivery',
    title: 'Special Delivery',
    objective: 'Three drops around town. Ninety seconds.',
    marker: { x: -24, z: 41 },
    time: 90,
    reward: 650,
    needsCar: false,
    color: 0x62e6ff,
    gates: [
      { x: -96, z: 0, label: 'Koa & Hibiscus' },
      { x: 48, z: 48, label: 'Main & Trade Wind' },
      { x: -48, z: 84, label: 'Ocean & Palms Court' },
    ],
  },
  {
    id: 'taxi',
    title: 'Taxi Fare',
    objective: 'Pick up the fare and run them across town.',
    marker: { x: -8, z: 78.4 },
    time: 75,
    reward: 400,
    needsCar: true,
    color: 0xffc857,
    gates: [{ x: -92, z: 84, label: 'Harbour end of Ocean Drive' }],
  },
  {
    id: 'sunset',
    title: 'Sunset Run',
    objective: 'Five gates along the coast. Beat the clock.',
    marker: { x: 58, z: 78.4 },
    time: 105,
    reward: 900,
    needsCar: true,
    color: 0xff7a5c,
    gates: [
      { x: 96, z: 84, label: 'Ocean & Coconut Row' },
      { x: 96, z: 48, label: 'Coconut & Main' },
      { x: 0, z: 48, label: 'Main & Kōlea Road' },
      { x: -48, z: 84, label: 'Ocean & Palms Court' },
      { x: 48, z: 84, label: 'Ocean & Trade Wind' },
    ],
  },
];

const DEFS: MissionDef[] = MISSIONS.map((def) => ({
  ...def,
  gates: def.gates.map((g) => {
    const p = nearestRoad(g.x, g.z);
    return { x: p.x, z: p.z, label: g.label };
  }),
}));

/* -------------------------------------------------------------------- visual */

interface MarkerVisual {
  group: THREE.Group;
  ring: THREE.Mesh;
  inner: THREE.Mesh;
  shaft: THREE.Mesh;
  shaftMat: THREE.MeshBasicMaterial;
  icon: THREE.Mesh;
  phase: number;
}

function makeMarker(color: number, phase: number): MarkerVisual {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.075, 8, 48), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.09;
  group.add(ring);

  const inner = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.04, 6, 36), ringMat);
  inner.rotation.x = -Math.PI / 2;
  inner.position.y = 0.13;
  group.add(inner);

  const shaftMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.42, 5, 24, 1, true), shaftMat);
  shaft.position.y = 2.5;
  group.add(shaft);

  const icon = new THREE.Mesh(
    new THREE.ConeGeometry(0.34, 0.78, 4),
    new THREE.MeshBasicMaterial({ color: 0xfff4d6, transparent: true, opacity: 0.95 }),
  );
  icon.rotation.x = Math.PI;
  icon.rotation.y = Math.PI / 4;
  icon.position.y = 4.1;
  group.add(icon);

  return { group, ring, inner, shaft, shaftMat, icon, phase };
}

interface GateVisual {
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  pillar: THREE.Mesh;
  pillarMat: THREE.MeshBasicMaterial;
  arrow: THREE.Mesh;
}

function makeGate(): GateVisual {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x9ff4ff,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(GATE_RADIUS, 0.16, 8, 56), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  group.add(ring);

  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0x9ff4ff,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const pillar = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 1, 32, 1, true),
    pillarMat,
  );
  // Unit cylinder scaled at runtime: radius = GATE_RADIUS, height 11 m.
  pillar.geometry.translate(0, 0.5, 0);
  pillar.scale.set(GATE_RADIUS, 11, GATE_RADIUS);
  group.add(pillar);

  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.5, 1.1, 4),
    new THREE.MeshBasicMaterial({ color: 0xd9fbff, transparent: true, opacity: 0.85 }),
  );
  arrow.rotation.x = Math.PI;
  arrow.rotation.y = Math.PI / 4;
  arrow.position.y = 9.4;
  group.add(arrow);

  return { group, ring, ringMat, pillar, pillarMat, arrow };
}

/* --------------------------------------------------------------------- build */

export function createMissions(scene: THREE.Scene, hf: Heightfield): MissionSystem {
  const group = new THREE.Group();
  group.name = 'missions';
  scene.add(group);

  const groundY = (x: number, z: number): number =>
    Math.max(hf.heightAt(x, z), citySurfaceAt(x, z));

  const markers = new Map<string, MarkerVisual>();
  const markerBlips = new Map<string, () => void>();

  for (const def of DEFS) {
    const vis = makeMarker(def.color, Math.random() * Math.PI * 2);
    vis.group.position.set(def.marker.x, groundY(def.marker.x, def.marker.z), def.marker.z);
    group.add(vis.group);
    markers.set(def.id, vis);
    markerBlips.set(
      def.id,
      addBlip({
        x: def.marker.x,
        z: def.marker.z,
        kind: 'mission',
        label: def.title,
        pulse: true,
      }),
    );
  }

  const gate = makeGate();
  gate.group.visible = false;
  group.add(gate.group);

  const cooldowns = new Map<string, number>();
  let run: ActiveRun | null = null;
  let elapsed = 0;
  let lastX = 0;
  let lastZ = 0;
  let lastInVehicle = false;
  let promptShown = false;

  let objectiveBlip: (() => void) | null = null;

  const setObjectiveBlip = (x: number, z: number, label: string): void => {
    objectiveBlip?.();
    objectiveBlip = addBlip({ x, z, kind: 'objective', label, pulse: true });
  };

  const clearObjectiveBlip = (): void => {
    objectiveBlip?.();
    objectiveBlip = null;
  };

  const clearHud = (): void => {
    hud.missionTitle = '';
    hud.missionObjective = '';
    hud.missionTime = null;
  };

  const gateLabel = (def: MissionDef, index: number, x: number, z: number): string => {
    const g = def.gates[index];
    if (!g) return '';
    const dist = Math.round(Math.hypot(x - g.x, z - g.z));
    if (def.id === 'taxi') return `Take the fare to ${g.label} — ${dist} m`;
    return `${g.label} — gate ${index + 1}/${def.gates.length} · ${dist} m`;
  };

  const hideGate = (): void => {
    gate.group.visible = false;
  };

  const finish = (success: boolean): void => {
    if (!run) return;
    const def = run.def;
    let reward = def.reward;
    if (success && def.id === 'taxi') reward += Math.round(Math.max(0, run.timeLeft) * 3);

    if (success) {
      addCash(reward);
      toast(`${def.title} complete · +$${reward.toLocaleString('en-US')}`, 4200);
    } else {
      toast(`${def.title} failed`, 3000);
    }

    cooldowns.set(def.id, success ? COOLDOWN_SUCCESS : COOLDOWN_FAIL);
    const markerBlip = markerBlips.get(def.id);
    markerBlip?.();
    markerBlips.delete(def.id);

    run = null;
    clearObjectiveBlip();
    hideGate();
    clearHud();
    hud.prompt = '';
    promptShown = false;
  };

  const startMission = (def: MissionDef): void => {
    run = { def, gate: 0, timeLeft: def.time };
    hud.missionTitle = def.title;
    hud.missionObjective = def.objective;
    hud.missionTime = def.time;
    hud.prompt = '';
    promptShown = false;
    elapsed = 0;
    const g = def.gates[0];
    setObjectiveBlip(g.x, g.z, g.label);
    toast(`${def.title} — ${def.objective}`, 3800);
  };

  const availableMarker = (x: number, z: number): MissionDef | null => {
    let best: MissionDef | null = null;
    let bestDist = MARKER_RADIUS;
    for (const def of DEFS) {
      if (cooldowns.has(def.id)) continue;
      const d = Math.hypot(x - def.marker.x, z - def.marker.z);
      if (d <= bestDist) {
        bestDist = d;
        best = def;
      }
    }
    return best;
  };

  const system: MissionSystem = {
    group,
    get active() {
      return run !== null;
    },
    get marker() {
      if (run) {
        const g = run.def.gates[run.gate];
        if (g) return { x: g.x, z: g.z };
        return null;
      }
      const near = availableMarker(lastX, lastZ);
      if (near) return { x: near.marker.x, z: near.marker.z };
      return null;
    },
    interact() {
      if (run) {
        toast('Mission abandoned', 2200);
        run = null;
        clearObjectiveBlip();
        hideGate();
        clearHud();
        hud.prompt = '';
        promptShown = false;
        return true;
      }

      const def = availableMarker(lastX, lastZ);
      if (!def) return false;

      if (def.needsCar && !lastInVehicle) {
        toast(`You need a car for ${def.title}`, 2400);
        return true;
      }
      startMission(def);
      return true;
    },
    update(dt, view) {
      const step = Math.min(Math.max(dt, 0), 0.05);
      elapsed += step;
      lastX = view.x;
      lastZ = view.z;
      lastInVehicle = view.inVehicle;

      // cooldowns tick down; the marker blip comes back when the job is ready again
      for (const [id, remaining] of Array.from(cooldowns)) {
        const next = remaining - step;
        if (next <= 0) {
          cooldowns.delete(id);
          const def = DEFS.find((d) => d.id === id);
          if (def && !markerBlips.has(id)) {
            markerBlips.set(
              id,
              addBlip({
                x: def.marker.x,
                z: def.marker.z,
                kind: 'mission',
                label: def.title,
                pulse: true,
              }),
            );
          }
        } else {
          cooldowns.set(id, next);
        }
      }

      // marker animation + availability
      for (const def of DEFS) {
        const vis = markers.get(def.id);
        if (!vis) continue;
        const ready = !run && !cooldowns.has(def.id);
        vis.group.visible = ready;
        if (!ready) continue;
        const p = elapsed + vis.phase;
        vis.ring.rotation.z += step * 1.15;
        vis.inner.rotation.z -= step * 1.8;
        vis.ring.scale.setScalar(1 + Math.sin(p * 2.2) * 0.06);
        vis.shaftMat.opacity = 0.07 + Math.sin(p * 1.7) * 0.025;
        vis.icon.position.y = 4.05 + Math.sin(p * 2.1) * 0.16;
        vis.icon.rotation.y += step * 0.7;
      }

      // idle prompt
      if (!run) {
        const near = availableMarker(view.x, view.z);
        if (near) {
          hud.prompt = `E — start ${near.title}`;
          promptShown = true;
        } else if (promptShown) {
          if (hud.prompt.startsWith('E — start ')) hud.prompt = '';
          promptShown = false;
        }
        return;
      }

      // active run
      const def = run.def;
      run.timeLeft -= step;
      hud.missionTime = Math.max(0, run.timeLeft);
      hud.missionObjective = gateLabel(def, run.gate, view.x, view.z);

      if (def.needsCar && !view.inVehicle) {
        toast('The fare bailed out', 2600);
        finish(false);
        return;
      }

      const target = def.gates[run.gate];
      if (!target) {
        finish(true);
        return;
      }

      // the light pillar lives at the active gate and tightens as you close in
      const gy = groundY(target.x, target.z);
      const dist = Math.hypot(view.x - target.x, view.z - target.z);
      gate.group.visible = true;
      gate.group.position.set(target.x, gy, target.z);
      const shrink = THREE.MathUtils.clamp(dist / 42, 0.26, 1);
      gate.pillar.scale.set(GATE_RADIUS * shrink, 11, GATE_RADIUS * shrink);
      gate.pillarMat.opacity = 0.1 + (1 - shrink) * 0.14;
      gate.ringMat.opacity = 0.65 + Math.sin(elapsed * 3.4) * 0.2;
      gate.ring.rotation.z += step * 0.9;
      gate.arrow.position.y = 9.2 + Math.sin(elapsed * 2.4) * 0.2;
      gate.arrow.rotation.y += step * 1.1;

      if (dist < GATE_RADIUS) {
        run.gate += 1;
        if (run.gate >= def.gates.length) {
          finish(true);
          return;
        }
        const next = def.gates[run.gate];
        setObjectiveBlip(next.x, next.z, next.label);
        toast(`Checkpoint ${run.gate}/${def.gates.length}`, 1800);
        hud.missionObjective = gateLabel(def, run.gate, view.x, view.z);
      }

      if (run.timeLeft <= 0) finish(false);
    },
  };

  return system;
}
