// Fighter-style HUD drawn on a 2D canvas overlay: pitch ladder, tapes, FPM, target boxes,
// lock reticle, radar scope, warnings and kill messages. Toggle with H for clean recordings.
import * as THREE from 'three';
import { clamp } from '../utils/math.js';

const GREEN = '#46ff9a', RED = '#ff4a3a', AMBER = '#ffb020';
const _v = new THREE.Vector3(), _e = new THREE.Euler();

export class HUD {
  constructor(canvas) {
    this.canvas = canvas; this.g = canvas.getContext('2d');
    this.visible = true; this.messages = []; this.flashT = 0;
    this.resize(); window.addEventListener('resize', () => this.resize());
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr; this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = this.w * dpr; this.canvas.height = this.h * dpr;
  }
  toggle() { this.visible = !this.visible; if (!this.visible) this.g.clearRect(0, 0, this.canvas.width, this.canvas.height); }
  message(text, color = GREEN, dur = 2.2, big = false) { this.messages.push({ text, color, t: 0, dur, big }); if (this.messages.length > 4) this.messages.shift(); }

  project(p, camera) {
    _v.copy(p).project(camera);
    const behind = _v.z > 1;
    return { x: (_v.x * 0.5 + 0.5) * this.w, y: (-_v.y * 0.5 + 0.5) * this.h, behind, z: _v.z };
  }

