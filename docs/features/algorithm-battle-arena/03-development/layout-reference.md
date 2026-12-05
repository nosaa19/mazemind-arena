# Layout reference: the owner's screenshot, in words

The owner supplied a screenshot of a "Game Master Control Center" dashboard at kickoff (2026-11-21). It is **not committed**, because it uses an existing commercial game's branding. This file describes its structure so frontend work can follow it without the image. Wherever the screenshot and the PRD disagree, **the PRD (AC-45, AC-46, AC-47, AC-35, AC-48, AC-56) wins**.

## Overall

- A dark dashboard with a yellow accent colour. Panels are rounded "cards" with a small title bar, on a near-black background.
- A three-column body under a header, and a full-width Event Log strip along the bottom.

## Header

- On the left: the product name.
- On the right: navigation. The screenshot shows *Game Master · Tournament · Analytics · Settings*. **Replace these** with the AC-45 links, which all work: **Control Center**, **Algorithm API docs** and **Repository**. Tournament and Analytics are out of scope. Settings is a `<dialog>` opened from GM Controls, not a nav item.

## Left column (top to bottom)

1. **Game Status:** tick, state (running or paused), score or food remaining, lives and similar figures, as label-value rows.
2. **Players / Algorithms:** one row per role, Runner and Virus. Each row has the algorithm's name or source and its status, shown as a coloured dot plus a text label.
3. **Map Preview:** a small thumbnail of the map. Per AC-45, the map library list also lives here.

## Centre

- **The maze:** the largest panel, with the grid drawn on a dark background. Use **original** art (AC-56): no neon-blue double-line walls, no chomping yellow circle, no ghost sprites.

## Right column (top to bottom)

1. **GM Controls**, as grouped controls:
   - a large **Pause / Resume** toggle;
   - **Simulation speed**, a stepped control labelled 0.25× … 4× (use the `SPEEDS` constant);
   - **Entity teleportation**: choose the Runner or the Virus, then click a target cell;
   - **Manual control**: a per-agent toggle;
   - **Stop**, visually marked as destructive.

   AC-46 adds Start, Step, Restart, Freeze, Settings and the keyboard-shortcuts switch. Fit them into the same grouped style.
2. **Map Editing Tools**, in three groups:
   - **Tile tools**, a button grid. The screenshot shows Wall · Path · Food · Power Pellet · Virus. AC-35 is binding: Wall, Path, Food and Power Pellet, plus **Runner spawn** and **Virus spawn**.
   - **Modes**, a segmented control: Draw · Erase · Fill.
   - **Actions**: the screenshot shows Clear Map and Save Map. AC-45 and AC-47 are binding: New, Save, Save as, Import, Export and Undo, plus the validation list.

## Bottom

- **Event Log:** full width, about 150 px high and collapsible (AC-45). Rows show a timestamp or tick, a category and a message. Category filters go in its title bar.
