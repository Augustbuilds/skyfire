// Headless verification: loads the game in Chromium, stages scenes and saves screenshots.
// Usage: node tools/screenshots.mjs [baseUrl] [outDir] [width] [height]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:5199/';
const out = process.argv[3] || '/workspace/threejs-flight-game/screenshots-check';
const W = +(process.argv[4] || 1280), H = +(process.argv[5] || 720);
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
fs.mkdirSync(out, { recursive: true });
const exe = process.env.CHROME || '/usr/bin/google-chrome';
const browser = await puppeteer.launch({ executablePath: exe, headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const logs = [];
page.on('console', (m) => { const t = `${m.type()}: ${m.text()}`; logs.push(t); if (m.type() === 'error' || m.type() === 'warn') console.log('[console]', t); });
page.on('pageerror', (e) => { logs.push('pageerror: ' + e.message); console.log('[pageerror]', e.message); });
const t0 = Date.now();
await page.goto(base + '?test=1&quality=' + (process.env.Q || 'high') + '&enemies=3', { waitUntil: 'load' });
await page.waitForFunction('window.__READY__ === true', { timeout: 600000 });
console.log('loaded in', ((Date.now() - t0) / 1000).toFixed(1), 's');
await page.evaluate(async () => {
  const g = window.__game;
  await g.start();
  cancelAnimationFrame(g._raf); g._raf = 1; g.paused = true; // drive frames manually
  window.onerror = null;
  window.__step = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) g.update(dt); g.render(dt); };
});
const info = await page.evaluate(() => ({ depth: window.__game.depthMode, sun: window.__game.atmosphere.sunDir.toArray(), elev: window.__game.atmosphere.zenithInfo }));
console.log('info', JSON.stringify(info));

async function shot(name, setup, steps = 30, args) {
  if (only && !only.includes(name)) return;
  const t = Date.now();
  try { await page.evaluate(setup, args); } catch (err) { console.log("SETUP ERR", name, err.message.split("\n").slice(0, 8).join(" | ")); }
  await page.evaluate((s) => window.__step(s), steps);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log('shot', name, ((Date.now() - t) / 1000).toFixed(1) + 's');
}

