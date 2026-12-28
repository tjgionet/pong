// Pre-assigned obstacle positions for J-12.
// Three fixed obstacle rectangles that satisfy:
//   - No overlap with each other
//   - No overlap with ball starting position (cx=200, cy=38, r=8) => box [192,30,16,16]
//   - No overlap with player bumper reach: y=[568,580], x=[0,400]
//   - No overlap with computer bumper reach: y=[20,32], x=[0,400]
//
// Canvas: 400x600, bumperH=12, margin=20
//   computerBumper: y=20, h=12 => reach y=[20,32]
//   playerBumper:   y=568, h=12 => reach y=[568,580]
//   ballStart: cx=200, cy=38, r=8 => box [192,30,16,16]
//
// Safe y range (excluding bumper reaches and ball start):
//   Top of safe area: 32 (after computerBumper reach ends)
//   Ball box ends at y=46, so safe y start = 46 (below ball)
//   Bottom of safe area: 568 (before playerBumper reach starts)
//
// We pick 3 fixed positions spread across the canvas:

export interface ObstacleRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Fixed obstacle dimensions
const OBS_W = 50;
const OBS_H = 15;

// Three pre-assigned positions (computed once, fixed):
// All must be in y range [46+some_margin, 568-OBS_H-some_margin]
// y: safe range ~ [56, 540] (keeping margin from ball and player bumper)
// Positions chosen to not overlap each other or exclusion zones:
export const OBSTACLE_POSITIONS: ObstacleRect[] = [
  { x:  50, y: 150, w: OBS_W, h: OBS_H },
  { x: 280, y: 280, w: OBS_W, h: OBS_H },
  { x: 140, y: 420, w: OBS_W, h: OBS_H },
];
