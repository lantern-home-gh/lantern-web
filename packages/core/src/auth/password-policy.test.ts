// password-policy.test.ts: the common-password check: the list as bundled, and what it refuses and lets through.

import { describe, expect, it } from "vitest";
import { ValidationFailedError } from "../errors";
import { COMMON_PASSWORDS } from "./common-passwords";
import { assertPasswordAllowed } from "./password-policy";

describe("assertPasswordAllowed", () => {
  it("ASVS 6.2.4: the list holds at least 3,000 passwords that fit the policy, each once, lower-cased", () => {
    const list = COMMON_PASSWORDS.split("\n");
    expect(list.length).toBeGreaterThanOrEqual(3000);
    expect(new Set(list).size).toBe(list.length);
    for (const password of list) {
      expect(password.length).toBeGreaterThanOrEqual(8);
      expect(password.length).toBeLessThanOrEqual(128);
      expect(password).toBe(password.toLowerCase());
    }
  });

  it("ASVS 6.2.4: refuses a common password whatever its case", () => {
    for (const password of ["password", "qwertyuiop", "BaseBall", "ILOVEYOU"]) {
      expect(() => {
        assertPasswordAllowed(password);
      }).toThrow(ValidationFailedError);
    }
    try {
      assertPasswordAllowed("12345678");
    } catch (error) {
      expect((error as ValidationFailedError).code).toBe("common_password");
    }
  });

  it("lets anything else through, of any characters", () => {
    for (const password of ["correct horse battery staple", "Qx7!v#2m pt", "fläche-über-straße"]) {
      expect(() => {
        assertPasswordAllowed(password);
      }).not.toThrow();
    }
  });
});
