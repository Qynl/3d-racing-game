/**
 * Input: keyboard, mouse-look (pointer lock with a drag fallback) and hooks the touch
 * layer can write into. Sampled once per frame; edge events are cleared after use.
 */

export interface InputState {
  /** -1..1, forward is positive. */
  forward: number;
  /** -1..1, right is positive. */
  right: number;
  /** Look delta this frame, radians. */
  lookX: number;
  lookY: number;
  /** Space pressed this frame. */
  jump: boolean;
  /** Shift held. */
  sprint: boolean;
  /** Space or Shift held — handbrake while driving. */
  handbrake: boolean;
  /** True while any movement input is present. */
  moving: boolean;
}

const LOOK_SENSITIVITY = 0.0022;
const TOUCH_LOOK_SCALE = 0.0042;

export class Input {
  state: InputState = {
    forward: 0,
    right: 0,
    lookX: 0,
    lookY: 0,
    jump: false,
    sprint: false,
    handbrake: false,
    moving: false,
  };

  pointerLocked = false;
  enabled = false;
  onLockChange?: (locked: boolean) => void;
  onKeyAction?: (key: string) => void;

  private canvas: HTMLCanvasElement;
  private keys = new Set<string>();
  private pendingLookX = 0;
  private pendingLookY = 0;
  private jumpQueued = false;
  private dragging = false;
  private lastPointer = { x: 0, y: 0 };
  private touchMove = { x: 0, y: 0 };
  private touchSprint = false;
  private touchJumpQueued = false;
  private disposers: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    const on = <K extends keyof WindowEventMap>(
      target: Window | Document | HTMLElement,
      type: K | string,
      handler: EventListenerOrEventListenerObject,
      opts?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, handler, opts);
      this.disposers.push(() => target.removeEventListener(type, handler, opts));
    };

    on(window, 'keydown', (e) => {
      const ev = e as KeyboardEvent;
      if (ev.repeat) return;
      const code = ev.code;
      this.keys.add(code);
      if (code === 'Space') {
        this.jumpQueued = true;
        if (this.enabled) ev.preventDefault();
      }
      this.onKeyAction?.(code);
      if (
        this.enabled &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)
      ) {
        ev.preventDefault();
      }
    });

    on(window, 'keyup', (e) => this.keys.delete((e as KeyboardEvent).code));
    on(window, 'blur', () => this.keys.clear());

    on(document, 'pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      this.canvas.classList.toggle('locked', this.pointerLocked);
      this.onLockChange?.(this.pointerLocked);
    });

    on(document, 'mousemove', (e) => {
      const ev = e as MouseEvent;
      if (this.pointerLocked) {
        this.pendingLookX += ev.movementX * LOOK_SENSITIVITY;
        this.pendingLookY += ev.movementY * LOOK_SENSITIVITY;
      } else if (this.dragging) {
        this.pendingLookX += (ev.clientX - this.lastPointer.x) * LOOK_SENSITIVITY * 1.35;
        this.pendingLookY += (ev.clientY - this.lastPointer.y) * LOOK_SENSITIVITY * 1.35;
        this.lastPointer.x = ev.clientX;
        this.lastPointer.y = ev.clientY;
      }
    });

    on(canvas, 'mousedown', (e) => {
      if ((e as MouseEvent).button !== 0) return;
      this.dragging = true;
      this.lastPointer.x = (e as MouseEvent).clientX;
      this.lastPointer.y = (e as MouseEvent).clientY;
      if (this.enabled && !this.pointerLocked) this.requestLock();
    });

    on(window, 'mouseup', () => {
      this.dragging = false;
    });

    on(canvas, 'contextmenu', (e) => e.preventDefault());

    on(canvas, 'touchstart', () => {
      // touch look is handled by the touch layer, but a tap should unlock audio
    }, { passive: true });
  }

  requestLock(): void {
    if (document.pointerLockElement === this.canvas) return;
    const p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
    if (p && typeof p.catch === 'function') p.catch(() => undefined);
  }

  exitLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** The touch layer calls this every frame with a normalised stick vector. */
  setTouchMove(x: number, y: number): void {
    this.touchMove.x = x;
    this.touchMove.y = y;
  }

  setTouchSprint(on: boolean): void {
    this.touchSprint = on;
  }

  setTouchLook(dx: number, dy: number): void {
    this.pendingLookX += dx * TOUCH_LOOK_SCALE;
    this.pendingLookY += dy * TOUCH_LOOK_SCALE;
  }

  queueJump(): void {
    this.touchJumpQueued = true;
  }

  /** Call once per frame. Returns a stable object that is rebuilt in place. */
  sample(dt: number): InputState {
    const k = this.keys;
    const keyForward =
      (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const keyRight =
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);

    let forward = keyForward + -this.touchMove.y;
    let right = keyRight + this.touchMove.x;
    const len = Math.hypot(forward, right);
    if (len > 1) {
      forward /= len;
      right /= len;
    }

    const s = this.state;
    s.forward = forward;
    s.right = right;
    s.lookX = this.pendingLookX;
    s.lookY = this.pendingLookY;
    s.jump = this.jumpQueued || this.touchJumpQueued;
    s.sprint = k.has('ShiftLeft') || k.has('ShiftRight') || this.touchSprint;
    s.handbrake = k.has('ShiftLeft') || k.has('ShiftRight') || k.has('Space');
    s.moving = Math.hypot(forward, right) > 0.08;

    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.jumpQueued = false;
    this.touchJumpQueued = false;

    void dt;
    return s;
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers.length = 0;
  }
}
