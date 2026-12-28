export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

export interface GameState {
  canvasWidth: number;
  canvasHeight: number;
  playerBumper: { x: number; y: number; width: number; height: number };
  computerBumper: { x: number; y: number; width: number; height: number };
  ball: Ball;
  ballActive: boolean;
  lives: number;
  lastSpeed: number;
}

const STARTING_SPEED = 3;
const BALL_RADIUS = 8;

export function createInitialState(width: number, height: number): GameState {
  const bumperWidth = 80;
  const bumperHeight = 12;
  const margin = 20;

  // Ball starts at top of play area, horizontally centred, moves straight down
  const ballStartY = margin + bumperHeight + BALL_RADIUS + 5;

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
      y: ballStartY,
      vx: 0,
      vy: STARTING_SPEED,
      radius: BALL_RADIUS,
    },
    ballActive: true,
    lives: 3,
    lastSpeed: STARTING_SPEED,
  };
}

export function spawnBall(state: GameState): void {
  const margin = 20;
  const bumperHeight = 12;
  const ballStartY = margin + bumperHeight + state.ball.radius + 5;
  state.ball.x = state.canvasWidth / 2;
  state.ball.y = ballStartY;
  state.ball.vx = 0;
  state.ball.vy = state.lastSpeed; // positive = downward
  state.ballActive = true;
}

export function stepBall(state: GameState): void {
  if (!state.ballActive) return;

  const ball = state.ball;

  // Move ball
  ball.x += ball.vx;
  ball.y += ball.vy;

  // Side-wall bounce: reverse vx, preserve |vy| and speed
  if (ball.x - ball.radius <= 0) {
    ball.x = ball.radius;
    ball.vx = Math.abs(ball.vx);
  } else if (ball.x + ball.radius >= state.canvasWidth) {
    ball.x = state.canvasWidth - ball.radius;
    ball.vx = -Math.abs(ball.vx);
  }

  // Ball exits bottom → life lost
  if (ball.y - ball.radius > state.canvasHeight) {
    const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
    state.lastSpeed = speed;
    state.lives -= 1;
    state.ballActive = false;
  }

  // Ball exits top → bounce back (computer bumper missed)
  if (ball.y + ball.radius < 0) {
    ball.y = ball.radius;
    ball.vy = Math.abs(ball.vy);
  }
}
