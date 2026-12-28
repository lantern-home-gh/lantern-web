// import-corrections.test.ts: what was read beside what was saved, as the server and the editor both count it: lines
// kept, moved between the lists, added, and removed, and whether a save is a correction.

import { describe, expect, it } from "vitest";
import { importCounts, isCorrection, sectionedLines } from "./import-corrections";

const READ = {
  title: "15 Minute Lemon Caper Cod",
  ingredientLines: ["15 Minute Lemon Caper Cod", "2 cod fillets", "1 tablespoon butter"],
  steps: ["Our favourite weeknight fish.", "Sear the cod."],
};

describe("importCounts", () => {
  it("FB-5: counts nothing for a save that kept what was read, ignoring case and spacing", () => {
    const counts = importCounts(READ, {
      title: "15 minute lemon  caper cod",
      ingredientLines: [" 15 Minute Lemon Caper Cod", "2 cod fillets", "1 tablespoon butter", ""],
      steps: ["Our favourite weeknight fish.", "Sear the cod."],
    });
    expect(counts).toEqual({
      titleChanged: false,
      ingredientsAdded: 0,
      ingredientsRemoved: 0,
      stepsAdded: 0,
      stepsRemoved: 0,
      movedToSteps: 0,
      movedToIngredients: 0,
    });
    expect(isCorrection(counts)).toBe(false);
  });

  it("FB-5: counts a line moved between the lists as moved, an edited line as removed and added", () => {
    // #2017's shape: the title read as an ingredient, the introduction as a step, one ingredient left in the method.
    const counts = importCounts(
      { ...READ, steps: [...READ.steps, "Salt, pepper"] },
      {
        title: "Lemon Caper Cod",
        ingredientLines: ["2 cod fillets", "1 tbsp butter", "Salt, pepper"],
        steps: ["Sear the cod."],
      },
    );
    expect(counts).toEqual({
      titleChanged: true,
      ingredientsAdded: 1,
      ingredientsRemoved: 2,
      stepsAdded: 0,
      stepsRemoved: 1,
      movedToSteps: 0,
      movedToIngredients: 1,
    });
    expect(isCorrection(counts)).toBe(true);
  });

  it("FB-5: matches each line once, so a line saved twice is one added", () => {
    const counts = importCounts(
      { title: "Toast", ingredientLines: ["Bread"], steps: [] },
      { title: "Toast", ingredientLines: ["Bread", "Bread"], steps: [] },
    );
    expect(counts.ingredientsAdded).toBe(1);
    expect(counts.ingredientsRemoved).toBe(0);
  });

  it("FB-5: reads a title nothing was read for as changed once one is saved", () => {
    expect(
      importCounts(
        { title: null, ingredientLines: [], steps: [] },
        { title: "Toast", ingredientLines: [], steps: [] },
      ).titleChanged,
    ).toBe(true);
  });
});

describe("sectionedLines", () => {
  it("FB-5: puts each section's heading before its first line, as the editor shows them", () => {
    expect(
      sectionedLines(
        [
          { text: "200 g flour", section: null },
          { text: "1 egg", section: "For the batter" },
          { text: "Milk", section: "For the batter" },
          { text: "Lemon", section: "To serve" },
        ],
        (line) => line.text,
      ),
    ).toEqual(["200 g flour", "For the batter:", "1 egg", "Milk", "To serve:", "Lemon"]);
  });
});