// 1. chase cam, cruising over mountains with afterburner
await shot('01-chase', () => {
  const g = window.__game, THREE = g.camera.constructor; g.rig.setMode('chase');
  const p = g.player; p.fm.position.set(-2000, 2300, -6000); p.fm.velocity.set(0, 0, 300); p.fm.quaternion.set(0, 0, 0, 1);
  p.controls.throttle = 1; g.throttleSet = 1; g.input.keys.add('Tab'); g.input.keys.add('KeyD');
  for (const e of g.enemies) { e.fm.position.set(-2000 + Math.random() * 400, 2400, -3000 + Math.random() * 400); }
});
await page.evaluate(() => { window.__game.input.keys.delete('KeyD'); });
// 2. cockpit view
await shot('02-cockpit', () => { const g = window.__game; g.hud.messages = []; g.rig.setMode('cockpit'); g.input.keys.delete('Tab'); }, 20);
// 3. dogfight: chasing a MiG with guns blazing while a second bandit explodes ahead
await shot('03-dogfight', () => {
  const g = window.__game, V = g.player.position.constructor; g.rig.setMode('chase'); g.hud.visible = true; g.hud.messages = [];
  const p = g.player; p.fm.position.set(3000, 1900, 2000); p.fm.velocity.set(0, 0, 250); p.fm.quaternion.set(0, 0, 0, 1); p.fm.rates.set(0, 0, 0);
  p.controls.throttle = 0.9; g.throttleSet = 0.9;
  g.enemyFireAllowed = false;
  for (const e of g.enemies) { g.ais.get(e).state = 'patrol'; g.ais.get(e).update = () => {}; e.controls.pitch = 0; e.controls.roll = 0; e.controls.throttle = 0.8; }
  const e = g.enemies[0]; e.fm.position.set(3008, 1905, 2085); e.fm.velocity.set(0, 0, 238); e.fm.quaternion.setFromAxisAngle(new V(0, 0, 1), 0.55);
  const e2 = g.enemies[1]; if (e2) { e2.fm.position.set(2900, 1935, 2330); e2.fm.velocity.set(0, 0, 230); e2.fm.quaternion.setFromAxisAngle(new V(0, 0, 1), -0.8); }
  g.input.keys.add('Space');
}, 24);
await shot('03b-dogfight-boom', () => {
  const g = window.__game; const e2 = g.enemies[1];
  if (e2) { e2.invuln = 0; e2.damage(999, g.player); }
}, 12);
await page.evaluate(() => { window.__game.input.keys.delete('Space'); });
// 4. missile shot on remaining bandit
await shot('04-missile', () => {
  const g = window.__game, V = g.player.position.constructor; const e = g.enemies.find((x) => x.alive);
  if (e) { e.fm.position.copy(g.player.position).add(new V(-120, 60, 900)); e.fm.velocity.set(0, 0, 220); }
  g.player.missileCooldown = 0; g.weapons.fireMissile(g.player, e);
}, 70);
// 5. cinematic orbit shot
await shot('05-cinematic-orbit', () => { const g = window.__game; g.rig.setMode('cinematic'); g.rig.shot = 0; g.rig.newShot(); g.hud.visible = false; }, 60);
// 6. cinematic flyby
await shot('06-cinematic-flyby', () => { const g = window.__game; g.rig.setMode('cinematic'); g.rig.shot = 4; g.rig.newShot(); g.rig.shot = 0; g.rig.needsSetup = true; g.player.controls.ab = true; g.input.keys.add('Tab'); }, 75);
// 7. landscape: low over the coast
await shot('07-landscape', () => {
  const g = window.__game; g.hud.visible = true; g.rig.setMode('chase'); g.input.keys.delete('Tab');
  const p = g.player; p.fm.position.set(-6000, 900, -14000); p.fm.velocity.set(0, 0, 220); p.fm.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0.3);
}, 30);
// 8. orbit around enemy MiG (model check)
await shot('08-mig-closeup', () => {
  const g = window.__game; const e = g.enemies.find((x) => x.alive); g.rig.setMode('orbit'); g.rig.orbit.dist = 30; g.rig.orbit.yaw = 2.2; g.rig.orbit.pitch = 0.15;
  if (e) { const p = g.player; p.fm.position.copy(e.position).add({ x: -80, y: 30, z: -200, isVector3: true }); }
  g.hud.visible = false;
  g.__orbitTarget = e;
}, 2);
// 9-10. aircraft beauty shots (orbit camera around each airframe)
for (const [name, yaw, pitch, who] of [['09-f14-beauty', 2.3, 0.12, 'player'], ['10-mig29-beauty', 0.9, 0.2, 'enemy'], ['11-f14-rear-ab', 3.3, 0.05, 'player']]) {
  await shot(name, (args) => {
    const [yaw, pitch, who] = args;
    const g = window.__game, V = g.player.position.constructor; g.hud.visible = false;
    const p = g.player; p.fm.position.set(1000, 2200, -4000); p.fm.velocity.set(0, 0, 240); p.fm.quaternion.setFromAxisAngle(new V(0, 0, 1), -0.35); p.fm.rates.set(0, 0, 0);
    let e = g.enemies.find((x) => x.alive);
    if (!e) { e = g.spawnEnemy(new V(1060, 2230, -3900), p.fm.quaternion.clone()); }
    g.ais.get(e).update = () => {}; e.controls.pitch = 0; e.controls.roll = 0;
    e.fm.position.set(1060, 2230, -3900); e.fm.velocity.set(0, 0, 240); e.fm.quaternion.setFromAxisAngle(new V(0, 0, 1), 0.3);
    if (who === 'player') { g.input.keys.add('Tab'); p.controls.throttle = 1; g.throttleSet = 1; }
    const target = who === 'player' ? p : e;
    g.rig.setMode('orbit'); g.rig.orbit.dist = 26; g.rig.orbit.yaw = yaw; g.rig.orbit.pitch = pitch; g.rig.orbit.drag = true;
    window.__focus = target;
    const origUpdate = g.rig.update.bind(g.rig);
    g.rig.update = (dt, ac, o) => origUpdate(dt, window.__focus || ac, o);
  }, 40, [yaw, pitch, who]);
}
// 12. flying past cumulus clouds
await shot('12-clouds', () => {
  const g = window.__game, V = g.player.position.constructor; g.hud.visible = true; g.hud.messages = [];
  window.__focus = null; g.rig.setMode('chase'); g.input.keys.delete('Tab');
  const c = g.clouds.puffs[Math.floor(g.clouds.puffs.length / 2)];
  const p = g.player; p.fm.position.set(c.x - 300, c.y + 150, c.z - 2200); p.fm.velocity.set(0, 0, 230); p.fm.quaternion.setFromAxisAngle(new V(0, 0, 1), 0.25); p.fm.rates.set(0, 0, 0);
  p.controls.throttle = 0.8; g.throttleSet = 0.8;
}, 30);
// 13. close explosion with debris
await shot('13-explosion-close', () => {
  const g = window.__game, V = g.player.position.constructor;
  const p = g.player; p.fm.position.set(-3000, 2600, -9000); p.fm.velocity.set(0, 0, 230); p.fm.quaternion.set(0, 0, 0, 1); p.fm.rates.set(0, 0, 0);
  let e = g.enemies.find((x) => x.alive) || g.spawnEnemy(new V(-2990, 2610, -8800), p.fm.quaternion.clone());
  g.ais.get(e).update = () => {};
  e.fm.position.set(-2985, 2612, -8840); e.fm.velocity.set(0, 0, 200); e.invuln = 0;
  try { e.damage(999, p); } catch (err) { throw new Error(err.stack); }
}, 22);
fs.writeFileSync(`${out}/console.log`, logs.join('\n'));
await browser.close();
