/** Contract between the walking controller and the character rig it drives. */
import type * as THREE from 'three';
import type { Heightfield } from '../world/heightfield';
import type { Collider } from '../world/types';
import type { InputState } from '../engine/input';

export interface AnimState {
  /** Horizontal speed in m/s. */
  speed: number;
  /** True when the feet are on the ground. */
  grounded: boolean;
  /** Vertical velocity, for the air pose. */
  verticalVel: number;
  /** Turn rate in rad/s, for lean and arm swing. */
  turnRate: number;
  /** 0..1 water depth at the feet. */
  wade: number;
  /** True while the run key is held and moving. */
  running: boolean;
}

export interface CharacterRig {
  root: THREE.Group;
  /** Head bone position in world space, used by the camera for first person. */
  head: THREE.Object3D;
  update(dt: number, state: AnimState): void;
  setVisible(v: boolean): void;
  dispose(): void;
}

export interface PlayerController {
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  /** Facing angle, radians, where 0 looks toward +Z. */
  yaw: number;
  grounded: boolean;
  /** Horizontal speed in m/s. */
  speed: number;
  /** 0..1 depth of water at the feet. */
  wade: number;
  running: boolean;
  update(dt: number, input: InputState, cameraYaw: number): void;
  teleport(x: number, z: number): void;
}

export type ControllerFactory = (
  heightfield: Heightfield,
  colliders: Collider[],
) => PlayerController;
