// Opening with no version avoids upgrades. Abort creation if the old DB is absent.
export async function readLegacy() {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("kaiwa-log-db");
    req.onupgradeneeded = () => req.transaction.abort();
    req.onblocked = () =>
      reject(Error("旧アプリのほかのタブを閉じてください。"));
    req.onerror = () =>
      reject(
        Error(
          "この環境では旧DBを読み取れません。旧版のJSONを指定してください。",
        ),
      );
    req.onsuccess = () => resolve(req.result);
  });
  try {
    if (![1, 2].includes(db.version)) throw Error("未対応の旧DBバージョンです");
    if (
      !["records", "people", "groups", "settings"].every((k) =>
        db.objectStoreNames.contains(k),
      ) ||
      db.objectStoreNames.length !== 4
    )
      throw Error("旧DBの構造が異なります。旧版からJSONを書き出してください");
    const stores = ["records", "people", "groups", "settings"],
      tx = db.transaction(stores, "readonly");
    for (const k of stores)
      if (tx.objectStore(k).keyPath !== (k === "settings" ? "key" : "id"))
        throw Error("旧DBの主キーが異なります。旧版JSONを使用してください");
    const result = {
      appName: "kaiwa-log",
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
    };
    await Promise.all(
      stores.map(
        (k) =>
          new Promise((resolve, reject) => {
            const r = tx.objectStore(k).getAll();
            r.onsuccess = () => {
              result[k] = r.result;
              resolve();
            };
            r.onerror = () => reject(r.error);
          }),
      ),
    );
    return result;
  } finally {
    db.close();
  }
}
