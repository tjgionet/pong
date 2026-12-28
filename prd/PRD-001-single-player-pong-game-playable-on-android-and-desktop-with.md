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
Requires: J-1. Anchors: `src/`.

- On page load a canvas or equivalent play area is visible, the player's bumper is rendered at the bottom of the play area, and the computer's bumper is rendered at the top of the play area [subject: bumper initial position player at bottom computer at top; serves 3, 5]

### J-3 Player bumper input: desktop arrow keys and A/D
Requires: J-2. Anchors: `src/`.

- Pressing the left-arrow key moves the player's bumper to the left [subject: desktop arrow key input left arrow moves bumper left; serves 2]
- Pressing the right-arrow key moves the player's bumper to the right [subject: desktop arrow key input right arrow moves bumper right; serves 2]
- Pressing the A key moves the player's bumper to the left [subject: desktop ad key input a moves bumper left; serves 2]
- Pressing the D key moves the player's bumper to the right [subject: desktop ad key input d moves bumper right; serves 2]

### J-4 Player bumper input: Android finger drag
Requires: J-2. Anchors: `src/`.

- On a touch-capable viewport, dragging a finger to the left moves the player's bumper to the left [subject: android touch input drag left moves bumper left; serves 1]
- On a touch-capable viewport, dragging a finger to the right moves the player's bumper to the right [subject: android touch input drag right moves bumper right; serves 1]

### J-5 Ball initialisation: starts at top of play area and travels downward
Requires: J-2. Anchors: `src/`.

- At the start of each game the ball is at the top of the play area, horizontally centred, has zero horizontal velocity component, and moves straight down at the starting speed with no sideways movement [subject: ball initial state top position straight-down no horizontal; serves 3]
- After a life is lost, a new ball starts only when no ball remains in play; it starts at the top of the play area, horizontally centred, has zero horizontal velocity component, and moves straight down at the speed the last ball had when it was lost [subject: ball reset after life lost straight-down no horizontal; serves 3, 11]
- When a ball reaches the left or right edge of the play area it bounces back into the play area: its horizontal direction reverses, and its vertical direction and its speed do not change [subject: ball bounces off side walls; serves 4]

### J-6 Ball bounce off player bumper with angle determined by hit position
Requires: J-5. Anchors: `src/`.

- When the ball hits the player's bumper at the centre, the ball returns straight back at 0° offset from straight back [subject: player bumper bounce centre hit returns at 0 degrees; serves 4]
- When the ball hits the player's bumper at the leftmost edge, the ball returns at 70° to the left of straight back [subject: player bumper bounce left-edge hit returns at 70 degrees; serves 4]
- When the ball hits the player's bumper at the rightmost edge, the ball returns at 70° to the right of straight back [subject: player bumper bounce right-edge hit returns at 70 degrees; serves 4]
- When the ball hits the player's bumper at the point halfway between the centre and the left edge (25% offset from centre), the ball returns at 35° to the left of straight back [subject: player bumper bounce halfway-to-left-edge hit returns at 35; serves 4]
- When the ball hits the player's bumper at the point halfway between the centre and the right edge (25% offset from centre), the ball returns at 35° to the right of straight back [subject: player bumper bounce halfway-to-right-edge hit returns at 35; serves 4]
- The bounce angle changes linearly with hit position: a ball hitting at 10% offset from the centre (towards either edge) returns at 7° to that side of straight back [subject: player bumper bounce angle linear mapping at 10 percent; serves 4]
- When the ball clips or grazes only the edge of the player's bumper (contact point outside the bumper's top face but within the bumper's side), the hit is treated as a full edge hit and the ball returns at 70° to the corresponding side of straight back [subject: player bumper bounce clipped-edge treated as full edge hit; serves 4]

### J-7 Computer bumper always returns every ball
Requires: J-5. Anchors: `src/`.

- On every game tick when exactly one ball is in play, the computer's bumper moves so that it is aligned with that ball and the ball does not pass the top boundary [subject: computer bumper ai tracks single ball without missing; serves 5]
- On every game tick when two balls are in play, the computer's bumper moves so that it is aligned with the ball whose y-position is closest to the top of the play area and no ball passes the top boundary [subject: computer bumper ai tracks closest-to-top ball when two in; serves 5]
- When two balls are equidistant from the top of the play area, the computer's bumper tracks either one of the two balls and returns both balls without either passing the top boundary [subject: computer bumper ai tie-break tracks either ball and returns; serves 5]
- When a ball is moving away from the computer's bumper (downward, toward the player), the computer's bumper continues to track that ball's horizontal position on every game tick so that it is always aligned to intercept the ball when it returns upward [subject: computer bumper tracks ball even while ball moves downward; serves 5]
- The computer's bumper never extends past the left or right edge of the play area, including when the ball it tracks is at that edge [subject: computer bumper stays inside the play area; serves 5]

