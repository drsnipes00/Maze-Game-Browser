# Warden's Labyrinth

A top-down maze in the browser. The glade sits in the center. Four rings of corridors turn on their own repeating pattern every 5 minutes. Each ring is three laps deep, with rooms, dead ends, and traps. Rooms, loot, and the warden move with their ring. New run starts over with a new maze, an empty pack, and bare plots in the glade. The best escape time stays.

This is a static site. GitHub Pages can host it with no server. Progress stays in this browser.

## Play locally

Modules need a local server.

```bash
python3 -m http.server 8080
```

Open http://localhost:8080

## Controls

- WASD or arrows move
- Hold Left Shift to sprint. Stamina empties while you run and refills when you walk
- Hold Ctrl to hide. Breath empties while you stay still. When it is gone, you cannot hide until it comes back. The trail camp's last upgrade makes both last longer
- Mouse aims the flame. In the maze you see only that cone. In the glade the whole clearing is lit.
- Space draws a blue line back to the glade gate, then waits to be used again
- E builds a glade plot, opens the chest, sets a gold key in a barred door, or opens the sealed arch
- The chest in the glade holds sap, stone, and relics. A strike does not take what is stored there
- F sets a stun trap in the ring you are standing in
- G throws a cracked hour. The warden leaves his patrol to find it
- H burns lamp oil. For a short while the flame reaches farther, including in the second ring
- R sets a door wedge in an open ring door. That door stays open through one turn of the rings
- Hide before the warden's red gaze finds you. He walks past. If he already sees you, he strikes, and the blow sends you back to the glade
- A doorway shoves you back when the rings turn. Leave it when they groan, or set a wedge to hold it
- Snares and alarm marks lie on the floors. Walking over them is safe. Sprinting sets them off. A snare slows you. An alarm calls the warden
- ] advances one ring turn, so you can see the maze swing without waiting 5 minutes

## Goal

Each ring but the last hides a gold key. That key opens the doors into the next ring. The sealed arch on the outermost ring needs an exit key from the workshop. Sap, stone, and relics are scattered through the rooms and dead ends, enough to raise the glade and craft the key. The second ring burns the flame shorter. A sprint in the third ring carries to the warden. He walks the outer ring faster.

Five plots stand in the glade. The workshop has to be raised before it can craft the exit key, a stun trap, a cracked hour, lamp oil, or a door wedge. The lantern widens the cone, then brightens it. The trail camp makes you faster, then lets you hear the warden farther away. The map lodge draws the cells you have already seen, and marks where the gate meets the inner ring. The hearth, raised with sap and stone beside the fire, fills breath faster while you stand there.

The warden patrols every ring you have opened. You hear his footsteps before you see him, louder as he closes in. A red cone shows where he is looking. Step into it and he strikes. The blow, or his hand, sends you back to the glade and leaves your pack where you fell. He then walks to that pack. A trap you craft holds him long enough to walk past. A cracked hour, made from a relic, draws him off. Then he gets back up.

Relic rooms keep a line from the people who turned the rings and sealed the arch. The journal stores each line you find. If you leave with all eight, the arch tells the rest of the story. The victory remembers how long the escape took, how many times the warden sent you back, the maze number, and the best time for that maze. Type a maze number and choose Play maze to run the same layout.

The title screen offers Continue or a new run. On a phone, a stick moves, a drag aims, and buttons cover sprint, hide, path, use, trap, the cracked hour, lamp oil, and the door wedge. Each ring has its own stone: warm in the first, slate in the second, moss in the third, and red-brown in the outer ring.

If the warden touches you, everything you are carrying drops in that room and you return to the glade. The crafted key opens the arch and the run ends.

## GitHub Pages

1. Create a repository and push this folder.
2. In the repository, open Settings → Pages.
3. Deploy from the branch that holds these files, folder `/` (root).
4. `.nojekyll` is already here so Pages serves every file.

The game will be at `https://<user>.github.io/<repo>/`.

The ring schedule uses the clock, so every visitor sees the same turn at the same moment. The save does not leave the browser.
