# PRD-002: Pong Game v3: frame-rate-independent ball speed, single-ball respawn, fireworks layering, and stationary computer bumper

Outcome: outcomes/pong-game-v3.md in tjgionet/minimum-viable-factory, approved by the owner.
Personas: child aged 5 and up, Android phone user, desktop user

## Done when
- A ball takes the same time to go from the top of the play area to the bottom on every device and at every angle: its vertical speed is the same, and only its sideways speed differs. At the start of a game that time is about 3 seconds.
- While a ball is still in play, no new ball starts; once none is left and the player has lives, one new ball starts.
- When the player wins, the fireworks are drawn in front of the end screen, in full brightness, and the score and the Play Again button can still be read and used.
- The computer's bumper has no speed that changes with time: from the start of a game to its end it lines up with the ball it tracks and returns it.
- Every new ball, at the start of a game and after a lost life, leaves the computer's bumper at the top at a random angle of up to 70° either side of straight down, the same angles the player's bumper can give.
- The ball's vertical speed goes up by the same amount at 20, 40, 60, 80 and 100 seconds, to about twice what it was at the start. Nothing else changes it: not a bounce, an obstacle, a split or a lost life.
- Hitting an obstacle sends the ball in a random direction or, only at 90 seconds or later, splits it into two.

## Jobs

### J-18 The ball takes the same time from top to bottom on every device and at every angle
Requires: J-8, J-11, J-13. Anchors: `src/`.

- A ball takes the same time to go from the top of the play area to the bottom on a screen that refreshes 60 times a second [subject: ball crossing time same at 60hz; serves 1]
- A ball takes the same time to go from the top of the play area to the bottom on a screen that refreshes 90 times a second [subject: ball crossing time same at 90hz; serves 1]
- A ball takes the same time to go from the top of the play area to the bottom on a screen that refreshes 120 times a second [subject: ball crossing time same at 120hz; serves 1]
- A ball moving at 35° to the left takes the same time to go from the top of the play area to the bottom as a ball going straight down [subject: ball crossing time same at 35 left; serves 1]
- A ball moving at 35° to the right takes the same time to go from the top of the play area to the bottom as a ball going straight down [subject: ball crossing time same at 35 right; serves 1]
- A ball moving at 70° to the left takes the same time to go from the top of the play area to the bottom as a ball going straight down [subject: ball crossing time same at 70 left; serves 1]
- A ball moving at 70° to the right takes the same time to go from the top of the play area to the bottom as a ball going straight down [subject: ball crossing time same at 70 right; serves 1]
- At the start of a game the normalised vertical speed (pixels per 1/60 s) produces a top-to-bottom crossing time of between 2.7 and 3.3 seconds on every screen [subject: ball crossing time about 3 seconds at the start; replaces J-8#2; serves 1]
- The ball's vertical speed goes up at 20, 40, 60, 80 and 100 seconds after game start, and time does not change it between those moments [subject: ball vertical speed goes up every 20 seconds; replaces J-8#1; serves 6]
- Each time the ball's vertical speed goes up it goes up by the same amount, and after 100 seconds it is between 1.9 and 2.1 times what it was at the start [subject: ball vertical speed steps are equal and reach double; serves 6]
- A ball that bounces off the player's bumper or a side wall has the same vertical speed after the bounce as before it [subject: bounce off player bumper or side wall keeps vy; serves 6]
- A ball that bounces off the computer's bumper at any angle up to 70° has the same vertical speed after the bounce as before it [subject: bounce off computer bumper keeps vy at any angle; serves 6]
- A ball that hits an obstacle has the same vertical speed after the hit as before it, whatever the effect of the hit [subject: obstacle hit keeps ball vertical speed; replaces J-13#3, J-13#5, J-13#10; serves 6, 7]
- When a ball splits into two balls on an obstacle hit, each of the two resulting balls has the same vertical speed as the hitting ball had immediately before the hit [subject: split keeps vertical speed of both balls; serves 6]
- A ball that loses a life (passes the player's bumper) does not change the current vertical speed level; the ramp level in force when the life was lost continues after the new ball spawns [subject: lost life does not change vertical speed level; serves 6]
- A game started with Play Again after a loss begins with the ball at the vertical speed of the start of a game [subject: play again after loss resets ball vertical speed; replaces J-11#9; serves 6]
- A game started with Play Again after a win (surviving 120 seconds) begins with the ball at the vertical speed of the start of a game [subject: play again after win resets ball vertical speed; serves 6]
- A game started with Play Again after a win in which a split had occurred (two balls were in play at game end) begins with the ball at the vertical speed of the start of a game, not the speed of either ball at game end [subject: play again after win with split resets vertical speed; serves 6]
- The velocity the game reports for ball 1 (data-ball-vy) is the distance in pixels the ball moves in a sixtieth of a second, on every screen [subject: reported ball1 velocity is per sixtieth of a second; serves 1]
- The velocity the game reports for ball 2 (data-ball2-vy) is the distance in pixels that ball moves in a sixtieth of a second, on every screen [subject: reported ball2 velocity is per sixtieth of a second; serves 1]

### J-15 Ball respawn only after all balls have left play
Requires: J-18. Anchors: `src/`.

- While at least one ball is still in play, no new ball is introduced; a new ball starts only after the count of balls in play reaches zero [subject: no new ball while any ball in play; serves 2]
- When two balls are in play and one exits while the other remains, no new ball starts until the second ball also exits [subject: no new ball while second ball still in play; serves 2]
- After all balls have left play and the player has at least one life remaining, exactly one new ball starts [subject: one new ball starts after all balls gone; serves 2]
- Every new ball, at the start of a game and after a lost life, starts at the top of the play area, horizontally centred [subject: new ball spawn position top centred; serves 5]
- At the start of a game the ball leaves the computer's bumper at a random angle of up to 70° either side of straight down [subject: first ball angle random up to 70 degrees; replaces J-5#1; serves 5]
- After a lost life the new ball leaves the computer's bumper at a random angle of up to 70° either side of straight down [subject: next ball angle random up to 70 degrees; replaces J-5#2; serves 5]
- Every new ball starts with the vertical speed the ball has at that moment of the game, whatever its angle [subject: new ball vertical speed is the current level; serves 6]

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
