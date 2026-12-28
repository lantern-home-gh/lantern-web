# Bank statement fixtures

Hand-made CSV exports shaped like three banks' (BUD-7), read end to end by `../statements.test.ts` through `@app/shared`'s `readCsv` and `readStatement`, which have their own tests beside them. Every name, account number, and figure is made up. `.gitattributes` keeps them byte for byte (`-text`), since their encodings, byte order mark, and line ends are what the reader is tested on, and Prettier doesn't format CSV.

| File | Shaped like | Bytes | Columns | Mapping in the tests |
|---|---|---|---|---|
| `uk-bank.csv` | a UK current account | UTF-8 with a byte order mark, CRLF | Date, Type, Description, Paid out, Paid in, Balance; newest first | `DD/MM/YYYY`, payee 2, debit 3 and credit 4, decimal `.` |
| `us-bank.csv` | a US checking account | UTF-8, LF | Details, Posting Date, Description, Amount, Type, Balance, Check or Slip #; newest first; an empty last column | `MM/DD/YYYY`, payee 2, signed 3 (spending negative), decimal `.` |
| `eu-bank.csv` | a German Girokonto | Windows-1252, CRLF, semicolons, every field quoted | three account lines and a blank line, then Buchungstag, Valuta, Buchungstext, Auftraggeber / Begünstigter, Verwendungszweck, Betrag (€); a closing balance as the last row | header row 3, `DD.MM.YYYY`, payee 3, note 4, signed 5 (spending negative), decimal `,` |

What they hold:

- **`uk-bank.csv`:** 9 transactions, 2,168.00 in and 1,252.95 out. They include a payee with a comma and an accent ("CAFÉ LUNA, HIGH ST"), one with doubled quotes, a credit with a thousands separator in quotes, and two identical rows on the same day. The import (#1244) must keep both of those rows, then add neither when the file is imported again.
- **`us-bank.csv`:** 7 transactions netting 2,242.67, including a payee with a comma and a quoted "2,500.00".
- **`eu-bank.csv`:** 6 transactions netting 1,119.80, with umlauts, "ß", and "€" as single Windows-1252 bytes, dotted thousands ("-1.150,00"), and a row with no payee. Its last row, "Kontostand am 31.10.2026", is the bank's closing balance and reads as a problem, not a transaction.
