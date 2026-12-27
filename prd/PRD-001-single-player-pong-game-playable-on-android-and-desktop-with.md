# PRD-001: Single-player Pong game playable on Android and desktop with obstacles, lives, and score

Outcome: outcomes/pong-game-v2.md in tjgionet/minimum-viable-factory, approved by the owner.
Personas: child aged 5 and up, Android phone user, desktop user

## Done when
- On Android, dragging a finger left or right moves the player's bumper in that direction.
- On desktop, pressing the left/right arrow keys or A/D moves the player's bumper in that direction.
- The ball starts at the top of the play area and travels downward at the start of each game.
- The ball bounces off the player's bumper at an angle of up to 70° either side of straight back, with the angle determined by where on the bumper the ball hits.
- The computer's bumper at the top returns every ball without missing.
- The ball's speed increases steadily from the start until 2 minutes have elapsed.
- The computer's bumper speed increases steadily from the start until 2 minutes have elapsed.
- A new obstacle appears in the play area at 30 seconds, 60 seconds, and 90 seconds, and each obstacle remains visible until the game ends.
- Hitting an obstacle causes one of: the ball moving in a random direction, the ball speeding up, or (only at 90 seconds or later) the ball splitting into a second ball.
- There are never more than 2 balls in play at the same time.
- The player starts each game with 3 lives and loses exactly one life for each ball that passes their bumper.
- When the player's third life is lost the game ends immediately, shows the final score, and displays no fireworks.
- When the player survives for 2 full minutes the game ends, shows the final score, and displays a fireworks animation.
- The score displayed is the number of whole seconds the player survived.

## Jobs

### J-1 Project scaffold: repository structure, Playwright setup, TypeScript config, and dependency verification
Requires: none. Anchors: `package.json`, `tsconfig.json`, `playwright.config.ts`, `src/`.

