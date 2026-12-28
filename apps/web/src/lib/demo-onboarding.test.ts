// demo-onboarding.test.ts: the browser demo's memory of the welcome, and the stage it makes of a fresh household's.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  demoMemoryFor,
  demoStage,
  readDemoOnboarding,
  writeDemoOnboarding,
} from "./demo-onboarding";

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * A window whose localStorage works, backed by a map.
 *
 * @returns The map, to look at.
 */
function workingStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
  return store;
}

describe("demoStage", () => {
  // Every fresh household is at the welcome; a returning visitor shouldn't be greeted twice after Start over.
  it("SET-6: reads a fresh household's welcome by this browser's memory", () => {
    expect(demoStage("welcome", null)).toBe("welcome");
    expect(demoStage("welcome", "welcomed")).toBe("checklist");
    expect(demoStage("welcome", "done")).toBe("done");
  });

  it("SET-6: leaves any later stage as it is", () => {
    expect(demoStage("checklist", "done")).toBe("checklist");
    expect(demoStage("done", null)).toBe("done");
    expect(demoStage(null, "welcomed")).toBeNull();
  });

  it("SET-6: remembers each stage written, and forgets for the welcome", () => {
    expect(demoMemoryFor("checklist")).toBe("welcomed");
    expect(demoMemoryFor("done")).toBe("done");
    expect(demoMemoryFor("welcome")).toBeNull();
  });
});

describe("the demo's memory", () => {
  it("SET-6: keeps and forgets it in localStorage", () => {
    const store = workingStorage();
    writeDemoOnboarding("welcomed");
    expect(store.get("lantern.demo.onboarding")).toBe("welcomed");
    expect(readDemoOnboarding()).toBe("welcomed");
    writeDemoOnboarding(null);
    expect(readDemoOnboarding()).toBeNull();
  });

  it("SET-6: keeps it for the page when storage throws", () => {
    const refuse = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("window", {
      localStorage: { getItem: refuse, setItem: refuse, removeItem: refuse },
    });
    writeDemoOnboarding("done");
    expect(readDemoOnboarding()).toBe("done");
  });
});
