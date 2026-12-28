// arithmetic.ts: the amount fields' arithmetic: "12.93+100/12" read as a spreadsheet's cell would, by a small parser
// over exact fractions, never evaluated as code.

// Numbers are read with the household's separators: a group separator counts only before exactly three digits, so
// "1,234" is a thousand and more in English and "12,93" is twelve and a bit; either "." or "," is the decimal mark
// otherwise. The result is rounded half away from zero to the currency's minor unit, once, at the end.

/** Why a typed amount didn't read. */
export type ArithmeticFailure = "empty" | "invalid" | "divide_by_zero" | "too_large";

/** A typed amount read: its value in minor units, and whether it used arithmetic, or why it didn't read. */
export type ArithmeticResult =
  | { readonly ok: true; readonly minor: bigint; readonly arithmetic: boolean }
  | { readonly ok: false; readonly failure: ArithmeticFailure };

/** The locale's separators and the currency's minor digits, which reading a number needs. */
export interface ArithmeticOptions {
  /** The locale's group separator: "," in English, "." in German, a narrow space in French. */
  readonly group: string;
  /** How many minor digits the currency has: 2 for euros, 0 for yen. */
  readonly digits: number;
}

/** The longest text read, as the plan stores it. */
export const MAX_EXPRESSION_LENGTH = 200;

/** The largest amount, in minor units either way: well inside a JavaScript number and a Postgres bigint. */
export const MAX_MINOR = 10n ** 14n;

/** An exact fraction, its denominator above zero. */
interface Fraction {
  readonly n: bigint;
  readonly d: bigint;
}

type Token =
  | { readonly kind: "number"; readonly value: Fraction }
  | { readonly kind: "+" | "-" | "*" | "/" | "(" | ")" };

/** Thrown inside the parser, caught by {@link evaluateArithmetic}. */
class Failure extends Error {
  readonly failure: ArithmeticFailure;

  constructor(failure: ArithmeticFailure) {
    super(failure);
    this.failure = failure;
  }
}

/** Phones' typographic operators, read as the plain ones: the minus, multiplication, and division signs. */
const TYPOGRAPHIC: Readonly<Record<string, string>> = {
  "−": "-",
  "×": "*",
  "÷": "/",
};

/** A recursive descent over the tokens, one method per rule of the grammar. */
class Parser {
  private at = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  /**
   * The whole text as one expression.
   *
   * @returns Its value.
   * @throws Failure `invalid` when tokens are left over, such as a closing bracket with no opening one.
   */
  read(): Fraction {
    const value = this.expression();
    if (this.at !== this.tokens.length) throw new Failure("invalid");
    return value;
  }

  /**
   * `term (("+" | "-") term)*`.
   *
   * @returns The value.
   */
  private expression(): Fraction {
    let value = this.term();
    for (let next = this.peek(); next === "+" || next === "-"; next = this.peek()) {
      this.at += 1;
      const right = this.term();
      value = add(value, next === "+" ? right : { n: -right.n, d: right.d });
    }
    return value;
  }

  /**
   * `factor (("*" | "/") factor)*`.
   *
   * @returns The value.
   * @throws Failure `divide_by_zero`.
   */
  private term(): Fraction {
    let value = this.factor();
    for (let next = this.peek(); next === "*" || next === "/"; next = this.peek()) {
      this.at += 1;
      const right = this.factor();
      if (next === "/" && right.n === 0n) throw new Failure("divide_by_zero");
      value =
        next === "*"
          ? reduce({ n: value.n * right.n, d: value.d * right.d })
          : reduce({ n: value.n * right.d, d: value.d * right.n });
    }
    return value;
  }

  /**
   * `("+" | "-") factor | number | "(" expression ")"`.
   *
   * @returns The value.
   * @throws Failure `invalid` for anything else, such as an operator with nothing after it.
   */
  private factor(): Fraction {
    const token = this.tokens[this.at];
    this.at += 1;
    switch (token?.kind) {
      case "number":
        return token.value;
      case "-": {
        const value = this.factor();
        return { n: -value.n, d: value.d };
      }
      case "+":
        return this.factor();
      case "(": {
        const value = this.expression();
        if (this.peek() !== ")") throw new Failure("invalid");
        this.at += 1;
        return value;
      }
      default:
        throw new Failure("invalid");
    }
  }

  /**
   * The next token's kind, without taking it.
   *
   * @returns Its kind, or undefined at the end.
   */
  private peek(): Token["kind"] | undefined {
    return this.tokens[this.at]?.kind;
  }
}

