# Playbook: game

## When
The unit adds or changes something seen or felt in a game: effect, animation, sprite, hit, motion.

## Ask
- Engine, and how the game loads this kind of asset (path, format, frame data).
- Canvas size, pivot point, frame rate, palette.
- One-shot or loop, total length, and the moment the hit or event lands.
- Which existing effect in the game it should sit beside.

## Steps
1. Search the project and its libraries first. Recolour, resize or retime what exists before drawing new.
2. Write the motion in one line: what it is, how it moves, how long.
3. Plan three parts: wind-up (warns the player), contact (the strongest frame), recovery (settles back).
4. Render all frames to one sheet and look at it. Code that runs does not show the motion is right.
5. Check by script: every frame has the same canvas, the pivot does not slide, nothing is clipped at the edges.
6. Loop: compare last frame with first. One-shot: the last frame is empty or back at rest.
7. Tie damage, sound and shake to the contact frame.
8. Play it in the running game at real speed and normal zoom.

## Rubric
A brief with `- Check:` lines cannot also be scored: then crew-check uses this rubric for its PASS or FAIL.
- timing: 2 = even speed, the hit cannot be picked out; 4 = wind-up, contact and recovery read clearly.
- readability: 2 = lost against the background; 4 = shape is clear at game zoom during play.
- fit: 2 = scale or palette of another game; 4 = belongs beside the existing assets.
- technical: 2 = jitter, clipping or a loop jump; 4 = size, pivot and loop all verified.

## Stop
- Size, pivot or load format unknown and not found in the project: ask.
- The game cannot be run here: say so, send the sheet, do not call it verified.
- A downloaded asset has no clear licence: do not ship it.
