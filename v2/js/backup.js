import { blank, tables, now } from "./model.js";
export function backup(data) {
  return {
    appName: "conversation-archive",
    schemaVersion: 2,
    exportedAt: now(),
    data: { ...data, settings: data.settings.filter((s) => s.id === "theme") },
  };
}
export function download(obj) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "conversation-backup-" + now().replace(/:/g, "-") + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function parse(file) {
  if (file.appName === "conversation-archive" && file.schemaVersion === 2)
    return validate(file.data);
  if (file.appName !== "kaiwa-log" || file.schemaVersion !== 1)
    throw Error("対応していない形式です。");
  const data = blank();
  data.groups = file.groups.map((g) => ({ ...g }));
  data.people = file.people.map((p) => ({ ...p, tags: [], legacy: p }));
  for (const r of file.records) {
    const at = new Date(r.createdAt).toISOString();
    data.records.push({
      id: r.id,
      text: r.text,
      title: r.title || "",
      at,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      people: r.personIds,
      tags: r.topics || [],
      deletedAt: r.deletedAt,
      legacy: r,
    });
    (r.nextTimeNotes || []).forEach((n, i) =>
      data.notes.push({
        id: "legacy/" + encodeURIComponent(r.id) + "/" + i,
        record: r.id,
        people: r.personIds,
        text: typeof n === "string" ? n : n.text,
        done: !!n.done,
        createdAt: r.createdAt,
        legacy: n,
      }),
    );
  }
  for (const setting of file.settings || []) {
    if (setting.key.startsWith("draft:new:") && setting.value) {
      const v = setting.value,
        person = setting.key.slice("draft:new:".length);
      data.drafts.push({
        id: "new/" + person,
        form: {
          title: v.title || "",
          text: v.text || "",
          people: v.personIds || [],
          tags: [],
          at: v.savedAt || file.exportedAt,
        },
        legacy: setting,
      });
    }
  }
  const saved = file.settings?.filter((s) => s.key === "lastBackupAt");
  if (saved?.length)
    data.history.push({ id: "legacy-settings", settings: saved });
  return validate(data);
}
export function validate(data) {
  const references=new Map();
  for (const table of tables) {
    if (!Array.isArray(data?.[table])) throw Error("配列がありません " + table);
    if (data[table].length > 100000) throw Error("件数の上限は各10万件です");
    const ids = new Set();references.set(table,ids);
    for (const row of data[table]) {
      if (!row || typeof row.id !== "string" || !row.id || ids.has(row.id))
        throw Error("IDが欠落または重複しています " + table);
      for (const key of ["createdAt", "updatedAt", "deletedAt"])
        if (
          row[key] != null &&
          (typeof row[key] !== "string" ||
            !Number.isFinite(Date.parse(row[key])))
        )
          throw Error("日時が不正です " + table + "." + key);
      ids.add(row.id);
    }
  }
  const has = (table, id) => references.get(table).has(id);
  const strings = (a) =>
    Array.isArray(a) && a.every((t) => typeof t === "string");
  for (const p of data.people)
    if (
      [
        "kana",
        "nick",
        "relation",
        "org",
        "role",
        "met",
        "metAt",
        "memo",
        "interests",
      ].some((k) => p[k] != null && typeof p[k] !== "string") ||
      ["fav", "archived"].some(
        (k) => p[k] != null && typeof p[k] !== "boolean",
      ) ||
      typeof p.name !== "string" ||
      !strings(p.tags)
    )
      throw Error("人物の形式が不正です");
  for (const c of data.categories)
    if (typeof c.name !== "string") throw Error("カテゴリーが不正です");
  for (const r of data.records) {
    if (
      typeof r.text !== "string" ||
      typeof r.at !== "string" ||
      !Number.isFinite(Date.parse(r.at)) ||
      !strings(r.people) ||
      !strings(r.tags) ||
      r.people.some((id) => !has("people", id)) ||
      (r.category && !has("categories", r.category)) ||
      r.legacy?.groupIds?.some((id) => !has("groups", id))
    )
      throw Error("会話の形式または関連付けが不正です");
  }
  for (const n of data.notes)
    if (
      typeof n.text !== "string" ||
      !strings(n.people) ||
      n.people.some((id) => !has("people", id)) ||
      (n.record && !has("records", n.record))
    )
      throw Error("メモの関連付けが不正です");
  for (const row of data.records) {
    for (const k of [
      "title",
      "guests",
      "place",
      "quote",
      "insight",
      "next",
      "category",
      "end",
    ])
      if (row[k] != null && typeof row[k] !== "string")
        throw Error("会話項目が不正です " + k);
    if (row.priority != null && !["0", "1", "2"].includes(row.priority))
      throw Error("重要度が不正です");
  }
  for (const d of data.drafts)
    if (
      !d.form ||
      !strings(d.form.people) ||
      d.form.people.some((id) => !has("people", id)) ||
      ["at", "atLocal", "end", "endLocal"].some(
        (k) =>
          d.form[k] != null &&
          d.form[k] !== "" &&
          (typeof d.form[k] !== "string" ||
            !Number.isFinite(Date.parse(d.form[k]))),
      ) ||
      d.form.at == null ||
      !strings(d.form.tags) ||
      typeof d.form.text !== "string"
    )
      throw Error("下書きが不正です");
  if (
    data.settings.some(
      (s) => s.id !== "theme" || !["system", "light", "dark"].includes(s.value),
    )
  )
    throw Error("未対応の設定です");
  return data;
}
export function importPlan(current, incoming, mode) {
  const changes = [];
  for (const table of tables) {
    const old = new Map(current[table].map((r) => [r.id, r]));
    for (const row of incoming[table]) {
      const existing = old.get(row.id);
      old.delete(row.id);
      if (!existing || mode !== "add")
        changes.push({
          table,
          preserveTime: true,
          row: { ...row, revision: existing?.revision || 0 },
        });
    }
    if (mode === "replace")
      for (const row of old.values())
        if (table !== "settings" || row.id === "theme")
          changes.push({ table, row, remove: true });
  }
  return changes;
}
