import { initRenderer } from './renderer.ts';

const wrapper = document.getElementById('court-wrapper');
if (!wrapper) throw new Error('No court-wrapper element');

initRenderer('pong-canvas', wrapper);

// Fit the court to the viewport: 2:3 aspect ratio, touching two opposite edges.
function fitCourt(): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Determine which dimension constrains us.
  // 2:3 means width/height = 2/3.
  // If we fit by width: h = vw * 3/2
  // If we fit by height: w = vh * 2/3
  let cw: number;
  let ch: number;

  if (vw / vh <= 2 / 3) {
    // Width-constrained: court fills full width, height = width * 3/2
    cw = vw;
    ch = vw * 3 / 2;
    // ch might exceed vh, so cap
    if (ch > vh) {
      ch = vh;
      cw = vh * 2 / 3;
    }
  } else {
    // Height-constrained: court fills full height, width = height * 2/3
    ch = vh;
    cw = vh * 2 / 3;
    if (cw > vw) {
      cw = vw;
      ch = vw * 3 / 2;
    }
  }

  wrapper!.style.width = cw + 'px';
  wrapper!.style.height = ch + 'px';
}

fitCourt();
window.addEventListener('resize', fitCourt);
