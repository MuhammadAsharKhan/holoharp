import { describe, expect, it } from 'vitest';
import { NOTES } from '../src/audio/scale';
import { StringStore } from '../src/state/stringStore';
import { StringCreationEngine } from '../src/gestures/stringCreation';

type Hand = { id: number; pinch: boolean; indexTip: { x: number; y: number } };
type Fingertip = { id: number; tip: number; x: number; y: number; now: number };

const hand = (id: number, pinch: boolean, x: number, y: number): Hand => ({
  id,
  pinch,
  indexTip: { x, y },
});

const fingertips = (id: number, x: number, y: number, now: number): Fingertip[] => [
  { id, tip: 8, x, y, now },
  { id, tip: 12, x, y, now },
  { id, tip: 16, x, y, now },
];

const makeEngine = (canvasWidth = 1280, canvasHeight = 720): {
  engine: StringCreationEngine;
  created: Array<{ noteIndex: number; frequency: number; noteName: string }>;
  plucked: Array<{ noteName: string; speedPxPerSec: number }>;
} => {
  const created: Array<{ noteIndex: number; frequency: number; noteName: string }> = [];
  const plucked: Array<{ noteName: string; speedPxPerSec: number }> = [];
  const engine = new StringCreationEngine({
    canvasWidth,
    canvasHeight,
    onStringCreated: (record) => created.push({ noteIndex: record.noteIndex, frequency: record.frequency, noteName: record.noteName }),
    onStringDeleted: () => { },
    onCleared: () => { },
    onPluck: (event) => plucked.push({ noteName: event.noteName, speedPxPerSec: event.speedPxPerSec }),
  });
  return { engine, created, plucked };
};

