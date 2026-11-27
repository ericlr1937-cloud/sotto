import { parse } from "csv-parse/sync";

const chartKinds = ["line", "smooth", "area", "bar", "donut", "dots"];
const numericPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function displayValue(value) {
  if (value == null) return "";
  if (typeof value === "object") return JSON.stringify(value).slice(0, 160);
  return String(value).slice(0, 160);
}

function getNumber(value) {
  const text = typeof value === "string" ? value.trim() : "";
  const number = typeof value === "number" ? value : numericPattern.test(text) ? Number(text) : NaN;
  return Number.isFinite(number) ? number : null;
}

export function readTable(file) {
  const ext = file.name.split(".").at(-1).toLowerCase();
  if (!["csv", "tsv", "json", "xlsx"].includes(ext)) return null;
  if (ext !== "json") {
    const [header, ...data] = parse(file.text, {
      bom: true,
      delimiter: ext === "tsv" ? "\t" : ",",
      relax_column_count: true,
      skip_empty_lines: true,
    });
    if (!header?.length) return null;
    const width = data.reduce((largest, row) => Math.max(largest, row.length), header.length);
    if (width > 64) throw Error("Table has more than 64 columns.");
    const columns = Array.from({ length: width }, (_, i) => header[i]?.trim() || "Column " + (i + 1));
    return { columns, data };
  }
  let source = JSON.parse(file.text.replace(/^\uFEFF/, ""));
  if (source && typeof source === "object" && !Array.isArray(source)) {
    const nested = ["rows", "data", "items"].map(key => source[key]).find(Array.isArray);
    source = nested || Object.entries(source).map(([label, value]) => ({ label, value }));
  }
  if (!Array.isArray(source) || !source.length) return null;
  if (source.every(Array.isArray)) {
    const width = source.reduce((largest, row) => Math.max(largest, row.length), 0);
    if (width > 64) throw Error("Table has more than 64 columns.");
    return { columns: Array.from({ length: width }, (_, i) => "Column " + (i + 1)), data: source };
  }
  if (!source.every(item => item && typeof item === "object" && !Array.isArray(item))) {
    return { columns: ["value"], data: source.map(value => [value]) };
  }
  const columns = [...new Set(source.flatMap(Object.keys))];
  if (columns.length > 64) throw Error("Table has more than 64 columns.");
  return { columns, data: source.map(item => columns.map(key => Object.hasOwn(item, key) ? item[key] : null)) };
}

function stats(table, index) {
  let count = 0, total = 0, correction = 0, min = Infinity, max = -Infinity;
  for (const row of table.data) {
    const value = getNumber(row[index]);
    if (value === null) continue;
    count++;
    min = Math.min(min, value);
    max = Math.max(max, value);
    const next = total + value;
    // Keep values lost when adding numbers of very different magnitudes.
    correction += Math.abs(total) >= Math.abs(value) ? (total - next) + value : (value - next) + total;
    total = next;
  }
  if (!count) return null;
  const sum = total + correction;
  if (!Number.isFinite(sum)) throw Error("Numeric sum exceeds the supported range.");
  return { column: table.columns[index], count, sum, average: sum / count, min, max,
    missingOrNonNumeric: table.data.length - count };
}

export function summarizeTable(table) {
  const columns = table.columns.slice(0, 12);
  const numeric = columns.map((_, index) => stats(table, index)).filter(Boolean).slice(0, 5);
  return { columns, rows: table.data.length, numeric };
}

export function analyzeTable(table, { valueColumn, labelColumn, chart }, title) {
  const valueIndex = valueColumn ? table.columns.indexOf(valueColumn) :
    table.columns.findIndex((_, index) => table.data.some(row => getNumber(row[index]) !== null));
  if (valueIndex < 0) throw Error("Choose a column with numbers using its exact header.");
  const summary = stats(table, valueIndex);
  if (!summary) throw Error("Selected column contains no numeric values.");
  const result = { rowCount: table.data.length, ...summary };
  if (!chart) return result;
  if (!chartKinds.includes(chart)) throw Error("Unsupported chart type.");
  const labelIndex = labelColumn ? table.columns.indexOf(labelColumn) :
    table.columns.findIndex((_, index) => index !== valueIndex);
  if (labelColumn && labelIndex < 0) throw Error("Choose a label column using its exact header.");
  if (summary.count > 120) throw Error("Select a table with up to 120 numeric rows for a chart.");
  const rows = table.data.flatMap((row, index) => {
    const value = getNumber(row[valueIndex]);
    return value === null ? [] : [{ label: (displayValue(row[labelIndex]) || String(index + 1)).slice(0, 80), value }];
  });
  if (chart === "donut" && (rows.some(row => row.value < 0) || !rows.some(row => row.value > 0))) {
    throw Error("Donut charts require non-negative values with at least one positive value. Use a bar chart.");
  }
  return { ...result, chart: { title: (summary.column + " · " + title).slice(0, 120), type: chart, rows } };
}
