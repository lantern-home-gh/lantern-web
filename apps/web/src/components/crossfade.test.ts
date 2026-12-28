// crossfade.test.ts: the crossfade's layers as its content changes: the old fading out where it was, a change back
// turning round, and nothing moved, since a moved layer would lose its transition.

import { describe, expect, it } from "vitest";
import { nextLayers, settledLayers, type FadeLayer } from "./crossfade";

/**
 * The layers as id and state, for comparing.
 *
 * @param layers - The layers.
 * @returns Each as `id` for the one on screen, or `id-` for one fading out.
 */
function shape(layers: readonly FadeLayer<string>[]): string[] {
  return layers.map((layer) => (layer.leaving ? `${layer.id}-` : layer.id));
}

const first: FadeLayer<string>[] = [{ id: "a", content: "A", leaving: false, arrived: false }];

describe("nextLayers", () => {
  it("fades the old content out beneath the new, which arrives after it", () => {
    const layers = nextLayers(first, "b", "B");
    expect(shape(layers)).toEqual(["a-", "b"]);
    expect(layers[0]?.content).toBe("A");
    expect(layers[1]).toMatchObject({ content: "B", arrived: true });
  });

  // A change back halfway through a fade turns the same layer round rather than adding another or moving it.
  it("brings back a layer still fading out, in its place", () => {
    const layers = nextLayers(nextLayers(first, "b", "B"), "a", "A again");
    expect(shape(layers)).toEqual(["a", "b-"]);
    expect(layers[0]?.content).toBe("A again");
  });

  it("fades every older layer out on a quick second change", () => {
    expect(shape(nextLayers(nextLayers(first, "b", "B"), "c", "C"))).toEqual(["a-", "b-", "c"]);
  });
});

describe("settledLayers", () => {
  it("keeps only the content on screen once the fade is over", () => {
    expect(shape(settledLayers(nextLayers(nextLayers(first, "b", "B"), "c", "C")))).toEqual(["c"]);
  });
});
