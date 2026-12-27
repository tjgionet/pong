export interface GameState {
  canvasWidth: number;
  canvasHeight: number;
  playerBumper: { x: number; y: number; width: number; height: number };
  computerBumper: { x: number; y: number; width: number; height: number };
}

export function createInitialState(width: number, height: number): GameState {
  const bumperWidth = 80;
  const bumperHeight = 12;
  const margin = 20;

  return {
    canvasWidth: width,
    canvasHeight: height,
    playerBumper: {
      x: (width - bumperWidth) / 2,
      y: height - margin - bumperHeight,
      width: bumperWidth,
      height: bumperHeight,
    },
    computerBumper: {
      x: (width - bumperWidth) / 2,
      y: margin,
      width: bumperWidth,
      height: bumperHeight,
    },
  };
}
