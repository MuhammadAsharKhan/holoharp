import { describe, expect, it } from 'vitest';
import { NOTES } from '../src/audio/scale';
import { StringStore } from '../src/state/stringStore';
import { StringCreationEngine } from '../src/gestures/stringCreation';

type Hand = { id: number; pinch: boolean; indexTip: { x: number; y: number } };
type Fingertip = { id: number; tip: number; x: number; y: number; now: number };

// Engine coordinates are normalized (0..1 of canvas); tests keep writing
// pixel-like coordinates relative to 1280x720 through these helpers.
const TEST_W = 1280;
const TEST_H = 720;
const nx = (x: number): number => x / TEST_W;
const ny = (y: number): number => y / TEST_H;

const hand = (id: number, pinch: boolean, x: number, y: number): Hand => ({
  id,
  pinch,
  indexTip: { x: nx(x), y: ny(y) },
});

const fingertips = (id: number, x: number, y: number, now: number): Fingertip[] => [
  { id, tip: 8, x: nx(x), y: ny(y), now },
  { id, tip: 12, x: nx(x), y: ny(y), now },
  { id, tip: 16, x: nx(x), y: ny(y), now },
];

const makeEngine = (canvasWidth = TEST_W, canvasHeight = TEST_H): {
  engine: StringCreationEngine;
  created: Array<{ noteIndex: number; frequency: number; noteName: string }>;
  plucked: Array<{ noteName: string; speedShortSidePerSec: number }>;
} => {
  const created: Array<{ noteIndex: number; frequency: number; noteName: string }> = [];
  const plucked: Array<{ noteName: string; speedShortSidePerSec: number }> = [];
  const engine = new StringCreationEngine({
    canvasWidth,
    canvasHeight,
    onStringCreated: (record) => created.push({ noteIndex: record.noteIndex, frequency: record.frequency, noteName: record.noteName }),
    onStringDeleted: () => { },
    onCleared: () => { },
    onPluck: (event) => plucked.push({ noteName: event.noteName, speedShortSidePerSec: event.speedShortSidePerSec }),
  });
  return { engine, created, plucked };
};

describe('default scale (C major pentatonic, C3..C6)', () => {
  it('generates exactly 16 notes with strictly rising frequencies', () => {
    expect(NOTES).toHaveLength(16);
    for (let i = 1; i < NOTES.length; i += 1) {
      expect(NOTES[i]!.freq).toBeGreaterThan(NOTES[i - 1]!.freq);
    }
  });

  it('starts at C3 and names follow the major pentatonic C/D/E/G/A pattern', () => {
    expect(NOTES[0]!.name).toBe('C3');
    expect(NOTES[1]!.name).toBe('D3');
    expect(NOTES[2]!.name).toBe('E3');
    expect(NOTES[3]!.name).toBe('G3');
    expect(NOTES[4]!.name).toBe('A3');
    expect(NOTES[5]!.name).toBe('C4');
  });

  it('uses pentatonic degree names and ends at C6', () => {
    const names = new Set(['C', 'D', 'E', 'G', 'A'])
    for (const note of NOTES) {
      const base = note.name.replace(/\d+$/, '')
      expect(names.has(base)).toBe(true)
    }
    expect(NOTES[15]!.name).toBe('C6')
  })

  it('maps longer strings to lower notes and shorter strings to higher notes', () => {
    const { engine, created } = makeEngine();

    // Cycle 1: long string (100,100)-(400,100) -> length 300 px
    engine.update([hand(0, false, 100, 100), hand(1, false, 400, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 400, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 400, 100)], [], 1000);
    // Hold the release past STRETCH_PINCH_RELEASE_MS so the string commits.
    engine.update([hand(0, false, 100, 100), hand(1, false, 400, 100)], [], 1150);
    const longNote = created[created.length - 1]!;

    // Wait out the freeze cooldown so the engine returns to ARMED
    engine.update([hand(0, false, 100, 100), hand(1, false, 400, 100)], [], 1600);
    engine.update([hand(0, false, 100, 100), hand(1, false, 400, 100)], [], 1600);

    // Cycle 2: short string (100,100)-(250,100) -> length 150 px (valid, above minimum)
    engine.update([hand(0, true, 100, 100), hand(1, true, 250, 100)], [], 1600);
    engine.update([hand(0, false, 100, 100), hand(1, true, 250, 100)], [], 1600);
    engine.update([hand(0, false, 100, 100), hand(1, false, 250, 100)], [], 1800);
    const shortNote = created[created.length - 1]!;

    expect(shortNote.noteIndex).toBeGreaterThan(longNote.noteIndex);
    expect(shortNote.frequency).toBeGreaterThan(longNote.frequency);
  });
});