- The repository contains a package.json with all runtime and dev dependencies listed; each dependency is verified to exist under its exact name, is not a near-miss of a popular package, is old enough, is licensed for use, has no known critical vulnerability, and runs no disallowed install script (ER-002) [subject: dependency verification verified before merge; serves 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
- A Playwright browser test suite is configured and can open the game's HTML entry point in a real browser (ADR-0024) [subject: playwright setup real-browser test suite configured; serves 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
- A TypeScript type-check script (tsc --noEmit) exits with code 0 on a clean project (ADR-0027) [subject: type check passes on clean project; serves 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
- No file in any commit contains an access key, token, or private key (ER-001) [subject: secrets none committed; serves 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]

### J-2 Render play area with player bumper at bottom and computer bumper at top
Requires: J-1. Anchors: `src/game.ts`, `src/renderer.ts`, `tests/render.spec.ts`.

- On page load a canvas or equivalent play area is visible, the player's bumper is rendered at the bottom of the play area, and the computer's bumper is rendered at the top of the play area [subject: bumper initial position player at bottom computer at top; serves 3, 5]

### J-3 Player bumper input: desktop arrow keys and A/D
Requires: J-2. Anchors: `src/input.ts`, `tests/desktop-input.spec.ts`.

- Pressing the left-arrow key moves the player's bumper to the left [subject: desktop arrow key input left arrow moves bumper left; serves 2]
- Pressing the right-arrow key moves the player's bumper to the right [subject: desktop arrow key input right arrow moves bumper right; serves 2]
- Pressing the A key moves the player's bumper to the left [subject: desktop ad key input a moves bumper left; serves 2]
- Pressing the D key moves the player's bumper to the right [subject: desktop ad key input d moves bumper right; serves 2]

### J-4 Player bumper input: Android finger drag
Requires: J-2. Anchors: `src/input.ts`, `tests/touch-input.spec.ts`.

- On a touch-capable viewport, dragging a finger to the left moves the player's bumper to the left [subject: android touch input drag left moves bumper left; serves 1]
- On a touch-capable viewport, dragging a finger to the right moves the player's bumper to the right [subject: android touch input drag right moves bumper right; serves 1]

### J-5 Ball initialisation: starts at top of play area and travels downward
Requires: J-2. Anchors: `src/ball.ts`, `tests/ball-init.spec.ts`.

- At game start the ball is positioned at the top of the play area and its initial velocity has a downward (positive-y) component [subject: ball initial state top position downward velocity; serves 3]
- After a life is lost and no ball remains in play, a new ball is positioned at the top of the play area and its initial velocity has a downward (positive-y) component, matching the game-start behaviour [subject: ball reset after life lost top position downward velocity; serves 3, 11]

### J-6 Ball bounce off player bumper with angle determined by hit position
Requires: J-5. Anchors: `src/ball.ts`, `src/physics.ts`, `tests/ball-bounce.spec.ts`.

- When the ball hits the player's bumper at the centre, the ball returns straight back at 0° offset from straight back [subject: player bumper bounce centre hit returns at 0 degrees; serves 4]
- When the ball hits the player's bumper at the leftmost edge, the ball returns at 70° to the left of straight back [subject: player bumper bounce left-edge hit returns at 70 degrees; serves 4]
- When the ball hits the player's bumper at the rightmost edge, the ball returns at 70° to the right of straight back [subject: player bumper bounce right-edge hit returns at 70 degrees; serves 4]
- When the ball hits the player's bumper at the point halfway between the centre and the left edge (25% offset from centre), the ball returns at 35° to the left of straight back [subject: player bumper bounce halfway-to-left-edge hit returns at 35; serves 4]
- When the ball hits the player's bumper at the point halfway between the centre and the right edge (25% offset from centre), the ball returns at 35° to the right of straight back [subject: player bumper bounce halfway-to-right-edge hit returns at 35; serves 4]

### J-7 Computer bumper always returns every ball
Requires: J-5. Anchors: `src/computer.ts`, `tests/computer-bumper.spec.ts`.

- On every game tick when exactly one ball is in play, the computer's bumper moves so that it is aligned with that ball and the ball does not pass the top boundary [subject: computer bumper ai tracks single ball without missing; serves 5]
- On every game tick when two balls are in play, the computer's bumper moves so that it is aligned with the ball whose y-position is closest to the top of the play area and no ball passes the top boundary [subject: computer bumper ai tracks closest-to-top ball when two in; serves 5]
- When two balls are equidistant from the top of the play area, the computer's bumper tracks either one of the two balls and returns both balls without either passing the top boundary [subject: computer bumper ai tie-break tracks either ball and returns; serves 5]

### J-8 Ball and computer bumper speed increase steadily over 2 minutes
Requires: J-5, J-7. Anchors: `src/ball.ts`, `src/computer.ts`, `src/speed.ts`, `tests/speed-ramp.spec.ts`.

- The ball's speed increases continuously and monotonically from game start until 2 minutes have elapsed, and does not increase after 2 minutes [subject: ball speed increases steadily up to 2 minutes; serves 6]
- The computer bumper's movement speed increases continuously and monotonically from game start until 2 minutes have elapsed, and does not increase after 2 minutes [subject: computer bumper speed increases steadily up to 2 minutes; serves 7]
- When a ball splits into two balls, each of the two balls continues to follow the same shared speed ramp as if no split had occurred, and neither ball begins a new independent acceleration baseline from the moment of the split [subject: ball speed after split split balls share the global speed; serves 6]

### J-9 Lives system: 3 lives, lose one per ball past bumper, game ends on third loss
Requires: J-5. Anchors: `src/lives.ts`, `src/game.ts`, `tests/lives.spec.ts`.

- The player starts each game with exactly 3 lives [subject: lives starts at 3; serves 11]
- Each time a ball passes the player's bumper exactly one life is deducted [subject: lives one lost per ball past bumper; serves 11]
- When two balls pass the player's bumper on the same game tick and the player still has more than two lives remaining, exactly two lives are deducted in total and the game continues [subject: lives two deducted simultaneously when lives remain; serves 11]
- When two balls pass the player's bumper on the same game tick and the player has exactly two lives remaining, exactly two lives are deducted, the life count reaches zero, and the game ends immediately [subject: lives simultaneous two-ball loss triggers game end when two; serves 11, 12]
- The life count never goes below zero regardless of how many balls pass the bumper on a single tick [subject: lives never below zero; serves 11]
- When the third life is lost the game ends immediately: no further player input is accepted, all balls stop moving, obstacles stop, and the game timer and score stop incrementing [subject: game over all game activity halts immediately on third life; serves 12]
- When the game ends due to the third life being lost, all balls currently in play are removed from the play area [subject: game over all balls removed on immediate game end; serves 12]

### J-10 Score: number of whole seconds survived, displayed on game end
Requires: J-9. Anchors: `src/score.ts`, `src/ui.ts`, `tests/score.spec.ts`.

- The score is calculated as the number of whole seconds elapsed since game start at the moment the game ends [subject: score calculation whole seconds survived; serves 14]
- The score value is frozen at the moment the game ends and does not change while the end screen is displayed [subject: score frozen does not tick during end screen; serves 14]
- The score is displayed to the player when the game ends due to losing all 3 lives [subject: score display shown on loss; serves 12]
- The score is displayed to the player when the game ends due to surviving 2 full minutes [subject: score display shown on 2-minute survival; serves 13]

### J-11 Win condition: surviving 2 full minutes ends game with fireworks
Requires: J-9, J-10. Anchors: `src/game.ts`, `src/ui.ts`, `tests/win-loss.spec.ts`.

- When the game timer reaches exactly 120 seconds without the player having lost all lives, the game ends and a fireworks animation is displayed [subject: win condition fireworks on 2-minute survival; serves 13]
- The game does not end due to the timer before 120 seconds have elapsed when the player still has at least one life remaining [subject: win condition game does not end prematurely before 120 s; serves 13]
- No fireworks animation is shown when the game ends due to the player losing all 3 lives [subject: loss condition no fireworks on third life lost; serves 12]
- The end screen (shown after the game ends, with fireworks following a win) displays a Play Again button that, when activated, starts a new game [subject: end screen play again button starts new game; serves 13, 12]

### J-12 Obstacles: appear at 30s, 60s, 90s and persist until game ends
Requires: J-9. Anchors: `src/obstacle.ts`, `src/game.ts`, `tests/obstacles.spec.ts`.

- An obstacle appears in the play area at 30 seconds, another at 60 seconds, and another at 90 seconds after game start [subject: obstacles appear at 30s 60s 90s; serves 8]
- Each obstacle remains visible and active from the moment it appears until the game ends [subject: obstacles persist until game ends; serves 8]
- Each obstacle is placed at one of three fixed positions that never overlap each other, the player's bumper, or the computer's bumper, ensuring a valid non-overlapping position is always available when each obstacle appears [subject: obstacles fixed non-overlapping placement always succeeds; serves 8]

### J-13 Obstacle collision effects: random direction, speed-up, and ball split (90s+)
Requires: J-12. Anchors: `src/obstacle.ts`, `src/ball.ts`, `tests/obstacle-effects.spec.ts`.

- When a ball hits an obstacle before 90 seconds have elapsed, a ball split does not occur [subject: obstacle hit before 90s split excluded; serves 9]
- When a ball hits an obstacle before 90 seconds have elapsed, the ball can move in a random direction as one possible outcome [subject: obstacle hit before 90s random direction is a reachable; serves 9]
- When a ball hits an obstacle before 90 seconds have elapsed, the ball can speed up as one possible outcome [subject: obstacle hit before 90s speed-up is a reachable outcome; serves 9]
- When a ball hits an obstacle at or after 90 seconds and fewer than 2 balls are currently in play, the ball can move in a random direction as one possible outcome [subject: obstacle hit at 90s with fewer than 2 balls random direction; serves 9]
- When a ball hits an obstacle at or after 90 seconds and fewer than 2 balls are currently in play, the ball can speed up as one possible outcome [subject: obstacle hit at 90s with fewer than 2 balls speed-up is; serves 9]
- When a ball hits an obstacle at or after 90 seconds and fewer than 2 balls are currently in play, the ball can split into two balls as one possible outcome [subject: obstacle hit at 90s with fewer than 2 balls split is; serves 9]
- A collision where game elapsed time is strictly less than 90 seconds at the moment of impact does not produce a ball split [subject: obstacle hit boundary split not triggered before elapsed; serves 9]
- When a ball hits an obstacle at or after 90 seconds and 2 balls are already in play, a ball split does not occur [subject: obstacle hit at 90s with 2 balls split suppressed; serves 9, 10]
- When a ball hits an obstacle at or after 90 seconds and 2 balls are already in play, the ball can move in a random direction as one possible fallback outcome [subject: obstacle hit at 90s with 2 balls random direction fallback; serves 9, 10]
- When a ball hits an obstacle at or after 90 seconds and 2 balls are already in play, the ball can speed up as one possible fallback outcome [subject: obstacle hit at 90s with 2 balls speed-up fallback is; serves 9, 10]
- There are never more than 2 balls in play at the same time regardless of how many obstacle hits occur [subject: ball count cap never more than 2; serves 10]
