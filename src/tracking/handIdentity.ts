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
  private readonly distances = new Float64Array(4);
  private readonly matchedPrevious = new Int8Array(2);
  private previousCount = 0;
  private nextId = 0;

  update(wrists: readonly Point2D[], count: number, outputIds: Int32Array): void {
    const currentCount = Math.min(2, count, wrists.length);
    this.matchedPrevious.fill(0);
    outputIds.fill(-1);

    for (let current = 0; current < currentCount; current += 1) {
      const wrist = wrists[current]!;
      for (let previous = 0; previous < this.previousCount; previous += 1) {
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
      const wrist = wrists[current]!;
      if (outputIds[current] === -1) outputIds[current] = this.nextId++;
      this.previousIds[current] = outputIds[current]!;
      this.previousX[current] = wrist.x;
      this.previousY[current] = wrist.y;
    }
    this.previousCount = currentCount;
  }

  get nextHandId(): number {
    return this.nextId;
  }
}
