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

### J-19 No ball moves at more than 45° from straight up or down
Requires: J-18, J-6, J-13. Anchors: `src/`.

- When the ball hits the player's bumper at its left edge, it leaves at 45° to the left of straight up [subject: player bumper left edge gives 45 left; replaces J-6#2; serves 2]
- When the ball hits the player's bumper at its right edge, it leaves at 45° to the right of straight up [subject: player bumper right edge gives 45 right; replaces J-6#3; serves 2]
- When the ball hits the player's bumper halfway between its centre and its left edge, it leaves at 22.5° to the left of straight up [subject: player bumper halfway left gives 22-5 left; replaces J-6#4; serves 2]
- When the ball hits the player's bumper halfway between its centre and its right edge, it leaves at 22.5° to the right of straight up [subject: player bumper halfway right gives 22-5 right; replaces J-6#5; serves 2]
- When the ball hits the player's bumper a tenth of the way from its centre to an edge, it leaves at 4.5° to that side of straight up [subject: player bumper a tenth of the way gives 4-5 degrees; replaces J-6#6; serves 2]
- When the ball touches only the side of the player's bumper, it leaves at 45° to that side of straight up [subject: player bumper side graze gives 45 degrees; replaces J-6#7; serves 2]
- A ball that hits an obstacle leaves it at no more than 45° from straight up or down [subject: obstacle hit leaves ball within 45 of vertical; refines J-13#7; serves 2]
- When a ball splits in two at an obstacle, each of the two balls leaves at no more than 45° from straight up or down [subject: split leaves both balls within 45 of vertical; refines J-13#6; serves 2]
- A ball that comes to a side wall at 45° from straight down leaves the wall at 45° from straight down [subject: side wall keeps the angle to vertical; refines J-5#3; serves 2]
- An obstacle that appears where a ball is turns that ball as a hit on the obstacle does [subject: obstacle appearing on a ball counts as a hit; serves 2]

### J-20 The computer's bumper returns every ball at a random angle
Requires: J-18, J-7. Anchors: `src/`.

- Each time the computer's bumper returns a ball, the ball leaves at no more than 45° from straight down [subject: computer return within 45 of straight down; serves 1]
- In 40 returns by the computer's bumper in one game, at least 5 leave to the left of straight down, at least 5 to the right, and at least 3 at more than 30° from it [subject: computer return angles are spread out; serves 1]
- A game in which nobody moves the player's bumper ends in a loss before 120 seconds [subject: a game nobody plays is lost; serves 1]

### J-21 The game stands still while it cannot be seen
Requires: J-18. Anchors: `src/`.

- While the page is hidden the game's clock stands still: after 30 seconds hidden it shows the time it showed when the page was hidden [subject: clock stands still while hidden; serves 3]
- While the page is hidden no ball moves and no life is lost, and when it is shown again each ball goes on from the same place with the same velocity [subject: balls stand still while hidden; serves 3]
- A page hidden at 29 seconds of play for 10 seconds shows no obstacle when it is shown again; the first obstacle appears after one more second of play [subject: obstacles wait while hidden; serves 3]
- When the page is hidden while the next ball is waited for, that ball starts only after the rest of the wait has passed with the page shown [subject: wait for the next ball stands still while hidden; serves 3]
- When the page is shown again the game goes on at once, with no key or touch [subject: game goes on at once when shown again; serves 3]
- A movement key held or a finger dragging when the page is hidden does not move the player's bumper after the page is shown again, until a key is pressed or the screen is touched again [subject: held key or finger ends when the page is hidden; serves 3, 5, 6]

### J-22 The whole court fits every screen
Requires: J-2. Anchors: `src/`.

- On screens of 360 by 640, 400 by 700, 740 by 360 and 1280 by 720 pixels, the whole court can be seen without scrolling [subject: whole court seen on every screen size; serves 4]
- On screens of 360 by 640, 400 by 700, 740 by 360 and 1280 by 720 pixels, the court is shown 2 wide to 3 high [subject: court shown 2 wide to 3 high; serves 4]
- On screens of 360 by 640, 400 by 700, 740 by 360 and 1280 by 720 pixels, the court touches two opposite edges of the screen, within 2 pixels [subject: court is the largest that fits; serves 4]
- When the screen's size or direction changes during a game, the whole court can be seen on the screen's new size [subject: court fits again after a size change; serves 4]
- When the screen's size or direction changes during a game, the clock, the lives, and the place of each ball, bumper and obstacle in the court stay as they were [subject: size change keeps the game; serves 4]

### J-23 A held key moves the bumper at one steady speed
Requires: J-3. Anchors: `src/`.

- Holding a movement key moves the player's bumper from one side of the court to the other in 0.55 to 0.7 seconds, on screens that refresh 60 and 120 times a second [subject: held key crosses the court in 0-6 seconds; serves 5]
- Repeated key events that the computer sends while a key is held do not change how fast the player's bumper moves [subject: key repeat does not change bumper speed; serves 5]
- When the movement key is let go, the player's bumper moves no further than one more frame's distance [subject: bumper stops when the key is let go; serves 5]
- A movement key pressed and let go within one frame moves the player's bumper by one frame's distance to that side [subject: a quick key tap moves the bumper a little; refines J-3#1, J-3#2, J-3#3, J-3#4; serves 5]
- While a key for left and a key for right are both held, the player's bumper stands still [subject: both directions held keeps the bumper still; serves 5]
- A held movement key does not move the player's bumper past the side of the court [subject: held key keeps the bumper inside the court; serves 5]

### J-24 The bumper moves as far on the screen as the finger
Requires: J-4, J-22. Anchors: `src/`.

- On a screen of 360 by 640 pixels, dragging a finger 60 pixels to either side moves the player's bumper 60 pixels to that side on the screen, within 2 pixels [subject: drag distance matches on a small court; refines J-4#1, J-4#2; serves 6]
- On a screen of 800 by 1200 pixels, dragging a finger 60 pixels to either side moves the player's bumper 60 pixels to that side on the screen, within 2 pixels [subject: drag distance matches on a large court; refines J-4#1, J-4#2; serves 6]
- Dragging a finger does not move the player's bumper past the side of the court [subject: drag keeps the bumper inside the court; serves 6]
