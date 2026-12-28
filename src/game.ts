export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  active: boolean;
}

export interface GameState {
  canvasWidth: number;
  canvasHeight: number;
  playerBumper: { x: number; y: number; width: number; height: number };
  computerBumper: { x: number; y: number; width: number; height: number };
  ball: Ball;
  ball2: Ball;
  lives: number;
  startingSpeed: number;
}

// Starting speed is set to canvasHeight/(3*60) in renderer.ts for the ramp.
// Keep a reasonable default here for non-renderer uses.
const STARTING_SPEED = 3;
const BALL_RADIUS = 8;

export function createInitialState(width: number, height: number): GameState {
  const bumperWidth = 80;
  const bumperHeight = 12;
  const margin = 20;

  // Starting speed for a child: canvas height / (3 seconds * 60 fps)
  const startingSpeed = height / (3 * 60);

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
    ball: {
      x: width / 2,
      y: BALL_RADIUS + 30,
      vx: 0,
      vy: startingSpeed,
      radius: BALL_RADIUS,
      active: true,
    },
    ball2: {
      x: width / 2,
      y: BALL_RADIUS + 30,
      vx: 0,
      vy: startingSpeed,
      radius: BALL_RADIUS,
      active: false,
    },
    lives: 3,
    startingSpeed: startingSpeed,
  };

  void STARTING_SPEED;
}