describe('string store', () => {
  it('adds records with the provided fields', () => {
    const store = new StringStore();
    const record = store.addString({ x: 10, y: 20 }, { x: 110, y: 20 }, 3, 196, 'G2');
    expect(record.id).toMatch(/^s\d+$/);
    expect(record.p1).toEqual({ x: 10, y: 20 });
    expect(record.p2).toEqual({ x: 110, y: 20 });
    expect(record.noteIndex).toBe(3);
    expect(record.frequency).toBe(196);
    expect(record.noteName).toBe('G2');
    expect(record.pluckCooldownUntil).toBe(0);
    expect(store.stringCount).toBe(1);
  });

  it('evicts the oldest string when over capacity (max 12, FIFO)', () => {
    const store = new StringStore();
    const ids: string[] = [];
    for (let i = 0; i < 13; i += 1) {
      ids.push(store.addString({ x: i, y: 0 }, { x: i + 1, y: 0 }, 0, 440, 'C2').id);
    }
    expect(store.stringCount).toBe(12);
    expect(store.allStrings.map((s) => s.id)).toEqual(ids.slice(1));
  });

  it('undo removes the most recently added string', () => {
    const store = new StringStore();
    store.addString({ x: 0, y: 0 }, { x: 1, y: 0 }, 0, 440, 'C2');
    store.addString({ x: 0, y: 0 }, { x: 2, y: 0 }, 1, 494, 'B2');
    store.undoLastString();
    expect(store.stringCount).toBe(1);
    expect(store.allStrings[0]!.noteName).toBe('C2');
  });

  it('clear removes all strings and resets ids', () => {
    const store = new StringStore();
    store.addString({ x: 0, y: 0 }, { x: 1, y: 0 }, 0, 440, 'C2');
    store.clearStrings();
    expect(store.stringCount).toBe(0);
    const idAfterClear = store.addString({ x: 0, y: 0 }, { x: 1, y: 0 }, 0, 440, 'C2').id;
    expect(idAfterClear).toBe('s0');
  });

  it('setCooldownUntil / getCooldownUntil keeps records immutable', () => {
    const store = new StringStore();
    const record = store.addString({ x: 0, y: 0 }, { x: 1, y: 0 }, 0, 440, 'C2');
    expect(store.getCooldownUntil(record.id)).toBe(0);
    store.setCooldownUntil(record.id, 1234);
    expect(store.getCooldownUntil(record.id)).toBe(1234);
    // Original record object must not be mutated
    expect(record.pluckCooldownUntil).toBe(0);
    expect(store.getCooldownUntil('missing')).toBe(0);
  });
});

