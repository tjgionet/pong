# PRD-003: Pong Game v4: 45° angle cap, random computer return, visibility pause, responsive court, and steady key speed

Outcome: outcomes/pong-game-v4.md in tjgionet/minimum-viable-factory, approved by the owner.
Personas: child aged 5 and up, Android phone user, desktop user

## Done when
- The computer's bumper returns every ball at a random angle of up to 45° either side of straight down.
- No ball ever moves at more than 45° from straight up or down: the player's bumper gives 0° at its centre and 45° at its edges, and a new ball, an obstacle and a split each give a random angle within 45°.
- While the game cannot be seen, because the person is in another tab or app or the screen is off, everything in it stands still: the clock, the balls, the obstacles and the score. When it can be seen again it goes on from where it was.
- The whole court can be seen at once on every screen, in the same shape, with nothing cut off, and a change of the screen's size or direction does not change the game being played.
- Holding a movement key moves the player's bumper at one steady speed, the same on every computer: from one side of the court to the other in about 0.6 seconds. It stops when the key is let go.
- Dragging a finger moves the player's bumper as far across the screen as the finger moved, whatever size the court is shown at.

## Jobs

### J-19 Cap all ball angles at 45°: player bumper edges, new ball, obstacle, and split
Requires: J-18, J-15, J-6, J-13. Anchors: `src/`.

- The player's bumper gives 0° at its centre and 45° at its edges, with the angle scaling linearly in between; a hit at 10% offset returns 4.5° [subject: player bumper bounce left-edge hit returns at 70 degrees; replaces J-6#2; serves 2]
- The player's bumper gives 0° at its centre and 45° at its edges, with the angle scaling linearly in between; a hit at 10% offset returns 4.5° to the right [subject: player bumper bounce right-edge hit returns at 70 degrees; replaces J-6#3; serves 2]
- When the ball hits the player's bumper at the point halfway between the centre and the left edge (25% offset), the ball returns at 22.5° to the left of straight back [subject: player bumper bounce halfway-to-left-edge hit returns at 35; replaces J-6#4; serves 2]
- When the ball hits the player's bumper at the point halfway between the centre and the right edge (25% offset), the ball returns at 22.5° to the right of straight back [subject: player bumper bounce halfway-to-right-edge hit returns at 35; replaces J-6#5; serves 2]
- The bounce angle changes linearly with hit position: a ball hitting at 10% offset from the centre returns at 4.5° to that side of straight back [subject: player bumper bounce angle linear mapping at 10 percent; replaces J-6#6; serves 2]
- When the ball clips or grazes only the edge of the player's bumper, the hit is treated as a full edge hit and the ball returns at 45° to the corresponding side of straight back [subject: player bumper bounce clipped-edge treated as full edge hit; replaces J-6#7; serves 2]
- No ball ever travels at more than 45° from straight up or straight down at any point in the game [subject: ball angle cap never exceeds 45 degrees; serves 2]
- At the start of a game the ball leaves the computer's bumper at a random angle of up to 45° either side of straight down [subject: first ball angle random up to 70 degrees; replaces J-15#5; serves 2]
- After a lost life the new ball leaves the computer's bumper at a random angle of up to 45° either side of straight down [subject: next ball angle random up to 70 degrees; replaces J-15#6; serves 2]
- When a ball hits an obstacle the resulting direction is random and within 45° of straight up or down [subject: obstacle hit leaves ball at least 20 from horizontal; replaces J-13#7; serves 2]
- When a ball splits at an obstacle each of the two resulting balls travels in a random direction within 45° of vertical and the two directions differ [subject: obstacle hit at 90s fewer-than-2 split produces two; replaces J-13#6; serves 2]
- A ball that bounces off the computer's bumper at any angle up to 45° has the same vertical speed after the bounce as before it [subject: bounce off computer bumper keeps vy at any angle; replaces J-18#12; serves 2]
- A ball moving at 35° to the left takes the same time to go from the top of the play area to the bottom as a ball going straight down [subject: ball crossing time same at 35 left; unrelated J-18#4; serves 2]
- A ball moving at 35° to the right takes the same time to go from the top of the play area to the bottom as a ball going straight down [subject: ball crossing time same at 35 right; unrelated J-18#5; serves 2]

### J-20 Computer bumper returns every ball at a random angle of up to 45°
Requires: J-19, J-7. Anchors: `src/`.

- The computer's bumper returns every ball at a random angle of up to 45° either side of straight down, so a game where nobody controls the player's bumper does not lead to a win [subject: computer bumper random return angle up to 45 degrees; serves 1]
- In repeated simulated games with no player input the computer's random return angle is drawn uniformly from the range −45° to +45° and is never 0° every time [subject: computer bumper return angle distribution not always zero; serves 1]

### J-21 Pause everything while the game cannot be seen; resume instantly when visible again
Requires: J-18. Anchors: `src/`.

- While the document is not visible (Page Visibility API hidden), the game clock, all balls, all obstacles and the score all stand still [subject: game pauses while not visible clock stops; serves 3]
- When the document becomes visible again after being hidden, the game resumes immediately from the exact state it was in when it was hidden [subject: game resumes instantly from paused state; serves 3]
- The clock does not advance during the hidden interval: the elapsed time reported after resuming equals the elapsed time at the moment of hiding [subject: clock frozen during hidden interval; serves 3]

### J-22 Responsive court: largest 2:3 rectangle that fits the screen, stable across resize and orientation change
Requires: J-2. Anchors: `src/`.

- The court is always rendered as the largest rectangle with a 2-wide to 3-high aspect ratio that fits entirely within the current viewport, with nothing cut off [subject: court fits screen at 2 to 3 aspect ratio; serves 4]
- The court remains fully visible and in the same 2:3 shape on a viewport 360 pixels wide [subject: court visible and uncut on narrow 360px viewport; serves 4]
- When the viewport is resized or the screen orientation changes, the court resizes to the new largest fitting 2:3 rectangle and the game in progress continues without resetting [subject: court resizes without resetting game; serves 4]

### J-23 Steady keyboard speed: bumper moves at one fixed speed while a key is held, stops on release
Requires: J-3. Anchors: `src/`.

- While a movement key (left arrow, right arrow, A, or D) is held, the player's bumper moves at a constant speed that takes it from one side of the court to the other in about 0.6 seconds, independent of the host computer's key-repeat rate [subject: player bumper steady speed key held; serves 5]
- When a held movement key is released, the player's bumper stops moving immediately [subject: player bumper stops on key release; serves 5]
- When both a left and a right movement key are held at the same time the player's bumper stands still [subject: player bumper stationary when both directions held; serves 5]

### J-24 Touch drag moves bumper proportionally to finger travel relative to court size
Requires: J-4, J-22. Anchors: `src/`.

- Dragging a finger moves the player's bumper by the same fraction of the court width as the fraction of the screen width the finger moved, whatever size the court is displayed at [subject: touch drag proportional to court size; serves 6]
