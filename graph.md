# Graph

The product's PRD graph. Status is a cache: the factory's proof query decides what is proven.

## Outcomes

| ID | Outcome | Factory outcome |
|---|---|---|
| [PRD-001](prd/PRD-001-single-player-pong-game-playable-on-android-and-desktop-with.md) | Single-player Pong game playable on Android and desktop with obstacles, lives, and score | outcomes/pong-game-v2.md |
| [PRD-002](prd/PRD-002-pong-game-v3-frame-rate-independent-ball-speed-single-ball-r.md) | Pong Game v3: frame-rate-independent ball speed, single-ball respawn, fireworks layering, and stationary computer bumper | outcomes/pong-game-v3.md |
| [PRD-003](prd/PRD-003-pong-game-v4-45-angle-cap-random-computer-return-visibility.md) | Pong Game v4: 45° angle cap, random computer return, visibility pause, responsive court, and steady key speed | outcomes/pong-game-v4.md |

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
| J-18 | The ball takes the same time from top to bottom on every device and at every angle | J-8, J-11, J-13 | `src/` | open |
| J-15 | Ball respawn only after all balls have left play | J-18 | `src/` | open |
| J-16 | Fireworks drawn in front of end screen at full brightness, with score and Play Again readable | J-11 | `src/` | open |
| J-17 | Remove computer bumper speed ramp: bumper aligns with ball at constant speed from start to end | J-8 | `src/` | open |
| J-19 | Cap all ball angles at 45°: player bumper edges, new ball, obstacle, and split | J-18, J-15, J-6, J-13 | `src/` | open |
| J-20 | Computer bumper returns every ball at a random angle of up to 45° | J-19, J-7 | `src/` | open |
| J-21 | Pause everything while the game cannot be seen; resume instantly when visible again | J-18 | `src/` | open |
| J-22 | Responsive court: largest 2:3 rectangle that fits the screen, stable across resize and orientation change | J-2 | `src/` | open |
| J-23 | Steady keyboard speed: bumper moves at one fixed speed while a key is held, stops on release | J-3 | `src/` | open |
| J-24 | Touch drag moves bumper proportionally to finger travel relative to court size | J-4, J-22 | `src/` | open |
