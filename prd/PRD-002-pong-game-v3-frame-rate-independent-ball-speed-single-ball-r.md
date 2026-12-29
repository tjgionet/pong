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

- The ball's speed is calculated from elapsed wall-clock time, not from tick count, so that a faster refresh rate does not make the ball move faster [subject: ball speed frame-rate-independent wall-clock; serves 1]
- At the start of a game the ball takes approximately 3 seconds to cross the full height of the play area regardless of screen refresh rate [subject: ball speed starting value approx 3s crossing; serves 1]
- On screens refreshing at 60, 90, or 120 times per second the crossing time at game start is between 2 and 4 seconds [subject: ball speed crossing time 2-to-4s tolerance band; serves 1]
- Ball speed increases in equal discrete steps, with one step every 20 seconds of elapsed time, so that the ramp is stepped rather than a continuous slope [subject: ball speed equal steps every 20 seconds; serves 1]

### J-15 Ball respawn only after all balls have left play
Requires: J-13. Anchors: `src/`.

- While at least one ball is still in play, no new ball is introduced; a new ball starts only after the count of balls in play reaches zero [subject: no new ball while any ball in play; serves 2]
- When two balls are in play and one exits while the other remains, no new ball starts until the second ball also exits [subject: no new ball while second ball still in play; serves 2]
- After all balls have left play and the player has at least one life remaining, exactly one new ball starts [subject: one new ball starts after all balls gone; serves 2]
- The new ball starts at the top of the play area, horizontally centred, with zero horizontal velocity component [subject: new ball spawn position and zero horizontal velocity; serves 2]
- The new ball moves straight down at the speed the last ball had when it was lost [subject: new ball spawn speed matches last lost ball; serves 2]

### J-16 Fireworks drawn in front of end screen at full brightness, with score and Play Again readable
Requires: J-11. Anchors: `src/`.

- When the player wins, the fireworks animation element has a z-order that places it in front of (above) the end screen overlay so the fireworks are not obscured [subject: fireworks z-order above end screen overlay; serves 3]
- When the player wins, the fireworks animation is rendered at full brightness with no opacity or filter reduction applied to it [subject: fireworks full brightness no opacity reduction; serves 3]
- When the player wins and fireworks are shown, the score value remains visible on screen [subject: score visible during win fireworks; serves 3]
- When the player wins and fireworks are shown, the Play Again button remains visible on screen and can be activated to start a new game [subject: play-again button usable during win fireworks; serves 3]

### J-17 Remove computer bumper speed ramp: bumper aligns with ball at constant speed from start to end
Requires: J-8. Anchors: `src/`.

- Owner: change locked test tests/J-8/speed.spec.ts "computer bumper movement speed increases monotonically from game start to 2 minutes [J-8#3]" — outcome Done line 4 removes the speed ramp; the test must assert constant computer speed over 2 minutes, not monotonic increase [subject: owner change j-8 test monotonic computer speed; serves 4]
- Owner: change locked test tests/J-8/speed.spec.ts "computer bumper speed at 2 minutes is approximately twice its starting speed [J-8#4]" — outcome Done line 4 removes the speed ramp; the test must assert the speed at 2 minutes equals the starting speed, not twice it [subject: owner change j-8 test computer speed doubles; serves 4]
- Owner: change locked test tests/J-11/win.spec.ts "a game started with Play Again begins with the computer's bumper at its starting speed [J-11#10]" — outcome Done line 4 means constant speed throughout; the mid-game assertion "Computer speed at 100 s must be greater than at start" must be removed and replaced with an equal-to assertion [subject: owner change j-11 test computer speed after play-again; serves 4]
- From the start of a game to its end the data-computer-speed attribute holds the same constant value at elapsed times of 0, 20, 40, 60, 80, 100, and 120 seconds [subject: computer bumper speed constant throughout game; serves 4]
- The computer bumper lines up with the ball it tracks from the start of a game to its end, returning the ball, with no speed value that grows over time [subject: computer bumper aligns with ball no ramp; serves 4]
