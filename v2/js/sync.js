import {
  account,
  cloudRows,
  commit,
  snapshot,
  acknowledge,
  pendingWrite,
} from "./db.js";
import { field } from "./ui.js";
import { download, validate, backup } from "./backup.js";
const prefix = "conversation.v2.",
  authKey = prefix + "account";
const get = (k) => JSON.parse(sessionStorage.getItem(prefix + k) || "null");
const set = (k, v) => sessionStorage.setItem(prefix + k, JSON.stringify(v));
let running = false,
  state = "待機中",
  delay = 5000,
  timer;
function report(text) {
  state = text;
  const el = document.querySelector("#syncState");
  if (el) el.textContent = state;
}
async function api(host, path, key, body, token) {
  const res = await fetch("https://" + host + path, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: key,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) throw Error("クラウド接続エラー HTTP " + res.status);
  return res.json();
}
const read = async (table, id) =>
  (await cloudRows(table)).find((r) => r.id === id);
const put = (table, old, props) => ({ table, row: { ...old, ...props } });
async function sync() {
  report("同期中");
  if (navigator.locks)
    return navigator.locks.request(
      "conversation-sync-" + account.host + account.id,
      { ifAvailable: true },
      (lock) => lock ? synchronize() : report("別タブで同期中"),
    );
  return synchronize();
}
async function synchronize() {
  if (running || !account) return;
  running = true;
  clearTimeout(timer);
  try {
    report("同期中");
    const { host, key } = account;
    let token = get("session");
    if (!token) throw Error("再ログインが必要です");
    if (token.expires_at * 1000 < Date.now() + 60000) {
      token = await api(host, "/auth/v1/token?grant_type=refresh_token", key, {
        refresh_token: token.refresh_token,
      });
      if (token.user.id !== account.id)
        throw Error("認証情報を確認してください");
      set("session", token);
    }
    const request = (path, body) =>
      api(host, path, key, body, token.access_token);
    const cursor = await read("cursor", "pull");
    let pos = cursor?.position || 0;
    const incoming = new Map();
    for (;;) {
      const batch = await request(
        "/rest/v1/conversation_changes?select=bucket,item,version,sequence,payload&sequence=gt." +
          pos +
          "&order=sequence.asc&limit=100",
      );
      for (const remote of batch) {
        const { bucket: table, item, version, payload } = remote,
          id = JSON.stringify([table, item]);
        if (
          !["records", "people", "groups", "notes", "categories"].includes(
            table,
          ) ||
          typeof item !== "string" ||
          !item ||
          !Number.isSafeInteger(version) ||
          version < 1 ||
          !Number.isSafeInteger(remote.sequence) ||
          remote.sequence <= pos ||
          (payload !== null && payload?.id !== item)
        )
          throw Error("同期形式が不正です");
        incoming.set(id, remote);
        pos = remote.sequence;
        if (incoming.size > 100000) throw Error("同期件数が上限を超えました");
      }
      if (batch.length < 100) break;
    }
    const original = await snapshot(),
      projected = backup(original).data;
    const maps = Object.fromEntries(
      ["records", "people", "notes", "groups", "categories"].map((k) => [
        k,
        new Map(projected[k].map((r) => [r.id, r])),
      ]),
    );
    const operations = [];
    for (const [id, remote] of incoming) {
      const { bucket: table, item, version, payload } = remote;
      const base = await read("bases", id);
      if (version > (base?.version || 0)) {
        if (payload === null) maps[table].delete(item);
        else maps[table].set(item, payload);
        const conflict = await read("conflicts", id);
        const queued = await read("queue", id),
          changes = [put("bases", base, { id, version })];
        if (queued || conflict) {
          const earlier = conflict
            ? [
                ...(conflict.earlier || []),
                { local: conflict.local, remote: conflict.remote },
              ]
            : [];
          changes.push(
            put("conflicts", conflict, {
              id,
              local: queued ? queued.body : conflict.local,
              remote: payload,
              earlier,
              table,
              item,
            }),
          );
          if (queued)
            changes.push({ table: "queue", row: queued, remove: true });
        } else {
          changes.push({ table: "queue", row: { id }, verify: true });
          const local = (await snapshot())[table].find((r) => r.id === item);
          if (payload || local)
            changes.push({
              table,
              preserveTime: true,
              row: { ...payload, id: item, revision: local?.revision || 0 },
              remove: !payload,
            });
        }
        operations.push(...changes);
      }
    }
    if (operations.length) {
      for (const table of Object.keys(maps))
        projected[table] = Array.from(maps[table].values());
      validate(projected);
      const applied = backup(original).data;
      for (const table of Object.keys(maps)) {
        const items = new Map(applied[table].map((r) => [r.id, r]));
        for (const op of operations.filter((op) => op.table === table)) {
          if (op.remove) items.delete(op.row.id);
          else items.set(op.row.id, op.row);
        }
        applied[table] = Array.from(items.values());
      }
      validate(applied);
      await commit(operations, true, original);
      window.dispatchEvent(new Event("conversation-synced"));
    }
    for (const entry of await cloudRows("queue")) {
      const { queue: q, bases: base, conflicts } = await pendingWrite(entry.id);
      if (!q || conflicts) continue;
      const version = await request("/rest/v1/rpc/conversation_write", {
        b: q.table,
        i: q.item,
        base: base?.version || 0,
        body: q.body,
      });
      if (version === -1)
        throw Error("同時更新を検出しました。再同期で競合版を取り込みます");
      if (version !== (base?.version || 0) + 1) throw Error("同期版が不正です");
      await acknowledge(q, version);
    }
    await commit(
      [
        put("cursor", cursor, {
          id: "pull",
          position: pos,
          time: new Date().toISOString(),
        }),
      ],
      true,
    );
    const conflicts = await cloudRows("conflicts");
    report(
      conflicts.length
        ? "競合 " + conflicts.length + " 件（両版を保持）"
        : "同期済み " + new Date().toLocaleTimeString("ja-JP"),
    );
    delay = 15000;
  } catch (err) {
    report("同期待機 " + err.message);
    delay = Math.min(delay * 2, 120000);
  } finally {
    running = false;
    timer = setTimeout(sync, delay);
  }
}
if (account) {
  window.addEventListener("online", sync);
  timer = setTimeout(sync, 2000);
}
export function cloudControls(el, message) {
  el.innerHTML =
    "<h2>クラウド同期</h2><p>任意設定です。有効にすると Supabase に会話内容が保存されます。アカウント別の保存領域を開きます。</p>" +
    (account
      ? '<p id="syncState"></p><button id="sync">同期する</button> <button id="conflicts">競合版を保存</button> <button id="resolve">競合を解決</button> <button id="logout">ログアウト</button>'
      : "<details><summary>設定済みのプロジェクトにログイン</summary><form>" +
        field(
          "host",
          "プロジェクトのホスト名（xxxx.supabase.co）",
          "",
          "text",
          true,
        ) +
        field(
          "key",
          "公開用 publishable キー（sb_publishable_）",
          "",
          "text",
          true,
        ) +
        field("email", "メール", "", "email", true) +
        field("password", "パスワード", "", "password", true) +
        "<button>ログイン</button></form></details>");
  if (account) {
    report(state);
    read("cursor", "pull").then((c) => {
      if (c && state === "待機中")
        report("最終同期 " + new Date(c.time).toLocaleString("ja-JP"));
    });
    el.querySelector("#sync").onclick = sync;
    el.querySelector("#conflicts").onclick = async () => {
      const conflicts = await cloudRows("conflicts");
      if (conflicts.length) download({ conflicts });
      else message("競合はありません");
    };
    el.querySelector("#resolve").onclick = async () => {
      const [c] = await cloudRows("conflicts");
      if (!c) {
        message("競合はありません");
        return;
      }
      download({ conflict: c });
      const local = (await snapshot())[c.table].find(
        (row) => row.id === c.item,
      );
      const choice = prompt(
        "両方の版を書き出しました。端末版を使う場合は「端末」、クラウド版を使う場合は「クラウド」と入力してください。",
      );
      if (!["端末", "クラウド"].includes(choice)) return;
      const selected = choice === "端末" ? local : c.remote;
      await commit([
        { table: "conflicts", row: c, remove: true },
        {
          table: c.table,
          row: { ...selected, id: c.item, revision: local?.revision || 0 },
          remove: !selected,
        },
      ]);
      sync();
    };
    el.querySelector("#logout").onclick = async () => {
      if (!confirm("この端末のアカウント用データを残してログアウトしますか？"))
        return;
      const token = get("session");
      sessionStorage.removeItem(authKey);
      sessionStorage.removeItem(prefix + "session");
      if (token)
        fetch("https://" + account.host + "/auth/v1/logout?scope=local", {
          method: "POST",
          headers: {
            apikey: account.key,
            Authorization: "Bearer " + token.access_token,
          },
          keepalive: true,
        }).catch(() => {});
      location.reload();
    };
    return;
  }
  el.querySelector("form").onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements,
      host = f.host.value.trim(),
      key = f.key.value.trim();
    if (
      !/^[a-z0-9]+\.supabase\.co$/.test(host) ||
      !key.startsWith("sb_publishable_")
    ) {
      message("ホスト名と公開キーを確認してください");
      return;
    }
    const token = await api(host, "/auth/v1/token?grant_type=password", key, {
      email: f.email.value,
      password: f.password.value,
    });
    set("session", token);
    set("account", { host, key, id: token.user.id });
    location.reload();
  };
}
