// src/resize.ts
// Responsible for sizing the court (#court-wrapper + canvas) to maintain a 2:3
// aspect ratio, fit within the viewport, and touch two opposite edges.
// Runs in the browser.

function fitCourt(): void {
  const wrapper = document.getElementById('court-wrapper');
  if (!wrapper) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Target ratio: 2 wide : 3 tall  =>  width/height = 2/3
  // Fit by width: height = width * 3/2
  // Fit by height: width = height * 2/3
  // Pick whichever fits without overflow

  const widthIfFitByHeight = Math.floor(vh * 2 / 3);
  const heightIfFitByWidth = Math.floor(vw * 3 / 2);

  let courtW: number;
  let courtH: number;

  if (heightIfFitByWidth <= vh) {
    // Fit by width: court touches left+right edges
    courtW = vw;
    courtH = heightIfFitByWidth;
  } else {
    // Fit by height: court touches top+bottom edges
    courtW = widthIfFitByHeight;
    courtH = vh;
  }

  wrapper.style.width = courtW + 'px';
  wrapper.style.height = courtH + 'px';
}

fitCourt();
window.addEventListener('resize', fitCourt);