describe('scale (24-note table)', () => {
  it('generates exactly 24 notes with strictly rising frequencies', () => {
    expect(NOTES).toHaveLength(24);
    for (let i = 1; i < NOTES.length; i += 1) {
      expect(NOTES[i]!.freq).toBeGreaterThan(NOTES[i - 1]!.freq);
    }
  });

  it('starts at C2 and names follow the flat C/D/Eb/G/Ab pattern', () => {
    expect(NOTES[0]!.name).toBe('C2');
    expect(NOTES[1]!.name).toBe('D2');
    expect(NOTES[2]!.name).toBe('Eb2');
    expect(NOTES[3]!.name).toBe('G2');
    expect(NOTES[4]!.name).toBe('Ab2');
    expect(NOTES[5]!.name).toBe('C3');
  });

  it('all 24 notes use flat names and end at G6', () => {
    const flatNames = new Set(['C', 'D', 'Eb', 'G', 'Ab'])
    for (const note of NOTES) {
      const base = note.name.replace(/\d+$/, '')
      expect(flatNames.has(base)).toBe(true)
    }
    expect(NOTES[23]!.name).toBe('G6')
  })

  it('maps longer strings to lower notes and shorter strings to higher notes', () => {
    const { engine, created } = makeEngine();

    // Cycle 1: long string (100,100)-(400,100) -> length 300 px
    engine.update([hand(0, false, 100, 100), hand(1, false, 400, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 400, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 400, 100)], [], 1000);
    const longNote = created[created.length - 1]!;

    // Wait out the freeze cooldown so the engine returns to ARMED
    engine.update([hand(0, false, 100, 100), hand(1, false, 400, 100)], [], 1400);
    engine.update([hand(0, false, 100, 100), hand(1, false, 400, 100)], [], 1400);

    // Cycle 2: short string (100,100)-(150,100) -> length 50 px
    engine.update([hand(0, true, 100, 100), hand(1, true, 150, 100)], [], 1400);
    engine.update([hand(0, false, 100, 100), hand(1, true, 150, 100)], [], 1400);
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
    expect(engine.stringCount).toBe(1);
    expect(created[0]!.noteIndex).toBe(21); // 200 px on 1280x720 -> D6
  });

  it('emits one pluck per fixed string per 220 ms cooldown', () => {
    const { engine, plucked } = makeEngine();

    // Create a horizontal string from (100,100) to (300,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    expect(plucked).toHaveLength(0);

    // Seed the previous fingertip position (suppressed frame 1 -> no pluck)
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], fingertips(0, 100, 100, 1000), 1016);
    expect(plucked).toHaveLength(0);

    // First fast crossing right after freeze is suppressed (pluck suppression frame 2 -> no pluck)
    engine.update([hand(0, false, 200, 100), hand(1, true, 300, 100)], fingertips(0, 200, 100, 1016), 1030);
    expect(plucked).toHaveLength(0);

    // Second fast crossing after suppression window -> pluck #1 at t=1044 (speed ~7142 px/s)
    engine.update([hand(0, false, 300, 100), hand(1, true, 300, 100)], fingertips(0, 300, 100, 1030), 1044);
    expect(plucked).toHaveLength(1);
    expect(plucked[0]!.speedPxPerSec).toBeGreaterThan(600);

    // String-level cooldown is set (140 ms)
    expect(engine.allStrings[0]!.pluckCooldownUntil).toBe(1184);

    // Rapid re-crossing within the cooldown window -> no second pluck
    engine.update([hand(0, false, 200, 100), hand(1, true, 300, 100)], fingertips(0, 300, 100, 1044), 1058);
    engine.update([hand(0, false, 200, 100), hand(1, true, 300, 100)], fingertips(0, 200, 100, 1058), 1058);
    expect(plucked).toHaveLength(1);
  });

  it('undo and clear keyboard shortcuts work through the engine', () => {
    const { engine } = makeEngine();
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    expect(engine.stringCount).toBe(1);

    engine.undoLastString();
    expect(engine.stringCount).toBe(0);

    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1400);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1400);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1400);
    expect(engine.stringCount).toBe(1);

    engine.clearStrings();
    expect(engine.stringCount).toBe(0);
  });

  it('proximity fallback: near-string fast crossing plucks, far or slow does not', () => {
    const { engine, plucked } = makeEngine();

    // Create a horizontal string from (100,100) to (300,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    expect(engine.stringCount).toBe(1);

    // Seed the previous fingertip position (suppressed frame 1 -> no pluck)
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], fingertips(0, 100, 100, 1000), 1016);
    // First fast crossing after freeze is suppressed (suppression frame 2 -> no pluck)
    engine.update([hand(0, false, 200, 100), hand(1, true, 300, 100)], fingertips(0, 200, 100, 1016), 1030);
    expect(plucked).toHaveLength(0);

    // Second fast crossing after suppression window -> pluck (near + fast)
    engine.update([hand(0, false, 300, 100), hand(1, true, 300, 100)], fingertips(0, 300, 100, 1030), 1044);
    expect(plucked).toHaveLength(1);

    // Reset: re-create string after cooldown
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1400);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1400);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1400);
    expect(engine.stringCount).toBe(2);

    // 11px away at high speed -> no pluck (beyond 10px threshold); also suppressed frame 1
    engine.update([hand(0, false, 200, 111), hand(1, true, 300, 100)], fingertips(0, 200, 111, 1416), 1430);
    expect(plucked).toHaveLength(1);

    // On the string but slow speed (< 600 px/s) -> no pluck; also suppressed frame 2
    engine.update([hand(0, false, 200, 100), hand(1, true, 300, 100)], fingertips(0, 200, 100, 1430), 1500);
    expect(plucked).toHaveLength(1);
  });

  it('shared-endpoint non-pluck: first move after freeze does not spurious pluck', () => {
    const { engine, plucked } = makeEngine();

    // Create string from (100,100) to (300,100); finger 0 ends at endpoint (100,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    expect(engine.stringCount).toBe(1);
    expect(plucked).toHaveLength(0);

    // Finger rests on endpoint (no movement yet) -> no pluck
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], fingertips(0, 100, 100, 1000), 1016);
    expect(plucked).toHaveLength(0);

    // First move after freeze: sweeps along the string to midpoint -> must NOT pluck (suppressed)
    engine.update([hand(0, false, 200, 100), hand(1, true, 300, 100)], fingertips(0, 200, 100, 1016), 1030);
    expect(plucked).toHaveLength(0);

    // Subsequent fast crossing -> pluck
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], fingertips(0, 100, 100, 1030), 1044);
    engine.update([hand(0, false, 200, 100), hand(1, true, 300, 100)], fingertips(0, 200, 100, 1044), 1044);
    expect(plucked).toHaveLength(1);
  });

  it('hand loss >150 ms during STRETCHING freezes at last valid endpoints', () => {
    const { engine, created } = makeEngine();

    // Stretch: hand 0 at (100,100), hand 1 at (300,100)
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1016);
    expect(engine.stringCount).toBe(0); // still stretching

    // Hand 1 disappears; keep sending frames with only hand 0
    engine.update([hand(0, true, 100, 100)], [], 1016);
    engine.update([hand(0, true, 100, 100)], [], 1100); // 84 ms gone
    engine.update([hand(0, true, 100, 100)], [], 1200); // 184 ms gone -> freeze
    expect(engine.stringCount).toBe(1);
    expect(created[created.length - 1]!.noteIndex).toBe(21); // 200 px -> D6
  });

  it('re-pinch within FROZEN 220 ms window does not create a duplicate string', () => {
    const { engine, created } = makeEngine();

    // Create a string
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    expect(engine.stringCount).toBe(1);

    // Re-pinch both hands within the 220 ms freeze window -> no new string
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1016);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1100);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1200);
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
    expect(engine.stringCount).toBe(1);
    expect(created).toHaveLength(1);
  });

  it('repeated identical frames produce no duplicate string', () => {
    const { engine, created } = makeEngine();

    // Create a string
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000);
    engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000);
    engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000);
    expect(engine.stringCount).toBe(1);
    expect(created).toHaveLength(1);

    // Wait out freeze, then repeat identical non-pinching frames
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1400);
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1416);
    engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1432);
    expect(engine.stringCount).toBe(1);
    expect(created).toHaveLength(1);
  });
});
