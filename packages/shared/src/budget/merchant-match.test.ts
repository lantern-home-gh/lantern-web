// merchant-match.test.ts: a payee normalized and matched to a merchant: real-looking payees from UK, US, and EU
// statements, exact before patterns, the longest pattern, resemblances and ties, and a new merchant's name.

import { describe, expect, it } from "vitest";
import { learnable, matchMerchant, normalizePayee, type MatchableMerchant } from "./merchant-match";

describe("normalizePayee", () => {
  // #1829: the decision's six steps, on payees as the statement fixtures write them.
  it("BUD-9: drops store numbers, references, and punctuation from UK statements", () => {
    expect(normalizePayee("CORNER GROCER 0412")).toBe("corner grocer");
    expect(normalizePayee("CAFÉ LUNA, HIGH ST")).toBe("cafe luna high st");
    expect(normalizePayee("RENT - FLAT 2")).toBe("rent flat");
    expect(normalizePayee("TESCO STORES 2041")).toBe("tesco stores");
  });

  it("BUD-9: drops a trailing state and words holding digits from US statements", () => {
    expect(normalizePayee("SUNRISE DINER, AUSTIN TX")).toBe("sunrise diner austin");
    expect(normalizePayee("GREENLEAF MARKET #118")).toBe("greenleaf market");
    expect(normalizePayee("COSTCO WHSE #0456 BRISTOL")).toBe("costco whse bristol");
    // A state code alone stays: there's nothing before it.
    expect(normalizePayee("OR")).toBe("or");
  });

  it("BUD-9: folds accents from EU statements, and drops card terminals' prefixes", () => {
    expect(normalizePayee("Bäckerei Müller")).toBe("backerei muller");
    expect(normalizePayee("Stadtwerke Musterstadt")).toBe("stadtwerke musterstadt");
    expect(normalizePayee("SQ *BLUE BOTTLE COFFEE")).toBe("blue bottle coffee");
    expect(normalizePayee("PAYPAL *SPOTIFY P1A2B3")).toBe("spotify");
    expect(normalizePayee("SumUp  *Market Stall")).toBe("market stall");
    expect(normalizePayee("ZETTLE_*FLOWERS")).toBe("flowers");
  });

  it("keeps names with too few letters out of learning", () => {
    expect(learnable(normalizePayee("BP 1234"))).toBe(false);
    expect(learnable("aldi")).toBe(true);
  });
});

const COSTCO: MatchableMerchant = {
  id: "costco",
  name: "Costco",
  aliases: [{ kind: "exact", pattern: "costco whse bristol" }],
};
const TESCO: MatchableMerchant = {
  id: "tesco",
  name: "Tesco",
  aliases: [{ kind: "contains", pattern: "tesco", rank: 1 }],
};
const EXPRESS: MatchableMerchant = {
  id: "express",
  name: "Tesco Express",
  aliases: [{ kind: "contains", pattern: "tesco express", rank: 5 }],
};
const SPOTIFY: MatchableMerchant = {
  id: "spotify",
  name: "Spotify",
  aliases: [{ kind: "regex", pattern: "^spot" }],
};

describe("matchMerchant", () => {
  it("BUD-9: files an exact alias's payee with its merchant before any pattern", () => {
    const greedy: MatchableMerchant = {
      id: "greedy",
      name: "Anything",
      aliases: [{ kind: "contains", pattern: "costco whse bristol and more" }],
    };
    expect(matchMerchant([greedy, COSTCO], "COSTCO WHSE #0456 BRISTOL")).toEqual({
      kind: "alias",
      merchantId: "costco",
    });
  });

  it("BUD-9: takes the longest pattern, then the lower rank, reading the payee and the memo", () => {
    expect(matchMerchant([TESCO, EXPRESS], "TESCO EXPRESS 2041")).toMatchObject({
      merchantId: "express",
    });
    expect(matchMerchant([TESCO, EXPRESS], "CARD PAYMENT", "TESCO PETROL")).toMatchObject({
      kind: "alias",
      merchantId: "tesco",
    });
    const early: MatchableMerchant = {
      id: "early",
      name: "Early",
      aliases: [{ kind: "contains", pattern: "TESCO", rank: 0 }],
    };
    expect(matchMerchant([TESCO, early], "TESCO")).toMatchObject({ merchantId: "early" });
  });

  it("BUD-9: matches a regex only where a compiler is given, as on the server", () => {
    expect(matchMerchant([SPOTIFY], "SPOTIFY P1A2B3").kind).not.toBe("alias");
    const compile = (pattern: string) => (text: string) => new RegExp(pattern, "i").test(text);
    expect(matchMerchant([SPOTIFY], "SPOTIFY P1A2B3", null, compile)).toEqual({
      kind: "alias",
      merchantId: "spotify",
    });
  });

  // For example, COSTCO WHSE #123 CITY1 and COSTCO CITY2 are both Costco.
  it("BUD-9: suggests a merchant whose name the payee starts with, or which shares its first word with an alias", () => {
    const plain: MatchableMerchant = { id: "costco", name: "Costco", aliases: [] };
    expect(matchMerchant([plain], "COSTCO WHSE #123 CITY1")).toEqual({
      kind: "suggested",
      merchantId: "costco",
    });
    expect(matchMerchant([plain], "COSTCO CITY2")).toEqual({
      kind: "suggested",
      merchantId: "costco",
    });
    // "Costco Wholesale" by name doesn't start "costco bath", but its alias's first word is "costco".
    const named: MatchableMerchant = {
      id: "wholesale",
      name: "Costco Wholesale",
      aliases: [{ kind: "exact", pattern: "costco whse" }],
    };
    expect(matchMerchant([named], "COSTCO BATH")).toEqual({
      kind: "suggested",
      merchantId: "wholesale",
    });
    // A word inside a name isn't a start: "Co" doesn't resemble "costco".
    expect(matchMerchant([{ id: "co", name: "Co", aliases: [] }], "COSTCO BATH").kind).not.toBe(
      "suggested",
    );
  });

  it("BUD-9: prefers the longer name, and suggests none for a tie", () => {
    const greenleaf: MatchableMerchant = { id: "g", name: "Greenleaf", aliases: [] };
    const market: MatchableMerchant = { id: "gm", name: "Greenleaf Market", aliases: [] };
    expect(matchMerchant([greenleaf, market], "GREENLEAF MARKET #118")).toEqual({
      kind: "suggested",
      merchantId: "gm",
    });
    const twin: MatchableMerchant = { id: "gm2", name: "Greenleaf  Market!", aliases: [] };
    expect(matchMerchant([market, twin], "GREENLEAF MARKET #118")).toEqual({
      kind: "tied",
      merchantIds: ["gm", "gm2"],
    });
  });

  it("BUD-9: names a new merchant from the payee when nothing matches, and skips archived merchants", () => {
    expect(matchMerchant([TESCO], "SUNRISE DINER, AUSTIN TX")).toEqual({
      kind: "new",
      name: "Sunrise Diner Austin",
    });
    expect(matchMerchant([{ ...TESCO, archived: true }], "TESCO STORES")).toMatchObject({
      kind: "new",
    });
    expect(matchMerchant([], "BP 1234")).toEqual({ kind: "none" });
    expect(matchMerchant([], null)).toEqual({ kind: "none" });
  });
});