describe('string creation engine', () => {
  it('arms when two non-pinching hands are visible, stretches when both pinch, freezes on release', () => {
    const { engine, created } = makeEngine();

    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    expect(engine.stringCount).toBe(0);

    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    expect(engine.stringCount).toBe(0); // stretching creates no string yet

    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    // Hold the release past STRETCH_PINCH_RELEASE_MS so the string commits.
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1150);
    expect(engine.stringCount).toBe(1);
    expect(created[0]!.noteIndex).toBe(12); // 200 px on 1280x720 -> E5
  });

  it('fires one pluck for a real string crossing', () => {
    const { engine, plucked } = makeEngine();

    // Create a horizontal string from (100,100) to (300,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1150);
    expect(engine.stringCount).toBe(1);
    expect(plucked).toHaveLength(0);

    // Seed far above the string: the pair state starts armed.
    engine.update([hand(0, false, 200, 60)], fingertips(0, 200, 60, 1200), 1200);
    expect(plucked).toHaveLength(0);

    // Cross downward through the string -> one pluck (two active fingers deduped).
    engine.update([hand(0, false, 200, 140)], fingertips(0, 200, 140, 1232), 1232);
    expect(plucked).toHaveLength(1);
    expect(plucked[0]!.speedShortSidePerSec).toBeGreaterThan(1);
  });

  it('undo and clear keyboard shortcuts work through the engine', () => {
    const { engine } = makeEngine();
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1150);
    expect(engine.stringCount).toBe(1);

    engine.undoLastString();
    expect(engine.stringCount).toBe(0);

    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1600);
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1600);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1600);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1600);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1800);
    expect(engine.stringCount).toBe(1);

    engine.clearStrings();
    expect(engine.stringCount).toBe(0);
  });

  it('sliding along a string does not pluck', () => {
    const { engine, plucked } = makeEngine();

    // Create a horizontal string from (100,100) to (300,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1150);
    expect(engine.stringCount).toBe(1);

    // Seed far above the string so the finger is armed.
    engine.update([hand(0, false, 200, 60)], fingertips(0, 200, 60, 1200), 1200);
    // Move to 20 px above: outside tap-near (16 px), inside re-arm (32 px).
    engine.update([hand(0, false, 200, 80)], fingertips(0, 200, 80, 1216), 1216);
    expect(plucked).toHaveLength(0);

    // Slide parallel to the string: no side change, so no pluck.
    let now = 1216;
    for (const x of [160, 200, 240, 280]) {
      now += 16;
      engine.update([hand(0, false, x, 80)], fingertips(0, x, 80, now), now);
      expect(plucked).toHaveLength(0);
    }
  });

  it('a new string cannot be plucked until the creating finger has left it once', () => {
    const { engine, plucked } = makeEngine();

    // Create string from (100,100) to (300,100); finger 0 ends at endpoint (100,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1150);
    expect(engine.stringCount).toBe(1);
    expect(plucked).toHaveLength(0);

    // Resting on the endpoint: pair state starts unarmed.
    engine.update([hand(0, false, 100, 100)], fingertips(0, 100, 100, 1200), 1200);
    expect(plucked).toHaveLength(0);

    // Slide along the string: still unarmed.
    engine.update([hand(0, false, 200, 100)], fingertips(0, 200, 100, 1216), 1216);
    expect(plucked).toHaveLength(0);

    // Cross the line while still near the string: still unarmed.
    engine.update([hand(0, false, 200, 110)], fingertips(0, 200, 110, 1232), 1232);
    expect(plucked).toHaveLength(0);

    // Move clearly away (> re-arm distance): now armed, but not a crossing.
    engine.update([hand(0, false, 200, 60)], fingertips(0, 200, 60, 1248), 1248);
    expect(plucked).toHaveLength(0);

    // Cross after leaving -> one pluck.
    engine.update([hand(0, false, 200, 140)], fingertips(0, 200, 140, 1264), 1264);
    expect(plucked).toHaveLength(1);
  });

  it('hand loss under 400 ms during STRETCHING does not freeze; over 400 ms does', () => {
    const { engine, created } = makeEngine();

    // Stretch: hand 0 at (100,100), hand 1 at (300,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1016);
    expect(engine.stringCount).toBe(0); // still stretching

    // Hand 1 disappears; keep sending frames with only hand 0
    engine.update([hand(0, true, 100, 100)], [], 1016);
    engine.update([hand(0, true, 100, 100)], [], 1200); // 184 ms gone
    engine.update([hand(0, true, 100, 100)], [], 1400); // 384 ms gone -> still stretching
    expect(engine.stringCount).toBe(0);
    engine.update([hand(0, true, 100, 100)], [], 1450); // 434 ms gone -> freeze
    expect(engine.stringCount).toBe(1);
    expect(created[created.length - 1]!.noteIndex).toBe(12); // 200 px -> E5
  });

  it('hand loss under 400 ms that recovers keeps the stretch alive', () => {
    const { engine } = makeEngine();

    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100)], [], 1100); // hand 1 gone
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1300); // back at 200 ms
    expect(engine.stringCount).toBe(0); // still stretching, no commit
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1400);
    expect(engine.stringCount).toBe(0);
  });

  it('re-pinch within the freeze grace window does not create a duplicate string', () => {
    const { engine, created } = makeEngine();

    // Create a string and let the release persist so it commits.
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1150);
    expect(engine.stringCount).toBe(1);

    // Re-pinch both hands within the freeze grace window -> no new string
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1200);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1300);
    expect(engine.stringCount).toBe(1);
    expect(created).toHaveLength(1);
  });

  it('ID swap during STRETCHING still yields exactly one string', () => {
    const { engine, created } = makeEngine();

    // Stretch with hand 0 at (100,100) and hand 1 at (300,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1016);

    // IDs swap positions: hand 1 now at (100,100), hand 0 now at (300,100)
    engine.update([hand(1, true, 100, 100), hand(0, true, 300, 100)], [], 1032);

    // Release -> exactly one string (endpoints may be swapped but length is same)
    engine.update([hand(1, false, 100, 100), hand(0, true, 300, 100)], [], 1048);
    engine.update([hand(1, false, 100, 100), hand(0, true, 300, 100)], [], 1200);
    expect(engine.stringCount).toBe(1);
    expect(created).toHaveLength(1);
  });

  it('repeated identical frames produce no duplicate string', () => {
    const { engine, created } = makeEngine();

    // Create a string
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1150);
    expect(engine.stringCount).toBe(1);
    expect(created).toHaveLength(1);

    // Wait out freeze, then repeat identical non-pinching frames
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1600);
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1616);
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1632);
    expect(engine.stringCount).toBe(1);
    expect(created).toHaveLength(1);
  });
});
