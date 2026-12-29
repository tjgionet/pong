# Graph

The product's PRD graph. Status is a cache: the factory's proof query decides what is proven.

## Outcomes

| ID | Outcome | Factory outcome |
|---|---|---|
| [PRD-001](prd/PRD-001-single-player-pong-game-playable-on-android-and-desktop-with.md) | Single-player Pong game playable on Android and desktop with obstacles, lives, and score | outcomes/pong-game-v2.md |

## Jobs

| Job | Title | Requires | Anchors | Status |
|---|---|---|---|---|
| J-1 | Project scaffold: repository structure, Playwright setup, TypeScript config, and dependency verification | | `package.json`, `tsconfig.json`, `playwright.config.ts`, `src/` | delivered |
| J-2 | Render play area with player bumper at bottom and computer bumper at top | J-1 | `src/` | delivered |
| J-3 | Player bumper input: desktop arrow keys and A/D | J-2 | `src/` | delivered |
| J-4 | Player bumper input: Android finger drag | J-2 | `src/` | delivered |
| J-5 | Ball initialisation: starts at top of play area and travels downward | J-2 | `src/` | delivered |
| J-6 | Ball bounce off player bumper with angle determined by hit position | J-5 | `src/` | delivered |
| J-7 | Computer bumper always returns every ball | J-5 | `src/` | delivered |
| J-8 | Ball and computer bumper speed increase steadily over 2 minutes | J-5, J-7 | `src/` | delivered |
| J-9 | Lives system: 3 lives, lose one per ball past bumper, game ends on third loss | J-5 | `src/` | delivered |
| J-10 | Score: number of whole seconds survived, displayed on game end | J-9 | `src/` | delivered |
| J-11 | Win condition: surviving 2 full minutes ends game with fireworks | J-9, J-10 | `src/` | delivered |
| J-12 | Obstacles: appear at 30s, 60s, 90s and persist until game ends | J-9 | `src/` | delivered |
| J-13 | Obstacle collision effects: random direction, speed-up, and ball split (90s+) | J-12 | `src/` | delivered |
