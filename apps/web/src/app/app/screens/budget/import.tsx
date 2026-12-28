// import.tsx: Budget → Import: a bank statement brought into one's own budget: the account it's from, the CSV file
// chosen, its columns mapped (each account remembers its mapping), and the transactions read from it.
"use client";

// The file is read here, in the browser, with @app/shared's readCsv and readStatement, the same reader the server's
// import trusts the lines of (BUD-7); nothing leaves the device until the import itself.

import {
  readCsv,
  readStatement,
  STATEMENT_MAX_BYTES,
  type CsvRead,
  type StatementMapping,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { LoadingRows } from "@/components/loading-skeletons";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetImports } from "@/lib/queries";
import { guessMapping } from "./import-guess";
import { ImportPreview } from "./import-preview";
import { PastImports } from "./past-imports";
import { StatementMappingForm } from "./statement-mapping";

/** The account select's value for a new account, named in the field beside it. */
const NEW = "new";

/** A file chosen, what reading it gave, and which choice it was, so choosing the same file again starts afresh. */
interface ChosenFile {
  readonly name: string;
  readonly read: CsvRead;
  readonly serial: number;
}

/**
 * The Import page (BUD-7).
 *
 * @param props - Where Back and Merchants go.
 * @param props.onBack - Back to the Transactions page.
 * @param props.onMerchants - Opens Merchants.
 */
export function ImportPage({
  onBack,
  onMerchants,
}: {
  readonly onBack: () => void;
  readonly onMerchants: () => void;
}) {
  const t = useTranslations("app.budget.import");
  const locale = useLocale();
  const money = useBudgetMoney();
  const imports = useBudgetImports(true);
  const accounts = imports.data?.accounts ?? [];
  const [chosenAccount, setChosenAccount] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [file, setFile] = useState<ChosenFile | null>(null);
  const [serial, setSerial] = useState(0);
  // Changed once an import is in, to clear the file field, which can't be emptied from code otherwise.
  const [resets, setResets] = useState(0);
  // The mapping as changed in the form; until then, the account's saved one, or a guess from the file.
  const [edited, setEdited] = useState<StatementMapping | null>(null);
  const accountId = chosenAccount ?? accounts[0]?.id ?? NEW;
  const account = accounts.find((entry) => entry.id === accountId);
  const rows = file?.read.ok === true ? file.read.rows : null;
  const mapping =
    rows === null ? null : (edited ?? account?.mapping ?? guessMapping(rows, monthFirst(locale)));
  const statement =
    rows === null || mapping === null ? null : readStatement(rows, mapping, money.currency);
  const reasons = [...new Set(statement?.problems.map((problem) => problem.reason))];
  // The preview and its check start afresh for another file, account, or mapping.
  const fileKey = `${String(file?.serial ?? 0)}/${accountId}/${JSON.stringify(mapping)}`;
  // Where Import sends the lines: an account of the person's, or a new one once it has a name.
  const target =
    account === undefined
      ? name.trim() === ""
        ? null
        : { name: name.trim() }
      : { id: account.id };

  const choose = (chosen: File) => {
    setEdited(null);
    const next = serial + 1;
    setSerial(next);
    // A file over the limit isn't read at all: it can only be refused.
    if (chosen.size > STATEMENT_MAX_BYTES) {
      setFile({ name: chosen.name, read: { ok: false, code: "too_large" }, serial: next });
      return;
    }
    void chosen.arrayBuffer().then((buffer) => {
      setFile({ name: chosen.name, read: readCsv(new Uint8Array(buffer)), serial: next });
    });
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-title">{t("title")}</h1>
        <Button variant="outline" onClick={onMerchants}>
          {t("merchants")}
        </Button>
        <Button variant="outline" onClick={onBack}>
          {t("back")}
        </Button>
      </div>
      <p className="text-body text-text-muted">{t("intro")}</p>
      {imports.data === undefined ? (
        imports.isError ? (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        ) : (
          <LoadingRows label={t("loading")} rows={3} />
        )
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t("account")}
              value={accountId}
              onValueChange={(chosen) => {
                setChosenAccount(chosen);
                setEdited(null);
              }}
              options={[
                ...accounts.map((entry) => ({ value: entry.id, label: entry.name })),
                { value: NEW, label: t("newAccount") },
              ]}
            />
            {accountId === NEW && (
              <TextField
                label={t("accountName")}
                placeholder={t("accountNamePlaceholder")}
                maxLength={60}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            )}
            <TextField
              key={resets}
              label={t("file")}
              description={t("fileHint")}
              type="file"
              accept=".csv,text/csv"
              error={file === null || file.read.ok ? undefined : t(`errors.${file.read.code}`)}
              onChange={(event) => {
                const chosen = event.target.files?.[0];
                if (chosen !== undefined) choose(chosen);
              }}
            />
          </div>
          {rows !== null && mapping !== null && (
            <StatementMappingForm rows={rows} mapping={mapping} onChange={setEdited} />
          )}
          {statement !== null && (
            <section aria-labelledby="import-read" className="flex flex-col gap-2">
              <h2 id="import-read" className="text-heading">
                {t("readTitle")}
              </h2>
              <p role="status" className="text-body">
                {t("read", { lines: statement.lines.length })}
                {statement.problems.length > 0 &&
                  ` ${t("skipped", {
                    rows: statement.problems.length,
                    reasons: reasons.map((reason) => t(`reasons.${reason}`)).join(", "),
                  })}`}
              </p>
              {mapping !== null && file !== null && (
                <ImportPreview
                  key={fileKey}
                  account={target}
                  accountId={account?.id ?? null}
                  mapping={mapping}
                  fileName={file.name}
                  fileKey={fileKey}
                  lines={statement.lines}
                  onImported={() => {
                    setFile(null);
                    setResets((count) => count + 1);
                    setEdited(null);
                    setChosenAccount(null);
                    setName("");
                  }}
                />
              )}
            </section>
          )}
          <PastImports data={imports.data} />
        </>
      )}
    </section>
  );
}

/**
 * Whether a locale writes the month before the day, as en-US does (12/31/2026), for dates a file can't tell apart.
 *
 * @param locale - A BCP 47 tag.
 * @returns True when its short date puts the month first.
 */
function monthFirst(locale: string): boolean {
  const parts = new Intl.DateTimeFormat(locale).formatToParts(0);
  return parts.find((part) => part.type === "day" || part.type === "month")?.type === "month";
}
