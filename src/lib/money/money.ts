import { DEFAULT_CURRENCY, isCurrencyCode, type CurrencyCode } from "./currency";
import { MoneyError } from "./errors";
import { allocateLargestRemainder, divRound } from "./rounding";

/** Largest magnitude that fits a PostgreSQL bigint (2^63 - 1). */
export const MAX_MINOR = 9223372036854775807n;

/** Canonical integer string: optional minus, no leading zeros, no "-0", no plus, no spaces. */
export const MINOR_STRING_PATTERN = /^(0|-?[1-9][0-9]*)$/;

/** Wire format (ADR-0008): money is never a JSON number. */
export interface MoneyJSON {
  amount_minor: string;
  currency: CurrencyCode;
}

function parseMinor(input: unknown): bigint {
  if (typeof input === "bigint") return input;
  if (typeof input === "string") {
    if (!MINOR_STRING_PATTERN.test(input)) {
      throw new MoneyError("amount_minor must be a canonical integer string");
    }
    return BigInt(input);
  }
  throw new MoneyError("Money amounts must be a bigint or an integer string, never a number");
}

function checkCurrency(currency: unknown): CurrencyCode {
  if (!isCurrencyCode(currency)) throw new MoneyError("Unsupported currency");
  return currency;
}

/**
 * Immutable money value on integer minor units (paise for INR).
 * JavaScript `number` is never accepted as an amount.
 */
export class Money {
  readonly #minor: bigint;
  readonly currency: CurrencyCode;

  private constructor(minor: bigint, currency: CurrencyCode) {
    if (minor > MAX_MINOR || minor < -MAX_MINOR) {
      throw new MoneyError("Amount exceeds the supported range (2^63 - 1 minor units)");
    }
    this.#minor = minor;
    this.currency = currency;
  }

  static fromMinor(minor: bigint | string, currency: CurrencyCode = DEFAULT_CURRENCY): Money {
    return new Money(parseMinor(minor), checkCurrency(currency));
  }

  static zero(currency: CurrencyCode = DEFAULT_CURRENCY): Money {
    return new Money(0n, checkCurrency(currency));
  }

  /** Strict deserialisation of {"amount_minor":"...","currency":"INR"}. */
  static fromJSON(value: unknown): Money {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new MoneyError("Money JSON must be an object");
    }
    const keys = Object.keys(value).sort();
    if (keys.length !== 2 || keys[0] !== "amount_minor" || keys[1] !== "currency") {
      throw new MoneyError('Money JSON must have exactly "amount_minor" and "currency"');
    }
    const record = value as Record<string, unknown>;
    if (typeof record.amount_minor !== "string") {
      throw new MoneyError("amount_minor must be a string, never a JSON number");
    }
    return new Money(parseMinor(record.amount_minor), checkCurrency(record.currency));
  }

  static sum(values: readonly Money[], currency: CurrencyCode = DEFAULT_CURRENCY): Money {
    return values.reduce((acc, v) => acc.add(v), Money.zero(currency));
  }

  get amountMinor(): bigint {
    return this.#minor;
  }

  toJSON(): MoneyJSON {
    return { amount_minor: this.#minor.toString(), currency: this.currency };
  }

  toString(): string {
    return `${this.currency} ${this.#minor.toString()} minor`;
  }

  #assertSame(other: Money): void {
    if (other.currency !== this.currency) {
      throw new MoneyError(`Currency mismatch: ${this.currency} vs ${other.currency}`);
    }
  }

  add(other: Money): Money {
    this.#assertSame(other);
    return new Money(this.#minor + other.#minor, this.currency);
  }

  subtract(other: Money): Money {
    this.#assertSame(other);
    return new Money(this.#minor - other.#minor, this.currency);
  }

  negate(): Money {
    return new Money(-this.#minor, this.currency);
  }

  abs(): Money {
    return this.#minor < 0n ? this.negate() : this;
  }

  /** Multiply by an exact integer. */
  multiplyInt(factor: bigint): Money {
    return new Money(this.#minor * factor, this.currency);
  }

  /**
   * Multiply by the exact ratio numerator/denominator and round once, half-up, to the minor
   * unit (e.g. 5% = 5n/100n). Example: 5% of INR 10.10 = 50.5 paise -> 51 paise.
   */
  mulRatio(numerator: bigint, denominator: bigint): Money {
    return new Money(divRound(this.#minor * numerator, denominator), this.currency);
  }

  /** Largest-remainder split; parts always sum exactly to this amount. */
  allocate(weights: readonly bigint[]): Money[] {
    return allocateLargestRemainder(this.#minor, weights).map((p) => new Money(p, this.currency));
  }

  splitEqual(parts: number): Money[] {
    if (!Number.isInteger(parts) || parts < 1)
      throw new MoneyError("parts must be a positive integer");
    return this.allocate(Array.from({ length: parts }, () => 1n));
  }

  compare(other: Money): -1 | 0 | 1 {
    this.#assertSame(other);
    if (this.#minor === other.#minor) return 0;
    return this.#minor < other.#minor ? -1 : 1;
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.#minor === other.#minor;
  }

  isZero(): boolean {
    return this.#minor === 0n;
  }

  isNegative(): boolean {
    return this.#minor < 0n;
  }

  isPositive(): boolean {
    return this.#minor > 0n;
  }
}