### J-8 Ball and computer bumper speed increase steadily over 2 minutes
Requires: J-5, J-7. Anchors: `src/`.

- The ball's speed goes up one equal level every 20 seconds, at 20, 40, 60, 80 and 100 seconds after game start; between those moments time does not change it, and it never goes down as time passes [subject: ball speed increases steadily over 2 minutes; serves 6]
- The ball starts at a speed slow enough for a child aged 5 to react, taking approximately 3 seconds to cross the full height of the play area, and by 2 minutes the ball's speed is approximately twice the starting speed [subject: ball speed starting value and final value child-playable; serves 6]
- The computer bumper's movement speed goes up one equal level every 20 seconds, at 20, 40, 60, 80 and 100 seconds after game start; between those moments it stays the same, and it never goes down as time passes [subject: computer bumper speed increases steadily over 2 minutes; serves 7]
- The computer bumper's movement speed at 2 minutes is approximately twice its starting speed [subject: computer bumper speed doubles by 2-minute mark; serves 7]
- When a ball splits into two balls, each of the two balls continues to follow the same shared speed ramp as if no split had occurred, and neither ball begins a new independent acceleration baseline from the moment of the split [subject: ball speed after split split balls share the global speed; serves 6]

### J-9 Lives system: 3 lives, lose one per ball past bumper, game ends on third loss
Requires: J-5. Anchors: `src/`.

- The player starts each game with exactly 3 lives [subject: lives starts at 3; serves 11]
- Each time a ball passes the player's bumper exactly one life is deducted [subject: lives one lost per ball past bumper; serves 11]
- When two balls pass the player's bumper on the same game tick and the player still has more than two lives remaining, exactly two lives are deducted in total and the game continues [subject: lives two deducted simultaneously when lives remain; serves 11]
- When two balls pass the player's bumper on the same game tick and the player has exactly two lives remaining, exactly two lives are deducted, the life count reaches zero, and the game ends immediately [subject: lives simultaneous two-ball loss triggers game end when two; serves 11, 12]
- The life count never goes below zero regardless of how many balls pass the bumper on a single tick [subject: lives never below zero; serves 11]
- When the third life is lost, the score is frozen immediately before any other end-of-game cleanup occurs on that tick [subject: game over score freezes first on third life lost; serves 12]
- When the third life is lost, all balls currently in play are removed from the play area after the score is frozen [subject: game over balls removed after score frozen; serves 12]
- When the third life is lost, no further player input is accepted from that tick onward [subject: game over player input rejected after third life lost; serves 12]
- When the third life is lost, all balls stop moving from that tick onward [subject: game over ball motion halts on third life lost; serves 12]
- When the third life is lost, obstacles stop any activity from that tick onward [subject: game over obstacles halt on third life lost; serves 12]
- When the third life is lost, the game timer stops incrementing from that tick onward [subject: game over timer stops on third life lost; serves 12]

### J-10 Score: number of whole seconds survived, displayed on game end
Requires: J-9. Anchors: `src/`.

- The score is calculated as the floor (truncation toward zero) of the number of seconds elapsed since game start at the moment the game ends, so that a game ending at 45.9 seconds scores 45 [subject: score calculation floor truncation whole seconds; serves 14]
- The score value is frozen at the moment the game ends and does not change while the end screen is displayed [subject: score frozen does not tick during end screen; serves 14]
- The score is displayed to the player when the game ends due to losing all 3 lives [subject: score display shown on loss; serves 12]
- The score is displayed to the player when the game ends due to surviving 2 full minutes [subject: score display shown on 2-minute survival; serves 13]

### J-11 Win condition: surviving 2 full minutes ends game with fireworks
Requires: J-9, J-10. Anchors: `src/`.

