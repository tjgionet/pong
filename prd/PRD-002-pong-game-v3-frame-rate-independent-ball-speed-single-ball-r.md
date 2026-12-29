# PRD-002: Pong Game v3: frame-rate-independent ball speed, single-ball respawn, fireworks layering, and stationary computer bumper

Outcome: outcomes/pong-game-v3.md in tjgionet/minimum-viable-factory, approved by the owner.
Personas: child aged 5 and up, Android phone user, desktop user

## Done when
- The ball's pace is the same on every screen: at the start of a game it takes about 3 seconds to cross the height of the play area, whether the screen refreshes 60, 90 or 120 times a second. This is measured as if the ball went straight down; a ball that starts at an angle has the same speed and may take longer.
- While a ball is still in play, no new ball starts; once none is left and the player has lives, one new ball starts.
- When the player wins, the fireworks are drawn in front of the end screen, in full brightness, and the score and the Play Again button can still be read and used.
- The computer's bumper has no speed that changes with time: from the start of a game to its end it lines up with the ball it tracks and returns it. This replaces version 2's rule that it gets faster.
- Every new ball, at the start of a game and after a lost life, leaves the computer's bumper at the top at a random angle of up to 70° either side of straight down, the same angles the player's bumper can give. This replaces version 2's rules that a new ball starts straight down.

## Jobs

### J-14 Frame-rate-independent ball speed: constant pace at 60, 90, and 120 Hz
Requires: J-8. Anchors: `src/`.

- The ball's position is updated each frame by multiplying its velocity by the number of wall-clock milliseconds elapsed since the last frame, so the refresh rate does not affect distance travelled per second [subject: ball position uses wall-clock delta-ms per frame; serves 1]
- At the start of a game the crossing time at 120 Hz is no shorter than the crossing time at 60 Hz, measured as canvasHeight divided by the ball's reported speed at elapsed=0 [subject: crossing time not shorter at 120 hz than 60 hz; serves 1]
- At the start of a game the ball takes approximately 3 seconds to cross the full height of the play area regardless of screen refresh rate [subject: ball speed starting value approx 3s crossing; serves 1]
- At game start on a 60 Hz screen the crossing time is between 2 and 4 seconds [subject: ball speed crossing time 2-to-4s at 60 hz; serves 1]
- At game start on a 90 Hz screen the crossing time is between 2 and 4 seconds [subject: ball speed crossing time 2-to-4s at 90 hz; serves 1]
- At game start on a 120 Hz screen the crossing time is between 2 and 4 seconds [subject: ball speed crossing time 2-to-4s at 120 hz; serves 1]
- The ball's speed goes up at 20, 40, 60, 80 and 100 seconds of elapsed time, and does not change with time between those moments [subject: ball speed changes only at 20 second marks; serves 1]
- Each time the ball's speed goes up with time, it goes up by the same amount [subject: ball speed steps are equal; serves 1]

### J-15 Ball respawn only after all balls have left play
Requires: J-13. Anchors: `src/`.

- While at least one ball is still in play, no new ball is introduced; a new ball starts only after the count of balls in play reaches zero [subject: no new ball while any ball in play; serves 2]
- When two balls are in play and one exits while the other remains, no new ball starts until the second ball also exits [subject: no new ball while second ball still in play; serves 2]
- After all balls have left play and the player has at least one life remaining, exactly one new ball starts [subject: one new ball starts after all balls gone; serves 2]
- Every new ball, at the start of a game and after a lost life, starts at the top of the play area, horizontally centred [subject: new ball spawn position top centred; serves 5]
- At the start of a game the ball leaves the computer's bumper at a random angle of up to 70° either side of straight down [subject: first ball angle random up to 70 degrees; replaces J-5#1; serves 5]
- After a lost life the new ball leaves the computer's bumper at a random angle of up to 70° either side of straight down [subject: next ball angle random up to 70 degrees; replaces J-5#2; serves 5]
- The speed of the new ball equals the speed the last ball had when it was lost [subject: new ball spawn speed matches last lost ball; serves 2]

### J-16 Fireworks drawn in front of end screen at full brightness, with score and Play Again readable
Requires: J-11. Anchors: `src/`.

- When the player wins, the fireworks can be seen in front of the end screen: no part of the end screen except the score and the Play Again button covers them [subject: fireworks seen in front of end screen; serves 3]
- When the player wins, the fireworks animation is rendered at full brightness with no opacity or filter reduction applied to it [subject: fireworks full brightness no opacity reduction; serves 3]
- When the player wins and fireworks are shown, the score value and the Play Again button have a z-order that places them in front of (above) the fireworks element so they are not obscured by it [subject: score and play-again z-order above fireworks; serves 3]
- When the player wins and fireworks are shown, the score value remains visible on screen [subject: score visible during win fireworks; serves 3]
- When the player wins and fireworks are shown, the Play Again button remains visible on screen and can be activated to start a new game [subject: play-again button usable during win fireworks; serves 3]

### J-17 Remove computer bumper speed ramp: bumper aligns with ball at constant speed from start to end
Requires: J-8. Anchors: `src/`.

- The data-computer-speed attribute holds the same constant value at elapsed times of 0, 20, 40, 60, 80, 100, and 120 seconds [subject: computer bumper speed constant throughout game; replaces J-8#3, J-8#4, J-11#10; serves 4]
- The computer bumper lines up with the ball it tracks from the start of a game to its end, returning the ball, with no speed value that grows over time [subject: computer bumper aligns with ball no ramp; serves 4]
