# PRD-002: Pong Game v3: frame-rate-independent ball speed, single-ball respawn, fireworks layering, and stationary computer bumper

Outcome: outcomes/pong-game-v3.md in tjgionet/minimum-viable-factory, approved by the owner.
Personas: child aged 5 and up, Android phone user, desktop user

## Done when
- The ball's pace is the same on every screen: at the start of a game it takes about 3 seconds to cross the height of the play area, whether the screen refreshes 60, 90 or 120 times a second.
- While a ball is still in play, no new ball starts; once none is left and the player has lives, one new ball starts.
- When the player wins, the fireworks are drawn in front of the end screen, in full brightness, and the score and the Play Again button can still be read and used.
- The computer's bumper has no speed that changes with time: from the start of a game to its end it lines up with the ball it tracks and returns it. This replaces version 2's rule that it gets faster.

## Jobs

### J-14 Frame-rate-independent ball speed: constant pace at 60, 90, and 120 Hz
Requires: J-8. Anchors: `src/`.

- At the start of a game the ball takes approximately 3 seconds to cross the full height of the play area regardless of screen refresh rate; on screens refreshing at 60, 90, or 120 times per second the crossing time is between 2 and 4 seconds [subject: ball speed starting value and final value child-playable; replaces J-8#2; serves 1]
- The ball's speed is calculated from elapsed wall-clock time, not from tick count, so that a faster refresh rate does not make the ball move faster [subject: ball speed frame rate independent; serves 1]

### J-15 Ball respawn only after all balls have left play
Requires: J-13. Anchors: `src/`.

- After a life is lost, a new ball starts only when no ball remains in play; it starts at the top of the play area, horizontally centred, has zero horizontal velocity component, and moves straight down at the speed the last ball had when it was lost [subject: ball reset after life lost straight-down no horizontal; replaces J-5#2; serves 2]

### J-16 Fireworks drawn in front of end screen at full brightness, with score and Play Again readable
Requires: J-11. Anchors: `src/`.

- When the player wins, the fireworks animation is rendered in front of (above) the end screen overlay so it is not obscured, appears at full brightness, and both the score and the Play Again button remain visible and usable [subject: win fireworks layering in front of end screen; serves 3]

### J-17 Remove computer bumper speed ramp: bumper aligns with ball at constant speed from start to end
Requires: J-8. Anchors: `src/`.

- From the start of a game to its end the computer's bumper moves at a fixed speed that does not change with elapsed time; the data-computer-speed attribute holds the same value at 0, 20, 40, 60, 80, 100, and 120 seconds [subject: computer bumper speed constant no ramp; replaces J-8#3; serves 4]
- Owner: change locked test tests/J-8/speed.spec.ts "computer bumper movement speed increases monotonically from game start to 2 minutes [J-8#3]" — the outcome requires the computer bumper speed to be constant, not increasing; this test must be replaced with one that asserts no change in computer speed over 2 minutes (outcome Done line 4; replaces live criterion J-8#3) [subject: computer bumper speed constant no ramp; serves 4]
- Owner: change locked test tests/J-8/speed.spec.ts "computer bumper speed at 2 minutes is approximately twice its starting speed [J-8#4]" — the outcome removes the rule that the computer bumper gets faster, so the twice-speed assertion must be removed; the new test asserts the speed at 2 minutes equals the speed at start (outcome Done line 4; replaces live criterion J-8#4) [subject: computer bumper speed doubles by 2-minute mark; replaces J-8#4; serves 4]
- Owner: change locked test tests/J-11/win.spec.ts "a game started with Play Again begins with the computer's bumper at its starting speed [J-11#10]" — with no speed ramp the computer bumper has only one speed; the test must be updated to assert that after Play Again the computer speed is the same constant value it has throughout a game, not a reset from an elevated ramp value (outcome Done line 4; refines J-11#10) [subject: play again resets computer bumper speed; refines J-11#10; serves 4]
