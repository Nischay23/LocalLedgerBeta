/** Raised for any invalid money construction, arithmetic or (de)serialization. */
export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}
