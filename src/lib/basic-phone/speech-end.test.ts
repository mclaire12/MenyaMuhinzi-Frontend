import { describe, expect, it } from "vitest";
import { rmsOf, SpeechEndDetector } from "./speech-end";

const options = { endSilenceMs: 900, maxMs: 8000, noSpeechMs: 5000 };

/** Feeds [loudness, duration ms] steps in 50 ms frames; returns the final state and time. */
function run(steps: [number, number][]) {
  const detector = new SpeechEndDetector(options);
  let state = "";
  let at = 0;
  for (const [rms, ms] of steps) {
    for (let i = 0; i < ms; i += 50) {
      state = detector.push(rms, 50);
      at += 50;
      if (state === "done" || state === "no-speech") return `${state}@${at}`;
    }
  }
  return `${state}@${at}`;
}

describe("SpeechEndDetector", () => {
  it("ends the answer after a short silence once the farmer has spoken", () => {
    expect(
      run([
        [0.004, 600],
        [0.08, 600],
        [0.004, 3000],
      ]),
    ).toBe("done@2100");
  });

  it("does not end the answer on a pause inside a sentence", () => {
    expect(
      run([
        [0.004, 400],
        [0.08, 800],
        [0.004, 500],
        [0.08, 800],
        [0.004, 2000],
      ]),
    ).toBe("done@3400");
  });

  it("reports no speech when nothing is said, or only a click", () => {
    expect(run([[0.004, 9000]])).toBe("no-speech@5000");
    expect(
      run([
        [0.004, 400],
        [0.2, 100],
        [0.004, 9000],
      ]),
    ).toBe("no-speech@5000");
  });

  it("adapts to a noisy background", () => {
    expect(
      run([
        [0.03, 1000],
        [0.035, 3000],
        [0.004, 3000],
      ]),
    ).toBe("no-speech@5000");
  });

  it("hears a farmer who starts answering at once (no quiet moment to learn the background)", () => {
    expect(
      run([
        [0.08, 1500],
        [0.004, 3000],
      ]),
    ).toBe("done@2400");
  });

  it("stops a very long answer at the maximum length", () => {
    expect(
      run([
        [0.004, 300],
        [0.08, 20000],
      ]),
    ).toBe("done@8000");
  });

  it("measures loudness", () => {
    expect(rmsOf(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5);
  });
});
