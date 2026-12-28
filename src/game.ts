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

const STARTING_SPEED = 3;
const BALL_RADIUS = 8;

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
    ball: {
      x: width / 2,
      y: BALL_RADIUS + 30,
      vx: 0,
      vy: STARTING_SPEED,
      radius: BALL_RADIUS,
      active: true,
    },
    ball2: {
      x: width / 2,
      y: BALL_RADIUS + 30,
      vx: 0,
      vy: STARTING_SPEED,
      radius: BALL_RADIUS,
      active: false,
    },
    lives: 3,
    startingSpeed: STARTING_SPEED,
  };
}
