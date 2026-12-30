import type { Point2D } from './coordinateMapper';

export interface PreviousHand {
  readonly id: number;
  readonly wrist: Point2D;
}

/** Stable, allocation-free matcher for the two-hand MediaPipe limit. */
export class StableHandMatcher {
  private readonly previousX = new Float64Array(2);
  private readonly previousY = new Float64Array(2);
  private readonly previousIds = new Int32Array(2);
  private readonly previousSeenMs = new Float64Array(2);
  private readonly distances = new Float64Array(4);
  private readonly matchedPrevious = new Int8Array(2);
  private readonly activePrevious = new Uint8Array(2);
  private readonly nextIds = new Int32Array(2);
  private readonly nextX = new Float64Array(2);
  private readonly nextY = new Float64Array(2);
  private readonly nextSeenMs = new Float64Array(2);
  private previousCount = 0;
  private nextId = 0;

  update(
    wrists: readonly Point2D[],
    count: number,
    outputIds: Int32Array,
    nowMs?: number,
    lostGraceMs = 0,
  ): void {
    const currentCount = Math.min(2, count, wrists.length);
    const useTime = typeof nowMs === 'number' && Number.isFinite(nowMs);
    this.matchedPrevious.fill(0);
    outputIds.fill(-1);

    for (let previous = 0; previous < this.previousCount; previous += 1) {
      this.activePrevious[previous] =
        !useTime || nowMs - this.previousSeenMs[previous]! <= lostGraceMs ? 1 : 0;
    }

    for (let current = 0; current < currentCount; current += 1) {
      const wrist = wrists[current]!;
      for (let previous = 0; previous < this.previousCount; previous += 1) {
        if (this.activePrevious[previous] === 0) {
          this.distances[current * 2 + previous] = Number.POSITIVE_INFINITY;
          continue;
        }
        const dx = wrist.x - this.previousX[previous]!;
        const dy = wrist.y - this.previousY[previous]!;
        this.distances[current * 2 + previous] = dx * dx + dy * dy;
      }
    }

    // Two hands allow at most four candidates; repeatedly claim the closest pair.
    for (let match = 0; match < Math.min(currentCount, this.previousCount); match += 1) {
      let bestDistance = Number.POSITIVE_INFINITY;
      let bestCurrent = -1;
      let bestPrevious = -1;
      for (let current = 0; current < currentCount; current += 1) {
        if (outputIds[current] !== -1) continue;
        for (let previous = 0; previous < this.previousCount; previous += 1) {
          if (this.activePrevious[previous] === 0) continue;
          if (this.matchedPrevious[previous] !== 0) continue;
          const distance = this.distances[current * 2 + previous]!;
          if (distance < bestDistance) {
            bestDistance = distance;
            bestCurrent = current;
            bestPrevious = previous;
          }
        }
      }
      if (bestCurrent < 0 || bestPrevious < 0) break;
      outputIds[bestCurrent] = this.previousIds[bestPrevious]!;
      this.matchedPrevious[bestPrevious] = 1;
    }

    for (let current = 0; current < currentCount; current += 1) {
      if (outputIds[current] === -1) outputIds[current] = this.nextId++;
    }

    // Store current hands first, then keep unmatched recently seen hands so a
    // hand lost for a few frames can reclaim its ID when it returns.
    let nextCount = 0;
    for (let current = 0; current < currentCount; current += 1) {
      const wrist = wrists[current]!;
      this.nextIds[nextCount] = outputIds[current]!;
      this.nextX[nextCount] = wrist.x;
      this.nextY[nextCount] = wrist.y;
      this.nextSeenMs[nextCount] = useTime ? nowMs : 0;
      nextCount += 1;
    }
    if (useTime) {
      for (
        let previous = 0;
        previous < this.previousCount && nextCount < 2;
        previous += 1
      ) {
        if (this.activePrevious[previous] === 0) continue;
        if (this.matchedPrevious[previous] !== 0) continue;
        this.nextIds[nextCount] = this.previousIds[previous]!;
        this.nextX[nextCount] = this.previousX[previous]!;
        this.nextY[nextCount] = this.previousY[previous]!;
        this.nextSeenMs[nextCount] = this.previousSeenMs[previous]!;
        nextCount += 1;
      }
    }

    for (let i = 0; i < nextCount; i += 1) {
      this.previousIds[i] = this.nextIds[i]!;
      this.previousX[i] = this.nextX[i]!;
      this.previousY[i] = this.nextY[i]!;
      this.previousSeenMs[i] = this.nextSeenMs[i]!;
    }
    this.previousCount = nextCount;
  }

  get nextHandId(): number {
    return this.nextId;
  }
}