- When the game timer reaches exactly 120 seconds and the player has not yet lost all lives on that same tick, the game ends and a fireworks animation is displayed [subject: win condition fireworks on 2-minute survival; serves 13]
- If the player's last life is lost on the same tick that the game timer reaches 120 seconds, the outcome is a loss: the game ends immediately with no fireworks [subject: win condition simultaneous loss and timer tie resolved as; serves 12, 13]
- The game does not end due to the timer before 120 seconds have elapsed when the player still has at least one life remaining [subject: win condition game does not end prematurely before 120 s; serves 13]
- No fireworks animation is shown when the game ends due to the player losing all 3 lives [subject: loss condition no fireworks on third life lost; serves 12]
- The end screen displays a Play Again button after a loss and after a win, and activating it starts a new game [subject: play again button starts a new game; serves 12, 13]
- A game started with Play Again begins with 3 lives [subject: play again resets lives to 3; serves 12, 13]
- A game started with Play Again begins with a score of 0, whatever the last game's score was [subject: play again resets score to 0; serves 12, 13]
- A game started with Play Again begins with the game timer at 0 [subject: play again resets timer to 0; serves 12, 13]
- A game started with Play Again begins with the ball at the starting speed [subject: play again resets ball speed; serves 12, 13]
- A game started with Play Again begins with the computer's bumper at its starting speed [subject: play again resets computer bumper speed; serves 12, 13]
- A game started with Play Again begins with no obstacles in the play area [subject: play again clears obstacles; serves 12, 13]
- A game started with Play Again begins with exactly one ball in play, and no ball from the last game remains [subject: play again clears balls from the last game; serves 12, 13]

### J-12 Obstacles: appear at 30s, 60s, 90s and persist until game ends
Requires: J-9. Anchors: `src/`.

- An obstacle appears in the play area at the moment the game timer first reaches 30 seconds, another at the moment it first reaches 60 seconds, and another at the moment it first reaches 90 seconds, with each appearing on the tick that crosses its threshold [subject: obstacles appear promptly at 30s 60s 90s threshold tick; serves 8]
- Each obstacle remains visible and active from the moment it appears until the game ends [subject: obstacles persist until game ends; serves 8]
- No obstacle overlaps another obstacle, the ball's starting position, or any position the player's bumper or the computer's bumper can reach [subject: obstacles all three positions distinct and non-overlapping; serves 8]
- The three fixed obstacle positions are pre-assigned so that a valid non-overlapping placement is always available when each obstacle appears [subject: obstacles fixed placement always succeeds no runtime failure; serves 8]

### J-13 Obstacle collision effects: random direction, speed-up, and ball split (90s+)
Requires: J-12. Anchors: `src/`.

- When a ball hits an obstacle when strictly less than 90 seconds have elapsed, a ball split does not occur [subject: obstacle hit before 90s split excluded; serves 9]
- When a ball hits an obstacle before 90 seconds have elapsed, the ball can move in a random direction as one possible outcome, and that random direction must differ from the ball's current direction of travel [subject: obstacle hit before 90s random direction differs from; serves 9]
- When a ball hits an obstacle before 90 seconds have elapsed, the ball can speed up as one possible outcome [subject: obstacle hit before 90s speed-up is a reachable outcome; serves 9]
- When a ball hits an obstacle at or after 90 seconds and fewer than 2 balls are currently in play, the ball can move in a random direction as one possible outcome, and that random direction must differ from the ball's current direction of travel [subject: obstacle hit at 90s fewer-than-2 random direction differs; serves 9]
- When a ball hits an obstacle at or after 90 seconds and fewer than 2 balls are currently in play, the ball can speed up as one possible outcome [subject: obstacle hit at 90s with fewer than 2 balls speed-up is; serves 9]
- When a ball hits an obstacle at or after 90 seconds and fewer than 2 balls are currently in play, the ball can split into two balls as one possible outcome, and when a split occurs the two balls travel in different directions from one another [subject: obstacle hit at 90s fewer-than-2 split produces two; serves 9]
- After a ball hits an obstacle, whatever the effect, no ball leaves the hit travelling closer than 20° to horizontal [subject: obstacle hit leaves ball at least 20 from horizontal; serves 9]
- When a ball hits an obstacle at or after 90 seconds and 2 balls are already in play, a ball split does not occur [subject: obstacle hit at 90s with 2 balls split suppressed; serves 9, 10]
- When a ball hits an obstacle at or after 90 seconds and 2 balls are already in play, the ball can move in a random direction as one possible fallback outcome, and that random direction must differ from the ball's current direction of travel [subject: obstacle hit at 90s 2-balls random direction fallback; serves 9, 10]
- When a ball hits an obstacle at or after 90 seconds and 2 balls are already in play, the ball can speed up as one possible fallback outcome [subject: obstacle hit at 90s with 2 balls speed-up fallback is; serves 9, 10]
- There are never more than 2 balls in play at the same time regardless of how many obstacle hits occur [subject: ball count cap never more than 2; serves 10]
