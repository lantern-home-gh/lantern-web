// route.ts: GET /api/v1/lists/:id/export: a list as plain text or Markdown, to read, share, or save.

import { getDb, getHouseholdIntl, listForExport } from "@app/core";
import {
  listExportQuerySchema,
  listFileName,
  listLabels,
  listParamsSchema,
  renderList,
  type ListExportQuery,
} from "@app/shared";
import { defineRoute } from "@/server/route";
import { serverTranslator } from "@/server/messages";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * The list as `text/plain` or `text/markdown` (`format`), with its checked items when `checked=true`, and as a file to
 * save when `download=true`. Words and numbers follow the household's locale, and due times its clock. Every signed-in member and every display
 * may (401 otherwise); 404 for an unknown or deleted list; 400 for a bad query.
 */
export const GET = defineRoute<undefined, ListExportQuery, Params>({
  method: "GET",
  auth: "required",
  params: listParamsSchema,
  query: listExportQuerySchema,
  handler: async ({ principal, params, query }) => {
    const db = getDb();
    const { list, memberNames } = await listForExport(db, principal, params.id);
    const { locale, timeFormat } = await getHouseholdIntl(db);
    const t = serverTranslator(locale);
    const text = renderList(list, list.items, {
      format: query.format,
      includeChecked: query.checked,
      labels: listLabels({ translate: t }, locale, timeFormat, memberNames),
    });
    const markdown = query.format === "markdown";
    const headers: Record<string, string> = {
      "Content-Type": `${markdown ? "text/markdown" : "text/plain"}; charset=utf-8`,
      "Cache-Control": "no-store",
    };
    if (query.download) {
      const file = listFileName(list.name, query.format);
      headers["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(file)}`;
    }
    return new Response(text, { status: 200, headers });
  },
});
