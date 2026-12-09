// SKYFIRE entry point: loading screen -> start screen (audio unlock) -> game; pause menu & settings.
import { Settings } from './core/Settings.js';
import { Game } from './core/Game.js';

const $ = (id) => document.getElementById(id);
const settings = new Settings();
const params = new URLSearchParams(location.search);
window.__TEST__ = params.has('test');

const game = new Game(settings, $('app'), $('hud'));
window.__game = game;

$('sel-plane').value = settings.plane;
$('sel-quality').value = settings.quality;
$('sel-enemies').value = String(settings.enemies);

game.load((stage, f) => {
  $('loadbar').style.width = `${Math.round(f * 100)}%`;
  $('loadtext').textContent = `${stage}…`;
}).then(() => {
  $('loading').classList.add('hidden');
  game._raf || game._loop();
  if (window.__TEST__) { window.__READY__ = true; return; }
  $('start').classList.remove('hidden');
}).catch((e) => {
  console.error(e);
  $('loadtext').textContent = 'Failed to load: ' + e.message;
});

$('btn-start').addEventListener('click', async () => {
  const q = $('sel-quality').value, plane = $('sel-plane').value, enemies = +$('sel-enemies').value;
  settings.set('enemies', enemies);
  if (q !== settings.quality) game.setQuality(q);
  if (plane !== game.player.key) { settings.set('plane', plane); game.spawnPlayer(plane); }
  $('start').classList.add('hidden');
  await game.start();
});

function pause(on) {
  if (!game.started) return;
  game.paused = on;
  $('pause').classList.toggle('hidden', !on);
  if (on) {
    document.exitPointerLock?.();
    $('pause-quality').value = settings.quality;
    $('vol').value = settings.volume; $('invert').checked = settings.invertPitch;
    $('mouse').checked = settings.mouseFlight; $('fps').checked = settings.showFps;
    game.audio.ctx?.suspend();
  } else { game.audio.ctx?.resume(); game.clock.getDelta(); }
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') pause(!game.paused);
});
$('btn-resume').addEventListener('click', () => pause(false));
$('pause-quality').addEventListener('change', (e) => game.setQuality(e.target.value));
$('vol').addEventListener('input', (e) => { settings.set('volume', +e.target.value); settings.set('muted', false); game.audio.applyVolume(); });
$('invert').addEventListener('change', (e) => settings.set('invertPitch', e.target.checked));
$('mouse').addEventListener('change', (e) => settings.set('mouseFlight', e.target.checked));
$('fps').addEventListener('change', (e) => { settings.set('showFps', e.target.checked); $('fpsbox').classList.toggle('hidden', !e.target.checked); });
$('fpsbox').classList.toggle('hidden', !settings.showFps);

// FPS meter
let acc = 0, frames = 0;
game.onFrame = (dt) => {
  acc += dt; frames++;
  if (acc > 0.5) { if (settings.showFps) $('fpsbox').textContent = `${Math.round(frames / acc)} fps · ${game.depthMode}`; acc = 0; frames = 0; }
};
window.addEventListener('keydown', (e) => { if (e.code === 'KeyI') { settings.set('showFps', !settings.showFps); $('fpsbox').classList.toggle('hidden', !settings.showFps); } });
