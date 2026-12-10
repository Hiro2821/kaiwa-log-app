import { tables, now } from "./model.js";
export const account = JSON.parse(
  sessionStorage.getItem("conversation.v2.account") || "null",
);
const cloudStores = ["queue", "bases", "conflicts", "cursor"];
const synced = ["records", "people", "notes", "categories", "groups"];
let connection;
function open() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const req = indexedDB.open(
      "conversation-private-archive-v2" +
        (account ? "::" + account.host + "::" + account.id : ""),
      1,
    );
    req.onupgradeneeded = () =>
      [...tables, ...cloudStores].forEach((t) =>
        req.result.createObjectStore(t, { keyPath: "id" }),
      );
    req.onerror = () => {
      connection = null;
      reject(req.error);
    };
    req.onblocked = () => window.dispatchEvent(new Event("dbblocked"));
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        connection = null;
        window.dispatchEvent(new Event("dbblocked"));
      };
      db.onclose = () => {
        connection = null;
      };
      resolve(db);
    };
  });
  return connection;
}
export async function snapshot() {
  const db = await open(),
    tx = db.transaction(tables),
    out = {};
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(out);
    tx.onabort = () => reject(tx.error);
    tables.forEach((k) => {
      const r = tx.objectStore(k).getAll();
      r.onsuccess = () => (out[k] = r.result);
    });
  });
}
// Compare revisions inside the same transaction as all related writes.
export async function commit(changes, remote = false, expected = null) {
  if (!changes.length) return;
  const relations = ["people", "records", "categories", "notes"];
  const checkLinks =
    !remote && changes.some((c) => relations.includes(c.table));
  const db = await open(),
    tx = db.transaction(
      [
        ...new Set([
          ...changes.map((c) => c.table),
          ...(expected ? tables : []),
          "queue",
          ...(checkLinks ? relations : []),
        ]),
      ],
      "readwrite",
    );
  let remaining = changes.length;
  function validateLinks() {
    if (!checkLinks) return;
    const all = {};
    let reads = relations.length;
    for (const table of relations) {
      const store = tx.objectStore(table);
      const req =
        table === "people" || table === "categories"
          ? store.getAllKeys()
          : store.getAll();
      req.onsuccess = () => {
        all[table] = req.result;
        if (--reads) return;
        const people = new Set(all.people),
          categories = new Set(all.categories),
          records = new Set(all.records.map((r) => r.id));
        const invalid =
          all.records.some(
            (r) =>
              r.people.some((id) => !people.has(id)) ||
              (r.category && !categories.has(r.category)),
          ) ||
          all.notes.some(
            (n) =>
              n.people.some((id) => !people.has(id)) ||
              (n.record && !records.has(n.record)),
          );
        if (invalid) {
          reason = new Error(
            "関連する人物・記録が変更されました。画面を開き直してください。",
          );
          tx.abort();
        }
      };
    }
  }
  let reason;
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(reason || tx.error);
    if (expected)
      for (const table of tables) {
        const read = tx.objectStore(table).getAll();
        read.onsuccess = () => {
          if (JSON.stringify(read.result) !== JSON.stringify(expected[table])) {
            reason = Error(
              "バックアップ後に変更されました。再確認してください",
            );
            tx.abort();
          }
        };
      }
    for (const { table, row, remove, verify, preserveTime } of changes) {
      const store = tx.objectStore(table),
        read = store.get(row.id);
      read.onsuccess = () => {
        const old = read.result;
        if (
          (old?.mutationId ?? old?.revision ?? 0) !==
          (row.mutationId ?? row.revision ?? 0)
        ) {
          reason = new Error(
            "別の画面で更新されました。入力を控えてから開き直してください。",
          );
          tx.abort();
          return;
        }
        if (verify) {
          if (!--remaining) validateLinks();
          return;
        }
        const saved = {
          ...row,
          createdAt: row.createdAt || now(),
          updatedAt: preserveTime && row.updatedAt ? row.updatedAt : now(),
          revision: (old?.revision || 0) + 1,
        };
        if (account && !remote && synced.includes(table)) {
          tx.objectStore("queue").put({
            id: JSON.stringify([table, row.id]),
            table,
            item: row.id,
            body: remove ? null : saved,
            mutationId: crypto.randomUUID(),
          });
        }
        if (remove) store.delete(row.id);
        else store.put(saved);
        if (!--remaining) validateLinks();
      };
    }
  });
}

export async function acknowledge(q, version) {
  const db = await open(),
    tx = db.transaction(["queue", "bases"], "readwrite");
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
    const bases = tx.objectStore("bases"),
      queue = tx.objectStore("queue"),
      base = bases.get(q.id);
    base.onsuccess = () => {
      if ((base.result?.version || 0) < version)
        bases.put({
          id: q.id,
          version,
          revision: (base.result?.revision || 0) + 1,
        });
    };
    const current = queue.get(q.id);
    current.onsuccess = () => {
      const row = current.result;
      if (
        row &&
        (row.mutationId ?? row.revision) === (q.mutationId ?? q.revision)
      )
        queue.delete(q.id);
    };
  });
}
export async function cloudRows(table) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(table).objectStore(table).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Read queue and base from one snapshot. A second tab may already have acknowledged the change.
export async function pendingWrite(id) {
  const db = await open();
  const tx = db.transaction(["queue", "bases", "conflicts"]);
  const result = {};
  return new Promise((resolve, reject) => {
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve(result);
    for (const key of ["queue", "bases", "conflicts"]) {
      const req = tx.objectStore(key).get(id);
      req.onsuccess = () => {
        result[key] = req.result;
      };
    }
  });
}
