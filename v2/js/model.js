export const APP = "Conversation.";
export const tables = [
  "people",
  "records",
  "categories",
  "notes",
  "drafts",
  "settings",
  "history",
  "groups",
];
export const blank = () => Object.fromEntries(tables.map((k) => [k, []]));
export const uuid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export const normalize = (s) =>
  String(s ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("ja");
export const tags = (s) => [
  ...new Set(
    s
      .split(/[,、]/)
      .map((t) => normalize(t).trim())
      .filter(Boolean),
  ),
];
export function localDate(value) {
  const d = new Date(value);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export const dateInput = (value) =>
  localDate(value) + "T" + new Date(value).toTimeString().slice(0, 5);
export const title = (r) => r.title || r.text.slice(0, 32);
export const active = (data) =>
  data.records
    .filter((r) => !r.deletedAt)
    .sort((a, b) => b.at.localeCompare(a.at));
export function counts(rows, key) {
  const out = new Map();
  for (const row of rows)
    for (const k of [].concat(key(row))) out.set(k, (out.get(k) || 0) + 1);
  return [...out].sort(([a], [b]) => String(a).localeCompare(String(b)));
}
export function search(row, data, query, or) {
  const people = data.people.filter((p) => row.people.includes(p.id));
  const fields = [
    title(row),
    row.text,
    row.guests,
    row.place,
    row.quote,
    row.insight,
    row.next,
    ...row.tags,
    data.categories.find((c) => c.id === row.category)?.name,
    ...people.flatMap((p) => [p.name, p.kana, p.nick, p.memo]),
  ].filter(Boolean);
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  const hit = (t) => fields.some((f) => normalize(f).includes(t));
  if (terms.length && !(or ? terms.some(hit) : terms.every(hit))) return null;
  const field =
    fields.find((f) => terms.some((t) => normalize(f).includes(t))) || row.text;
  const start = Math.max(
    0,
    normalize(field).indexOf(
      terms.find((t) => normalize(field).includes(t)) || "",
    ) - 16,
  );
  return field.slice(start, start + 100);
}