/**
 * Reads a typed amount, plain or with arithmetic.
 *
 * @param text - What was typed, such as `12.93+100/12`, `-42.50`, or `1.234,56`.
 * @param options - The locale's group separator and the currency's minor digits.
 * @returns The amount in minor units, rounded half away from zero, and whether arithmetic was used (a leading sign
 *   alone isn't); or why it didn't read: `empty`, `invalid` (anything but numbers, `+ - * / ( )`, and spaces),
 *   `divide_by_zero`, or `too_large` (past {@link MAX_MINOR}, or longer than {@link MAX_EXPRESSION_LENGTH}).
 * @throws Nothing for any text: only an error that isn't a reading failure, which would be a bug, is rethrown.
 */
export function evaluateArithmetic(text: string, options: ArithmeticOptions): ArithmeticResult {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, failure: "empty" };
  if (trimmed.length > MAX_EXPRESSION_LENGTH) return { ok: false, failure: "too_large" };
  try {
    const tokens = tokenize(trimmed, options.group);
    const value = new Parser(tokens).read();
    const minor = roundHalfAway(value.n * 10n ** BigInt(options.digits), value.d);
    if (minor > MAX_MINOR || minor < -MAX_MINOR) throw new Failure("too_large");
    // A sign before one number is a plain amount, a refund say; anything more is arithmetic.
    const operators = tokens.filter((token) => token.kind !== "number").length;
    const signed = tokens[0]?.kind === "-" || tokens[0]?.kind === "+";
    return { ok: true, minor, arithmetic: operators > (signed ? 1 : 0) };
  } catch (error) {
    if (error instanceof Failure) return { ok: false, failure: error.failure };
    throw error;
  }
}

/**
 * Splits the text into numbers and operators.
 *
 * @param text - The trimmed text.
 * @param group - The locale's group separator.
 * @returns The tokens.
 * @throws Failure `invalid` for a character that's neither.
 */
function tokenize(text: string, group: string): Token[] {
  const groups = /\s/.test(group) ? "\\s\\u00a0\\u202f" : escapeClass(group);
  // Digits with groups of exactly three after a group separator, then a decimal part; or a decimal part alone (".5").
  const number = new RegExp(`\\d+(?:[${groups}]\\d{3}(?!\\d))*(?:[.,]\\d+)?|[.,]\\d+`, "y");
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const char = TYPOGRAPHIC[text.charAt(at)] ?? text.charAt(at);
    if (/\s/.test(char)) {
      at += 1;
    } else if ("+-*/()".includes(char)) {
      tokens.push({ kind: char as "+" });
      at += 1;
    } else {
      number.lastIndex = at;
      const match = number.exec(text);
      if (match === null) throw new Failure("invalid");
      tokens.push({ kind: "number", value: fractionOf(match[0], groups) });
      at += match[0].length;
    }
  }
  return tokens;
}

/**
 * A number's exact value.
 *
 * @param text - The number as matched.
 * @param groups - The group separators, as a character class's body.
 * @returns Its fraction: the digits over ten to the decimal places.
 */
function fractionOf(text: string, groups: string): Fraction {
  const plain = text.replace(new RegExp(`[${groups}](?=\\d{3}(?!\\d))`, "g"), "");
  const mark = Math.max(plain.lastIndexOf("."), plain.lastIndexOf(","));
  if (mark === -1) return { n: BigInt(plain), d: 1n };
  const whole = plain.slice(0, mark) || "0";
  const decimals = plain.slice(mark + 1);
  return reduce({ n: BigInt(whole + decimals), d: 10n ** BigInt(decimals.length) });
}

/**
 * The sum of two fractions.
 *
 * @param a - One.
 * @param b - The other.
 * @returns Their sum, reduced.
 */
function add(a: Fraction, b: Fraction): Fraction {
  return reduce({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
}

/**
 * A fraction in lowest terms with a positive denominator, so long sums stay small.
 *
 * @param value - The fraction.
 * @returns The same value, reduced.
 */
function reduce(value: Fraction): Fraction {
  let [a, b] = [value.n < 0n ? -value.n : value.n, value.d < 0n ? -value.d : value.d];
  while (b !== 0n) [a, b] = [b, a % b];
  const divisor = a === 0n ? 1n : a;
  const sign = value.d < 0n ? -1n : 1n;
  return { n: (sign * value.n) / divisor, d: (sign * value.d) / divisor };
}

/**
 * Divides and rounds half away from zero, as money is rounded: 0.5 cents up, -0.5 cents down.
 *
 * @param n - The numerator.
 * @param d - The denominator, above zero.
 * @returns The rounded quotient.
 */
function roundHalfAway(n: bigint, d: bigint): bigint {
  const magnitude = ((n < 0n ? -n : n) * 2n + d) / (2n * d);
  return n < 0n ? -magnitude : magnitude;
}

/**
 * A separator escaped for a regular expression's character class.
 *
 * @param chars - The separator.
 * @returns It, with the class's special characters escaped.
 */
function escapeClass(chars: string): string {
  return chars.replace(/[\\\]^-]/g, "\\$&");
}
