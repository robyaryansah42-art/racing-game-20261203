// Boot: keyboard + mouse input, the animation loop, canvas scaling, and
// the ?shot= / ?selftest= hooks used to take real screenshots and to
// verify the game headlessly.
import { Game } from './game.js';

const canvas = document.getElementById('game');
const game = new Game(canvas);
window.__game = game;

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'handbrake',
};

function fitCanvas() {
  const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 800, 1);
  canvas.style.width = `${Math.floor(1280 * scale)}px`;
  canvas.style.height = `${Math.floor(800 * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && (game.state === 'title' || game.state === 'finished')) {
    game.startCountdown();
    e.preventDefault();
    return;
  }
  if (e.code === 'KeyR') { game.restart(); return; }
  if (e.code === 'KeyM') {
    const muted = game.sound.toggleMute();
    game.setToast(muted ? 'MUTED' : 'SOUND ON');
    setTimeout(() => { if (game.state === 'racing') game.setToast(''); }, 700);
    return;
  }
  const key = KEYMAP[e.code];
  if (key) {
    game.input[key] = true;
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  }
});
window.addEventListener('keyup', (e) => {
  const key = KEYMAP[e.code];
  if (key) game.input[key] = false;
});

canvas.addEventListener('pointerdown', () => {
  game.sound.ensure();
  if (game.state === 'title' || game.state === 'finished') game.startCountdown();
});

// URL hooks (?shot=title|race|duel|finish, ?selftest=1) — used by the
// maker's own screenshot and verification runs; harmless in normal play.
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const selftest = params.get('selftest') === '1';

if (selftest) {
  const report = game.selfTest();
  console.log('SELFTEST', JSON.stringify(report));
  game.render();
} else if (shot) {
  game.setupShot(shot);
  game.render();
}

let last = performance.now();
function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!selftest) {
    game.step(dt);
    game.render();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
