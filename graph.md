# Graph

The product's PRD graph. Status is a cache: the factory's proof query decides what is proven.

## Outcomes

| ID | Outcome | Factory outcome |
|---|---|---|
| [PRD-001](prd/PRD-001-single-player-pong-game-playable-on-android-and-desktop-with.md) | Single-player Pong game playable on Android and desktop with obstacles, lives, and score | outcomes/pong-game-v2.md |

## Jobs

| Job | Title | Requires | Anchors | Status |
|---|---|---|---|---|
| J-1 | Project scaffold: repository structure, Playwright setup, TypeScript config, and dependency verification | | `package.json`, `tsconfig.json`, `playwright.config.ts`, `src/` | open |
| J-2 | Render play area with player bumper at bottom and computer bumper at top | J-1 | `src/game.ts`, `src/renderer.ts`, `tests/render.spec.ts` | open |
| J-3 | Player bumper input: desktop arrow keys and A/D | J-2 | `src/input.ts`, `tests/desktop-input.spec.ts` | open |
| J-4 | Player bumper input: Android finger drag | J-2 | `src/input.ts`, `tests/touch-input.spec.ts` | open |
| J-5 | Ball initialisation: starts at top of play area and travels downward | J-2 | `src/ball.ts`, `tests/ball-init.spec.ts` | open |
| J-6 | Ball bounce off player bumper with angle determined by hit position | J-5 | `src/ball.ts`, `src/physics.ts`, `tests/ball-bounce.spec.ts` | open |
| J-7 | Computer bumper always returns every ball | J-5 | `src/computer.ts`, `tests/computer-bumper.spec.ts` | open |
| J-8 | Ball and computer bumper speed increase steadily over 2 minutes | J-5, J-7 | `src/ball.ts`, `src/computer.ts`, `src/speed.ts`, `tests/speed-ramp.spec.ts` | open |
| J-9 | Lives system: 3 lives, lose one per ball past bumper, game ends on third loss | J-5 | `src/lives.ts`, `src/game.ts`, `tests/lives.spec.ts` | open |
| J-10 | Score: number of whole seconds survived, displayed on game end | J-9 | `src/score.ts`, `src/ui.ts`, `tests/score.spec.ts` | open |
| J-11 | Win condition: surviving 2 full minutes ends game with fireworks | J-9, J-10 | `src/game.ts`, `src/ui.ts`, `tests/win-loss.spec.ts` | open |
| J-12 | Obstacles: appear at 30s, 60s, 90s and persist until game ends | J-9 | `src/obstacle.ts`, `src/game.ts`, `tests/obstacles.spec.ts` | open |
| J-13 | Obstacle collision effects: random direction, speed-up, and ball split (90s+) | J-12 | `src/obstacle.ts`, `src/ball.ts`, `tests/obstacle-effects.spec.ts` | open |
