export const sources = {
  BANKA: "BANKA",
  BANKB: "Bank B",
  CARD: "Card",
  BROKERCSV: "BrokerCSV",
} as const;
export type Source = keyof typeof sources;
export const formats = ["csv", "xlsx", "pdf"] as const;
export type Format = (typeof formats)[number];
export const headers = {
  BANKA: "Date,Reference,Description,Debit,Credit,Kind,Related",
  BANKB: "Date,Reference,Description,Amount,DrCr,Kind,Related",
  CARD: "Date,Reference,Description,Amount,Direction,Kind,Related",
  BROKERCSV: "TradeDate,OrderID,Instrument,Value,Side,Units",
};
export const limit = 1024 * 1024;
export const encodedLimit = 4 * Math.ceil(limit / 3);
// Base64 content plus a bounded allowance for field corrections and review proof.
export const statementRequestLimit = encodedLimit + 64 * 1024;
// Explicit, redacted interchange layouts. These are not issuer-certified exports.
export const mappedHeaders = {
  BANKA: "Date,Narration,Ref,Withdrawal,Deposit,Balance,Kind,Related",
  BANKB: "Date,Particulars,Ref,Amount,DrCr,Balance,Kind,Related",
  CARD: "Date,Description,Ref,Amount,Direction,Outstanding,Kind,Related",
} as const;
export const examples: Record<Source, string[]> = {
  BANKA: [
    "SYNTHETIC,BANKA,DEMO-A,2026-11-01,2026-11-30,1000,1075,INR",
    headers.BANKA,
    "2026-11-01,D-A,Demo payment,-,100,INCOME,-",
    "2026-11-03,D-B,Demo shop,30,-,EXPENSE,-",
    "2026-11-04,D-C,Demo return,-,5,REFUND,D-B",
  ],
  BANKB: [
    "SYNTHETIC,BANKB,DEMO-B,2026-11-01,2026-11-30,500,500,INR",
    headers.BANKB,
    "2026-11-02,D-D,Demo shop,70,DR,EXPENSE,-",
    "2026-11-03,D-E,Demo reversal,70,CR,REVERSAL,D-D",
  ],
  CARD: [
    "SYNTHETIC,CARD,DEMO-C,2026-11-01,2026-11-30,200,225,INR",
    headers.CARD,
    "2026-11-03,D-F,Demo shop,50,Debit,EXPENSE,-",
    "2026-11-05,D-G,Demo payment,25,Credit,PAYMENT,-",
  ],
  BROKERCSV: [
    "SYNTHETIC,BROKERCSV,DEMO-D,2026-11-01,2026-11-30,300,280.50,INR",
    headers.BROKERCSV,
    "2026-11-03,D-H,Demo fund,40,BUY,2.5",
    "2026-11-04,D-I,Demo fund,20.50,SELL,1",
  ],
};