  draw(dt, s) {
    const g = this.g; const W = this.w, H = this.h;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    for (const m of this.messages) m.t += dt;
    this.messages = this.messages.filter((m) => m.t < m.dur);
    if (!this.visible || !s.player) return;
    const { player: ac, camera, cockpit } = s;
    const fm = ac.fm;
    const cx = W / 2, cy = H / 2;
    const scale = Math.min(W, H) / 1080;
    g.lineWidth = 1.6 * scale; g.strokeStyle = GREEN; g.fillStyle = GREEN;
    g.shadowColor = 'rgba(70,255,154,0.6)'; g.shadowBlur = 6 * scale;
    g.font = `${Math.round(15 * scale)}px "SF Mono", Menlo, Consolas, monospace`;
    g.textBaseline = 'middle';

    // attitude
    const fwd = ac.forward(new THREE.Vector3());
    const pitch = Math.asin(clamp(fwd.y, -1, 1));
    const upv = new THREE.Vector3(0, 1, 0).applyQuaternion(ac.quaternion);
    const right = new THREE.Vector3(-1, 0, 0).applyQuaternion(ac.quaternion);
    const roll = Math.atan2(-right.y, upv.y);
    const heading = (Math.atan2(fwd.x, fwd.z) * 180 / Math.PI + 360) % 360;

    // pitch ladder (centred on screen, rotated with roll)
    const pxPerDeg = 9 * scale;
    g.save(); g.translate(cx, cy); g.rotate(-roll);
    g.beginPath(); g.rect(-260 * scale, -230 * scale, 520 * scale, 460 * scale); g.clip();
    const pdeg = pitch * 180 / Math.PI;
    for (let d = -90; d <= 90; d += 5) {
      if (d === 0) continue;
      const y = (pdeg - d) * pxPerDeg;
      if (Math.abs(y) > 240 * scale) continue;
      const w = (d % 10 === 0 ? 70 : 40) * scale, gap = 38 * scale;
      g.setLineDash(d < 0 ? [7 * scale, 5 * scale] : []);
      g.beginPath();
      g.moveTo(-gap - w, y); g.lineTo(-gap, y); g.lineTo(-gap, y + (d > 0 ? 8 : -8) * scale);
      g.moveTo(gap + w, y); g.lineTo(gap, y); g.lineTo(gap, y + (d > 0 ? 8 : -8) * scale);
      g.stroke();
      if (d % 10 === 0) { g.textAlign = 'right'; g.fillText(Math.abs(d), -gap - w - 6 * scale, y); g.textAlign = 'left'; g.fillText(Math.abs(d), gap + w + 6 * scale, y); }
    }
    g.setLineDash([]);
    const hy = pdeg * pxPerDeg; // horizon
    g.beginPath(); g.moveTo(-250 * scale, hy); g.lineTo(-40 * scale, hy); g.moveTo(40 * scale, hy); g.lineTo(250 * scale, hy); g.stroke();
    g.restore();

    // boresight (waterline) + flight path marker
    g.beginPath(); g.moveTo(cx - 22 * scale, cy); g.lineTo(cx - 8 * scale, cy); g.lineTo(cx - 4 * scale, cy + 6 * scale); g.lineTo(cx, cy); g.lineTo(cx + 4 * scale, cy + 6 * scale); g.lineTo(cx + 8 * scale, cy); g.lineTo(cx + 22 * scale, cy); g.stroke();
    if (fm.speed > 5) {
      const fp = this.project(_v.copy(ac.position).addScaledVector(fm.velocity, 1000 / fm.speed), camera);
      if (!fp.behind) {
        const r = 7 * scale; g.beginPath(); g.arc(fp.x, fp.y, r, 0, Math.PI * 2);
        g.moveTo(fp.x - r, fp.y); g.lineTo(fp.x - r * 2.4, fp.y); g.moveTo(fp.x + r, fp.y); g.lineTo(fp.x + r * 2.4, fp.y); g.moveTo(fp.x, fp.y - r); g.lineTo(fp.x, fp.y - r * 2); g.stroke();
      }
    }

    // heading tape
    const tw = 360 * scale, ty = 70 * scale;
    g.textAlign = 'center';
    for (let d = Math.floor(heading - 25); d <= heading + 25; d++) {
      if (d % 5) continue;
      const x = cx + (d - heading) * (tw / 50);
      g.beginPath(); g.moveTo(x, ty); g.lineTo(x, ty + (d % 10 ? 6 : 12) * scale); g.stroke();
      if (d % 10 === 0) { const hd = ((d % 360) + 360) % 360; g.fillText(hd === 0 ? 'N' : hd === 90 ? 'E' : hd === 180 ? 'S' : hd === 270 ? 'W' : String(hd / 10).padStart(2, '0'), x, ty + 24 * scale); }
    }
    g.beginPath(); g.moveTo(cx, ty - 2); g.lineTo(cx - 6 * scale, ty - 12 * scale); g.lineTo(cx + 6 * scale, ty - 12 * scale); g.closePath(); g.fill();
    g.fillText(String(Math.round(heading)).padStart(3, '0'), cx, ty - 26 * scale);

    // speed & altitude boxes
    const kts = fm.speed * 1.94384, ft = ac.position.y * 3.28084;
    const bx = cx - 300 * scale, ax = cx + 300 * scale;
    this._box(g, bx, cy, 92 * scale, 34 * scale, Math.round(kts).toString(), scale);
    this._box(g, ax, cy, 104 * scale, 34 * scale, Math.round(ft).toLocaleString('en-US'), scale);
    g.textAlign = 'center';
    g.fillText('KTS', bx, cy - 30 * scale); g.fillText('ALT FT', ax, cy - 30 * scale);
    const agl = (ac.position.y - s.ground) * 3.28084;
    if (agl < 3000) g.fillText(`R ${Math.max(0, Math.round(agl))}`, ax, cy + 32 * scale);
    g.textAlign = 'left';
    const lx = cx - 350 * scale, ly = cy + 120 * scale;
    g.fillText(`G  ${fm.gLoad.toFixed(1)}`, lx, ly);
    g.fillText(`M  ${fm.mach.toFixed(2)}`, lx, ly + 22 * scale);
    g.fillText(`THR ${Math.round(fm.throttle * 100)}%${fm.ab > 0.5 ? '  AB' : ''}`, lx, ly + 44 * scale);
    g.fillText(`AOA ${(fm.aoa * 180 / Math.PI).toFixed(1)}`, lx, ly + 66 * scale);
    g.textAlign = 'right';
    const rx = cx + 350 * scale;
    g.fillText(`GUN  ${ac.gunHeat > 0.85 ? 'HOT' : 'RDY'}`, rx, ly);
    g.fillText(`MSL  ${ac.missiles}`, rx, ly + 22 * scale);
    g.fillText(`FLR  ${ac.flares}`, rx, ly + 44 * scale);
    g.fillText(s.lockState === 2 ? 'LOCK' : s.lockState === 1 ? 'SEEK' : 'SRM', rx, ly + 66 * scale);

    // targets
    for (const e of s.enemies) {
      if (!e.alive) continue;
      const p = this.project(e.position, camera);
      const dist = e.position.distanceTo(ac.position);
      const locked = s.lockTarget === e && s.lockState === 2;
      const col = locked ? RED : GREEN;
      g.strokeStyle = col; g.fillStyle = col;
      if (!p.behind && p.x > 0 && p.x < W && p.y > 0 && p.y < H) {
        const r = clamp(2600 / Math.max(dist, 1), 10, 34) * scale;
        g.beginPath(); g.rect(p.x - r, p.y - r, r * 2, r * 2); g.stroke();
        g.textAlign = 'center';
        g.fillText(`${(dist / 1852).toFixed(1)}`, p.x, p.y + r + 12 * scale);
        if (s.lockTarget === e) {
          const lr = r + (s.lockState === 2 ? 6 : 30 * (1 - s.lockProgress)) * scale;
          g.beginPath(); g.arc(p.x, p.y, lr + 6 * scale, 0, Math.PI * 2); g.stroke();
          if (locked) g.fillText('LOCK', p.x, p.y - r - 14 * scale);
        }
        // gun lead pipper
        if (dist < 1600) {
          const tof = dist / 1050;
          const lp = this.project(_v.copy(e.position).addScaledVector(e.velocity, tof).addScaledVector(ac.velocity, -tof), camera);
          if (!lp.behind) { g.beginPath(); g.arc(lp.x, lp.y, 4 * scale, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(lp.x, lp.y, 16 * scale, 0, Math.PI * 2); g.stroke(); }
        }
      } else {
        // off-screen arrow
        let dx = p.x - cx, dy = p.y - cy; if (p.behind) { dx = -dx; dy = -dy; }
        const a = Math.atan2(dy, dx); const rr = Math.min(W, H) * 0.42;
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
        g.save(); g.translate(x, y); g.rotate(a);
        g.beginPath(); g.moveTo(12 * scale, 0); g.lineTo(-6 * scale, -8 * scale); g.lineTo(-6 * scale, 8 * scale); g.closePath(); g.fill(); g.restore();
      }
    }
    g.strokeStyle = GREEN; g.fillStyle = GREEN;

    // radar scope (bottom centre)
    const rr = 70 * scale, rcx = cx, rcy = H - 100 * scale;
    g.globalAlpha = 0.85;
    g.beginPath(); g.arc(rcx, rcy, rr, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(rcx, rcy, rr / 2, 0, Math.PI * 2); g.stroke();
    const hdg = Math.atan2(fwd.x, fwd.z);
    for (const e of s.enemies) {
      if (!e.alive) continue;
      const dx = e.position.x - ac.position.x, dz = e.position.z - ac.position.z;
      const d = Math.hypot(dx, dz) / 10000; if (d > 1) continue;
      const a = Math.atan2(dx, dz) - hdg;
      const x = rcx - Math.sin(a) * d * rr, y = rcy - Math.cos(a) * d * rr;
      g.fillStyle = RED; g.fillRect(x - 3 * scale, y - 3 * scale, 6 * scale, 6 * scale);
    }
    for (const m of s.missiles) {
      const dx = m.pos.x - ac.position.x, dz = m.pos.z - ac.position.z; const d = Math.hypot(dx, dz) / 10000; if (d > 1) continue;
      const a = Math.atan2(dx, dz) - hdg; g.fillStyle = m.target === ac ? RED : AMBER;
      g.beginPath(); g.arc(rcx - Math.sin(a) * d * rr, rcy - Math.cos(a) * d * rr, 2 * scale, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = GREEN; g.beginPath(); g.moveTo(rcx, rcy - 6 * scale); g.lineTo(rcx - 4 * scale, rcy + 4 * scale); g.lineTo(rcx + 4 * scale, rcy + 4 * scale); g.closePath(); g.fill();
    g.globalAlpha = 1;

    // score + health (top-left)
    g.textAlign = 'left';
    g.font = `bold ${Math.round(18 * scale)}px "SF Mono", Menlo, Consolas, monospace`;
    g.fillText(`SCORE ${s.score}`, 36 * scale, 40 * scale);
    g.font = `${Math.round(14 * scale)}px "SF Mono", Menlo, Consolas, monospace`;
    g.fillText(`KILLS ${s.kills}   WAVE ${s.wave}   HOSTILES ${s.enemies.filter((e) => e.alive).length}`, 36 * scale, 64 * scale);
    const hp = ac.health / ac.maxHealth;
    g.strokeRect(36 * scale, 80 * scale, 180 * scale, 8 * scale);
    g.fillStyle = hp > 0.5 ? GREEN : hp > 0.25 ? AMBER : RED; g.fillRect(36 * scale, 80 * scale, 180 * scale * hp, 8 * scale);
    g.fillStyle = GREEN;

    // warnings
    this.flashT += dt;
    const blink = Math.floor(this.flashT * 4) % 2 === 0;
    g.textAlign = 'center';
    g.font = `bold ${Math.round(26 * scale)}px "SF Mono", Menlo, Consolas, monospace`;
    if (s.missileWarning && blink) { g.fillStyle = RED; g.shadowColor = 'rgba(255,60,40,0.8)'; g.fillText('MISSILE', cx, cy + 170 * scale); }
    if (s.pullUp && blink) { g.fillStyle = RED; g.shadowColor = 'rgba(255,60,40,0.8)'; g.fillText('PULL UP', cx, cy - 150 * scale); }
    if (fm.speed < 85 && ac.position.y - s.ground > 50 && blink) { g.fillStyle = AMBER; g.fillText('STALL', cx, cy - 120 * scale); }
    g.shadowColor = 'rgba(70,255,154,0.6)';

    // messages
    let my = cy - 210 * scale;
    for (const m of this.messages) {
      const a = Math.min(1, (m.dur - m.t) * 3, m.t * 8);
      g.globalAlpha = a; g.fillStyle = m.color;
      g.font = `bold ${Math.round((m.big ? 34 : 20) * scale)}px "SF Mono", Menlo, Consolas, monospace`;
      g.fillText(m.text, cx, my); my += (m.big ? 42 : 28) * scale;
    }
    g.globalAlpha = 1;
  }

  _box(g, x, y, w, h, text, scale) {
    g.strokeRect(x - w / 2, y - h / 2, w, h);
    g.textAlign = 'center'; g.font = `bold ${Math.round(18 * scale)}px "SF Mono", Menlo, Consolas, monospace`;
    g.fillText(text, x, y + 1);
    g.font = `${Math.round(15 * scale)}px "SF Mono", Menlo, Consolas, monospace`;
  }
}
