// Keyboard + optional pointer-lock mouse flight input.
import { clamp, damp } from '../utils/math.js';

export class Input {
  constructor(dom, settings) {
    this.settings = settings;
    this.keys = new Set();
    this.pressed = new Set(); // edge-triggered this frame
    this.mouse = { dx: 0, dy: 0, left: false, right: false, locked: false };
    this.axes = { pitch: 0, roll: 0, yaw: 0 };
    this.mouseStick = { x: 0, y: 0 };
    this.anyInput = false;

    const block = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    window.addEventListener('keydown', (e) => {
      if (block.has(e.code)) e.preventDefault();
      if (e.ctrlKey && (e.code === 'KeyW' || e.code === 'KeyS' || e.code === 'KeyD' || e.code === 'KeyF')) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code); this.anyInput = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('mousedown', (e) => {
      this.anyInput = true;
      if (this.settings.mouseFlight && !this.mouse.locked) { dom.requestPointerLock?.(); return; }
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.pressed.add('MouseRight');
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.left = false; });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.mouse.locked = document.pointerLockElement === dom; });
    window.addEventListener('mousemove', (e) => { if (this.mouse.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } });
    this.dragOrbit = { active: false, dx: 0, dy: 0 };
  }

  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(code) { return this.pressed.has(code); }

  update(dt) {
    const inv = this.settings.invertPitch ? -1 : 1;
    // W = nose down (stick forward), S = pull up. Arrow keys mirror W/S/A/D.
    let p = (this.down('KeyS', 'ArrowDown') ? 1 : 0) - (this.down('KeyW', 'ArrowUp') ? 1 : 0);
    let r = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    let y = (this.down('KeyE') ? 1 : 0) - (this.down('KeyQ') ? 1 : 0);
    p *= inv;
    // mouse "virtual stick" that recentres slowly
    if (this.mouse.locked) {
      this.mouseStick.x = clamp(this.mouseStick.x + this.mouse.dx * 0.004, -1, 1);
      this.mouseStick.y = clamp(this.mouseStick.y + this.mouse.dy * 0.004 * inv, -1, 1);
      const k = damp(1.8, dt); this.mouseStick.x -= this.mouseStick.x * k; this.mouseStick.y -= this.mouseStick.y * k;
      if (Math.abs(r) < 0.01) r = this.mouseStick.x;
      if (Math.abs(p) < 0.01) p = -this.mouseStick.y;
    }
    this.mouse.dx = this.mouse.dy = 0;
    // smooth keyboard axes (gives analog-ish feel)
    const kk = damp(9, dt);
    this.axes.pitch += (p - this.axes.pitch) * kk;
    this.axes.roll += (r - this.axes.roll) * kk;
    this.axes.yaw += (y - this.axes.yaw) * kk;
  }
  get throttleUp() { return this.down('ShiftLeft', 'ShiftRight', 'Equal', 'NumpadAdd'); }
  get throttleDown() { return this.down('ControlLeft', 'ControlRight', 'Minus', 'NumpadSubtract'); }
  get afterburner() { return this.down('Tab'); }
  get firing() { return this.down('Space') || (this.mouse.left && (this.mouse.locked || !this.settings.mouseFlight)); }
  endFrame() { this.pressed.clear(); }
}
