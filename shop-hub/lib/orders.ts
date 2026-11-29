import { HttpError } from "./http";
import type { CsvOrderRow } from "./store/types";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseGrid(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

function headerIndex(headers: string[], names: string[]): number {
  return headers.findIndex((header) => names.includes(header));
}

export function parseOrderCsv(text: string): CsvOrderRow[] {
  if (text.length > 200_000) throw new HttpError(400, "CSV is too large");
  const grid = parseGrid(text.trim());
  if (grid.length < 2) throw new HttpError(400, "CSV needs a header row and one order");
  const headers = grid[0].map((header) => header.trim().toLowerCase());
  const orderCol = headerIndex(headers, ["order_id", "order_sn", "external_order_id"]);
  const clickCol = headerIndex(headers, ["sub_id", "click_id", "subid"]);
  const centsCol = headerIndex(headers, ["amount_cents"]);
  const amountCol = headerIndex(headers, ["amount", "order_amount"]);
  const currencyCol = headerIndex(headers, ["currency"]);
  if (orderCol < 0 || clickCol < 0) {
    throw new HttpError(400, "CSV must include order_id and sub_id columns");
  }
  const dataRows = grid.slice(1);
  if (dataRows.length > 500) throw new HttpError(400, "CSV is limited to 500 orders");
  return dataRows.map((columns, index) => {
    const externalOrderId = (columns[orderCol] ?? "").trim();
    const clickId = (columns[clickCol] ?? "").trim();
    if (!externalOrderId) throw new HttpError(400, `Row ${index + 2} is missing an order id`);
    if (!UUID_RE.test(clickId)) throw new HttpError(400, `Row ${index + 2} has an invalid sub_id`);
    let amountCents: number | null = null;
    if (centsCol >= 0 && (columns[centsCol] ?? "").trim()) {
      const raw = Number((columns[centsCol] ?? "").replace(/,/g, "").trim());
      if (!Number.isInteger(raw) || raw < 0) throw new HttpError(400, `Row ${index + 2} has an invalid amount`);
      amountCents = raw;
    } else if (amountCol >= 0 && (columns[amountCol] ?? "").trim()) {
      const raw = Number((columns[amountCol] ?? "").replace(/,/g, "").trim());
      if (!Number.isFinite(raw) || raw < 0) throw new HttpError(400, `Row ${index + 2} has an invalid amount`);
      amountCents = Math.round(raw * 100);
    }
    const currency = ((currencyCol >= 0 ? columns[currencyCol] : "") ?? "").trim().toUpperCase() || "USD";
    if (currency.length > 8) throw new HttpError(400, `Row ${index + 2} has an invalid currency`);
    return { externalOrderId, clickId, amountCents, currency };
  });
}
