import { type GameState } from './game.ts';

/**
 * Move the computer bumper on each game tick so its centre aligns with the
 * tracked ball's x-coordinate, clamped to stay within the play area.
 *
 * Rules:
 *   - One active ball   → track that ball.
 *   - Two active balls  → track the one with the smallest y (closest to top).
 *   - Equidistant       → track ball1 (first in comparison).
 *   - Ball moving away  → still track its current x every tick.
 *   - Clamp left edge   → computerBumper.x >= 0.
 *   - Clamp right edge  → computerBumper.x + width <= canvasWidth.
 */
export function moveComputerBumper(state: GameState): void {
  const { ball, ball2, computerBumper, canvasWidth } = state;

  // Determine which ball to track
  let trackedX: number | null = null;

  if (ball.active && ball2.active) {
    // Track the one closest to the top (smallest y)
    if (ball2.y < ball.y) {
      trackedX = ball2.x;
    } else {
      // ball.y <= ball2.y: track ball (also handles equidistant case)
      trackedX = ball.x;
    }
  } else if (ball.active) {
    trackedX = ball.x;
  } else if (ball2.active) {
    trackedX = ball2.x;
  }

  if (trackedX === null) return;

  // Centre the bumper on trackedX
  const halfWidth = computerBumper.width / 2;
  let newX = trackedX - halfWidth;

  // Clamp to play area
  newX = Math.max(0, Math.min(canvasWidth - computerBumper.width, newX));

  computerBumper.x = newX;
}
