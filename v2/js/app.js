import { encrypt, decrypt } from "./cipher.js";
import { readLegacy } from "./migration.js";
import {
  APP,
  blank,
  uuid,
  now,
  localDate,
  dateInput,
  normalize,
  tags,
  title,
  counts,
  active,
  search,
} from "./model.js";
import { snapshot, commit } from "./db.js";
import { backup, download, parse, importPlan } from "./backup.js";
import {
  e,
  link,
  field,
  select,
  check,
  panel,
  empty,
  importance,
} from "./ui.js";
import { lockControls, lockGate } from "./lock.js";
const app = document.querySelector("#app"),
  nav = document.querySelector("#nav"),
  status = document.querySelector("#status");
let data = blank(),
  seq = 0,
  noticeTimer;
const $ = (s) => app.querySelector(s);
const idPath = (id) => encodeURIComponent(id);
const name = (id) => data.people.find((p) => p.id === id)?.name || "未指定";
const cat = (id) => data.categories.find((c) => c.id === id)?.name || "未分類";
const rows = () => active(data);
const categories = () =>
  data.categories
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((c) => [c.id, c.name]);
const value = (form) => Object.fromEntries(new FormData(form));
const button = (id, label) =>
  `<button type="button" id="${id}">${e(label)}</button>`;
const actions = (...a) => '<div class="actions">' + a.join("") + "</div>";
const metric = (l, v) =>
  `<div class="metric"><small>${e(l)}</small><b>${e(v)}</b></div>`;
const recordLink = (r, s) =>
  `<a class="row" href="#/view/${e(idPath(r.id))}"><small>${e(localDate(r.at))} · ${e([...r.people.map(name), r.guests].filter(Boolean).join("、") || "参加者未指定")} · ${e(cat(r.category))}</small><strong>${e(title(r))}</strong>${e(s ?? r.text.slice(0, 85))}<small>${e(r.tags.join(" · "))} ${e(importance[Number(r.priority)]?.[1] || "")} ${r.fav ? "★" : ""}</small></a>`;
const list = (rs) =>
  rs.map((r) => recordLink(r)).join("") || empty("会話はまだありません。");
const head = (l) => "<h1>" + e(l) + "</h1>";
const change = (table, row, remove = false) => ({ table, row, remove });
function message(m) {
  status.textContent = m;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (status.textContent = ""), 4500);
}
async function save(changes, path) {
  await commit(changes);
  message("保存しました");
  if (path !== undefined && location.hash !== "#/" + path)
    location.hash = "#/" + path;
  else await render();
}
window.addEventListener("unhandledrejection", (ev) => {
  message("処理に失敗しました。" + (ev.reason?.message || ""));
  ev.preventDefault();
});
window.addEventListener("dbblocked", () =>
  message("他のタブを閉じて再読み込みしてください。"),
);
document.querySelector("#brand").textContent = APP;
document.title = APP;
const routes = [
  ["", "ホーム"],
  ["people", "人物"],
  ["new", "記録"],
  ["search", "検索"],
  ["settings", "設定"],
  ["timeline", "タイムライン"],
  ["calendar", "カレンダー"],
  ["stats", "統計"],
  ["favorites", "お気に入り"],
];
function theme() {
  const v = data.settings.find((x) => x.id === "theme")?.value;
  document.documentElement.dataset.theme =
    v === "dark" ||
    ((!v || v === "system") &&
      matchMedia("(prefers-color-scheme:dark)").matches)
      ? "dark"
      : "light";
}
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", theme);
async function render() {
  const gen = ++seq;
  const next = await snapshot();
  if (gen !== seq) return;
  data = next;
  theme();
  if (lockGate(data, app, render)) {
    nav.replaceChildren();
    status.textContent = "";
    return;
  }
  const [path, query = ""] = location.hash.slice(2).split(/\?(.*)/s),
    params = new URLSearchParams(query);
  let [route = "", raw = "", action] = path.split("/"),
    id = decodeURIComponent(raw);
  if (route === "record") {
    route = raw === "new" ? "new" : action === "edit" ? "edit" : "view";
    if (raw === "new") id = params.get("personId") || "";
  }
  if (route === "people" && id) route = "person";
  nav.innerHTML = routes
    .map(
      ([r, l], i) =>
        `<a href="#/${r}" class="${i > 4 ? "extra" : ""}" ${r === route ? 'aria-current="page"' : ""}>${l}</a>`,
    )
    .join("");
  const pages = {
    "": home,
    people,
    person,
    profile,
    new: editor,
    edit: editor,
    view: detail,
    search: browse,
    timeline: browse,
    favorites: browse,
    calendar,
    stats,
    settings,
    trash,
    taxonomy,
    groups: () => {
      const group = data.groups.find((g) => g.id === id);
      app.innerHTML = group
        ? head(group.name) +
          list(rows().filter((r) => r.legacy?.groupIds?.includes(id)))
        : head("旧グループ") +
          data.groups
            .map((g) => link("groups/" + idPath(g.id), g.name))
            .join("");
    },
    note: () => {
      const n = data.notes.find((n) => n.id === id);
      app.innerHTML =
        head("次回話したいこと") +
        (n ? notes([n]) + noteLinks(n) : empty("メモがありません"));
    },
  };
  (Object.hasOwn(pages, route) ? pages[route] : home)(id, route);
  const from = params.get("from") || "";
  const back =
    from === "people"
      ? "people"
      : from.startsWith("person:")
        ? "person/" + idPath(from.slice(7))
        : from.startsWith("group:")
          ? "groups/" + idPath(from.slice(6))
          : from.startsWith("search:")
            ? "search?q=" + encodeURIComponent(from.slice(7))
            : "";
  if (from) app.insertAdjacentHTML("beforeend", link(back, "戻る"));
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", render);
window.addEventListener("conversation-synced", () => {
  message("別端末の変更を受信しました。画面を開き直すと反映されます。");
});
window.addEventListener("archive-lock", () => {
  seq++;
  app.replaceChildren();
  nav.replaceChildren();
  status.textContent = "";
  render();
});
function home() {
  const rs = rows(),
    pending = data.notes.filter((n) => !n.done);
  app.innerHTML = `<div class="hero"><div><small>${e(new Date().toLocaleDateString("ja-JP", { dateStyle: "full" }))}</small>${head(APP)}</div>${link("new", "＋ 会話を記録")}</div><div class="stats">${metric("会話記録", rs.length)}${metric("登録人物", data.people.length)}${metric("次回のメモ", pending.length)}</div><div class="grid">${panel("最近の会話", list(rs.slice(0, 5)) + link("timeline", "タイムラインへ"))}${panel("次回話したいこと", notes(pending.slice(0, 6)) || empty("未完了のメモはありません。"))}</div>${actions(link("calendar", "カレンダー"), link("stats", "統計"), link("favorites", "お気に入り"))}`;
  if (rs.length)
    app.insertAdjacentHTML(
      "beforeend",
      '<p class="muted">端末の記録は定期的にバックアップしてください。 ' +
        link("settings", "バックアップ設定", "") +
        "</p>",
    );
}
function noteLinks(n) {
  return actions(
    ...n.people.map((id) => link("person/" + idPath(id), name(id))),
    ...(n.record ? [link("view/" + idPath(n.record), "関連会話")] : []),
  );
}
function notes(ns) {
  return ns
    .map(
      (n) =>
        `<div class="row"><small>${e(n.people.map(name).join("、"))} ${e(n.due)} ${e(n.priority)}</small><label class="check"><input type="checkbox" data-note="${e(n.id)}" ${n.done ? "checked" : ""}>${e(n.text)}</label></div>`,
    )
    .join("");
}
app.addEventListener("change", async (ev) => {
  if (ev.target.dataset.note) {
    const n = data.notes.find((x) => x.id === ev.target.dataset.note);
    await save([change("notes", { ...n, done: ev.target.checked })]);
  }
});
function people() {
  app.innerHTML =
    head("人物") +
    actions(link("profile", "＋ 人物を追加")) +
    panel(
      "人物一覧",
      field("q", "名前・関係性・タグを検索") +
        select("relation", "関係性", [
          ["", "すべて"],
          ...[
            ...new Set(data.people.map((p) => p.relation).filter(Boolean)),
          ].map((v) => [v, v]),
        ]) +
        select("tag", "タグ", [
          ["", "すべて"],
          ...allTags().map((v) => [v, v]),
        ]) +
        select("sort", "並び順", [
          ["name", "名前順"],
          ["last", "最終会話日順"],
          ["count", "会話回数順"],
          ["created", "登録日順"],
          ["fav", "お気に入り優先"],
        ]) +
        '<div id="peopleRows"></div>',
    );
  function draw() {
    const q = normalize($("[name=q]").value),
      sort = $("[name=sort]").value;
    const conversations = rows();
    const entries = data.people
      .map((p) => ({
        p,
        rs: conversations.filter((r) => r.people.includes(p.id)),
      }))
      .filter(
        ({ p }) =>
          (!$("[name=relation]").value ||
            p.relation === $("[name=relation]").value) &&
          (!$("[name=tag]").value || p.tags.includes($("[name=tag]").value)),
      )
      .filter(({ p }) =>
        normalize(
          [p.name, p.kana, p.nick, p.relation, ...p.tags].join(" "),
        ).includes(q),
      );
    entries.sort((a, b) =>
      sort === "count"
        ? b.rs.length - a.rs.length
        : sort === "fav"
          ? Number(!!b.p.fav) - Number(!!a.p.fav)
          : sort === "last"
            ? (b.rs[0]?.at || "").localeCompare(a.rs[0]?.at || "")
            : sort === "created"
              ? b.p.createdAt.localeCompare(a.p.createdAt)
              : a.p.name.localeCompare(b.p.name, "ja"),
    );
    $("#peopleRows").innerHTML =
      "<table><tr><th>名前</th><th>関係性</th><th>回数</th><th>最終会話日</th></tr>" +
      entries
        .map(
          ({ p, rs }) =>
            `<tr><td>${link("person/" + idPath(p.id), (p.fav ? "★ " : "") + p.name + (p.archived ? "（保管）" : ""), "")}</td><td>${e(p.relation)}</td><td>${rs.length}</td><td>${rs[0] ? localDate(rs[0].at) : "—"}</td></tr>`,
        )
        .join("") +
      "</table>";
  }
  app.querySelectorAll("input,select").forEach((el) => (el.oninput = draw));
  draw();
}
const profileFields = [
  ["name", "名前"],
  ["kana", "読み仮名"],
  ["nick", "ニックネーム"],
  ["relation", "関係性"],
  ["org", "所属"],
  ["role", "役職"],
  ["met", "出会った日", "date"],
  ["metAt", "出会った場所"],
  ["memo", "プロフィールメモ", "area"],
  ["interests", "興味・関心"],
];
function profile(id) {
  const p = data.people.find((p) => p.id === id) || { id: uuid(), tags: [] };
  app.innerHTML =
    head(id ? "人物を編集" : "人物を追加") +
    "<form><section>" +
    profileFields
      .map(([k, l, t]) => field(k, l, p[k], t, k === "name"))
      .join("") +
    field("tags", "タグ（読点区切り）", p.tags.join("、")) +
    check("fav", "お気に入り", p.fav) +
    check("archived", "アーカイブ", p.archived) +
    '<button class="primary">保存</button></section></form>';
  $("form").onsubmit = async (ev) => {
    ev.preventDefault();
    const v = value(ev.target);
    if (!v.name.trim()) {
      message("名前を入力してください");
      return;
    }
    await save(
      [
        change("people", {
          ...p,
          ...v,
          name: v.name.trim(),
          tags: tags(v.tags),
          fav: !!v.fav,
          archived: !!v.archived,
        }),
      ],
      "person/" + idPath(p.id),
    );
  };
}
function person(id) {
  const p = data.people.find((p) => p.id === id);
  if (!p) return people();
  const rs = rows().filter((r) => r.people.includes(id)),
    ns = data.notes.filter((n) => n.people.includes(id));
  app.innerHTML =
    head(p.name) +
    actions(
      link("profile/" + idPath(id), "編集"),
      link("new/" + idPath(id), "＋ 会話を記録"),
    ) +
    '<div class="split">' +
    panel(
      "プロフィール",
      profileFields
        .slice(1)
        .filter(([k]) => p[k])
        .map(([k, l]) => `<p><small>${l}</small><br>${e(p[k])}</p>`)
        .join("") +
        e(p.tags.join(" · ")) +
        personStats(rs),
    ) +
    "<div>" +
    panel("前回の会話", previous(rs[0])) +
    panel(
      "会話履歴",
      link("search/" + idPath(id), "履歴を絞り込む") + list(rs),
    ) +
    "</div></div>" +
    panel(
      "次回話したいこと",
      notes(ns) +
        "<form>" +
        field("text", "新しいメモ", "", "text", true) +
        field("due", "予定日", "", "date") +
        select("priority", "優先度", [
          ["通常", "通常"],
          ["高", "高"],
        ]) +
        "<button>メモを追加</button></form>",
    ) +
    button("remove", "人物を削除");
  $("form").onsubmit = async (ev) => {
    ev.preventDefault();
    await save([
      change("notes", {
        ...value(ev.target),
        id: uuid(),
        people: [id],
        done: false,
      }),
    ]);
  };
  if (matchMedia("(min-width:951px)").matches) {
    const wrapper = document.createElement("div");
    wrapper.className = "master-detail";
    const side = document.createElement("section");
    side.innerHTML =
      "<h2>人物一覧</h2>" +
      data.people
        .map((x) => link("person/" + idPath(x.id), x.name, "row"))
        .join("");
    const article = document.createElement("article");
    article.append(...app.childNodes);
    wrapper.append(side, article);
    app.append(wrapper);
  }
  $("#remove").onclick = async () => {
    if (
      !confirm(
        "人物を削除しますか？ 会話とメモは保持し、人物との関連だけを解除します。",
      )
    )
      return;
    await save(
      [
        change("people", p, true),
        ...data.drafts.filter(d=>d.form.people.includes(id)).map(d=>change("drafts",{...d,form:{...d.form,people:d.form.people.filter(x=>x!==id)}})),
        ...["records", "notes"].flatMap((t) =>
          data[t]
            .filter((r) => r.people.includes(id))
            .map((r) =>
              change(t, { ...r, people: r.people.filter((x) => x !== id) }),
            ),
        ),
      ],
      "people",
    );
  };
}
const previous = (r) =>
  r
    ? recordLink(r) +
      [r.quote, r.next]
        .filter(Boolean)
        .map((s) => "<p>" + e(s) + "</p>")
        .join("")
    : empty("前回の会話はありません。");
function personStats(rs) {
  if (!rs.length) return empty("会話 0 件");
  const first = rs.at(-1).at,
    last = rs[0].at,
    days = (a, b) =>
      (Date.parse(localDate(a)) - Date.parse(localDate(b))) / 86400000;
  return (
    "<p>会話 " +
    rs.length +
    " 件<br>初回 " +
    localDate(first) +
    "<br>最終 " +
    localDate(last) +
    "（" +
    days(now(), last) +
    " 日前）" +
    (rs.length > 1
      ? "<br>平均間隔 " +
        (days(last, first) / (rs.length - 1)).toFixed(1) +
        " 日"
      : "") +
    "</p>" +
    bars(counts(rs, (r) => localDate(r.at).slice(0, 7)))
  );
}
function editor(id, route) {
  const editing = route === "edit",
    original = editing ? data.records.find((r) => r.id === id) : null;
  if (editing && !original) {
    app.textContent = "会話が見つかりません";
    return;
  }
  const key = route + "/" + id;
  let draft = data.drafts.find((d) => d.id === key);
  const day = /^\d{4}-\d\d-\d\d$/.test(id) ? id : null;
  const r = draft?.form ||
    original || {
      people: data.people.some((p) => p.id === id) ? [id] : [],
      at: day ? new Date(day + "T12:00").toISOString() : now(),
      tags: [],
    };
  app.innerHTML =
    head(editing ? "会話を編集" : "会話を記録") +
    "<form><section><fieldset><legend>参加人物</legend>" +
    data.people
      .filter((p) => !p.archived || r.people.includes(p.id))
      .map(
        (p) =>
          `<label class="check"><input type="checkbox" name="participants" value="${e(p.id)}" ${r.people.includes(p.id) ? "checked" : ""}>${e(p.name)}</label>`,
      )
      .join("") +
    empty("未指定のまま保存できます。") +
    '</fieldset><div id="previous"></div>' +
    field(
      "at",
      "会話日時",
      r.atLocal ?? dateInput(r.at),
      "datetime-local",
      true,
    ) +
    field("text", "会話内容", r.text, "area", true) +
    field("title", "タイトル", r.title) +
    "</section><details><summary>詳細項目</summary>" +
    field(
      "end",
      "終了日時",
      r.endLocal ?? (r.end ? dateInput(r.end) : ""),
      "datetime-local",
    ) +
    field("guests", "未登録の参加者（任意）", r.guests) +
    field("place", "場所", r.place) +
    select(
      "category",
      "カテゴリー",
      [["", "未分類"], ...categories()],
      r.category,
    ) +
    field("tags", "タグ（読点区切り）", r.tags.join("、")) +
    '<datalist id="tagList">' +
    allTags()
      .map((t) => '<option value="' + e(t) + '">')
      .join("") +
    "</datalist>" +
    field("quote", "印象に残った言葉", r.quote, "area") +
    field("insight", "気づき・感想", r.insight, "area") +
    field("next", "次回話したいこと", r.next, "area") +
    select("priority", "重要度", importance, r.priority) +
    check("fav", "お気に入り", r.fav) +
    '</details><div class="actions"><button class="primary" id="submit">会話を保存</button><small id="draftState" aria-live="polite"></small></div></form>';
  const form = $("form"),
    info = $("#draftState"),
    submit = $("#submit");
  form.elements.tags.setAttribute("list", "tagList");
  let pending = Promise.resolve(),
    saving = false;
  function read() {
    const fd = new FormData(form),
      v = Object.fromEntries(fd);
    delete v.participants;
    return {
      ...v,
      people: fd.getAll("participants"),
      atLocal: v.at,
      endLocal: v.end,
      tags: tags(v.tags),
      fav: !!v.fav,
    };
  }
  function context() {
    const people = read().people;
    $("#previous").innerHTML = people
      .map(
        (id) =>
          "<details><summary>" +
          e(name(id)) +
          "との前回の会話・メモ</summary>" +
          previous(
            rows().find((r) => r.id !== original?.id && r.people.includes(id)),
          ) +
          data.notes
            .filter((n) => !n.done && n.people.includes(id))
            .map((n) => "<p>" + e(n.text) + "</p>")
            .join("") +
          "</details>",
      )
      .join("");
  }
  context();
  if (draft) {
    info.textContent = "下書きを復元しました";
    const discard = document.createElement("button");
    discard.type = "button";
    discard.textContent = "下書きを破棄";
    discard.onclick = async () => {
      if (confirm("この下書きを破棄しますか？")) {
        await pending;
        await save([change("drafts", draft, true)]);
      }
    };
    info.after(discard);
  }
  form.oninput = (ev) => {
    if (saving) return;
    const v = read();
    if (ev.target.name === "participants") context();
    info.textContent = "下書き保存中…";
    pending = pending
      .then(async () => {
        const row = {
          ...draft,
          id: key,
          form: v,
          baseRevision: draft?.baseRevision ?? original?.revision ?? 0,
        };
        await commit([change("drafts", row)]);
        draft = { ...row, revision: (row.revision || 0) + 1 };
        info.textContent = "下書き保存済み";
      })
      .catch((err) => {
        info.textContent = "下書き保存失敗 " + err.message;
      });
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    if (saving) return;
    saving = true;
    submit.disabled = true;
    try {
      const v = read();
      if (!v.text.trim()) throw Error("会話内容を入力してください");
      await pending;
      if (editing && draft && draft.baseRevision !== original.revision)
        throw Error(
          "元の記録に別の更新があります。下書きを控えて競合を確認してください。",
        );
      const at =
          original && v.at === dateInput(original.at)
            ? original.at
            : new Date(v.at).toISOString(),
        end = v.end ? new Date(v.end).toISOString() : null;
      if (end && end < at) throw Error("終了日時が開始日時より前です");
      delete v.atLocal;
      delete v.endLocal;
      const row = { ...original, ...v, id: original?.id || uuid(), at, end };
      const changes = [change("records", row)];
      if (draft) changes.push(change("drafts", draft, true));
      if (v.next && v.next !== original?.next)
        changes.push(
          change("notes", {
            id: uuid(),
            record: row.id,
            people: v.people,
            text: v.next,
            done: false,
          }),
        );
      await save(changes, "view/" + idPath(row.id));
    } catch (err) {
      info.textContent = "保存失敗 " + err.message;
    } finally {
      saving = false;
      submit.disabled = false;
    }
  };
}
function detail(id) {
  const r = data.records.find((r) => r.id === id && !r.deletedAt);
  if (!r) {
    app.textContent = "会話が見つかりません";
    return;
  }
  app.innerHTML =
    "<small>" +
    e(new Date(r.at).toLocaleString("ja-JP")) +
    "</small>" +
    head(title(r)) +
    actions(...r.people.map((id) => link("person/" + idPath(id), name(id)))) +
    panel("会話内容", '<p class="body">' + e(r.text) + "</p>") +
    panel(
      "詳細",
      [
        ["終了", r.end && new Date(r.end).toLocaleString("ja-JP")],
        ["未登録の参加者", r.guests],
        ["場所", r.place],
        ["カテゴリー", cat(r.category)],
        ["タグ", r.tags.join("、")],
        ["重要度", importance[Number(r.priority) || 0]?.[1]],
        ["印象に残った言葉", r.quote],
        ["気づき", r.insight],
        ["次回話したいこと", r.next],
        ["旧版の要点", r.legacy?.keyPoints?.join("、")],
      ]
        .filter(([, v]) => v)
        .map(([l, v]) => "<p><small>" + l + "</small><br>" + e(v) + "</p>")
        .join(""),
    ) +
    actions(
      link("edit/" + idPath(id), "編集"),
      button("favorite", r.fav ? "★ お気に入りを解除" : "☆ お気に入りに追加"),
      button("delete", "ゴミ箱に移動"),
    );
  $("#favorite").onclick = () =>
    save([change("records", { ...r, fav: !r.fav })]);
  $("#delete").onclick = () => {
    if (confirm("この会話をゴミ箱に移動しますか？"))
      save([change("records", { ...r, deletedAt: now() })], "trash");
  };
}
function trash() {
  const rs = data.records.filter((r) => r.deletedAt);
  app.innerHTML =
    head("ゴミ箱") +
    panel(
      "削除した会話",
      rs
        .map(
          (r) =>
            '<div class="row">' +
            e(title(r)) +
            ` <button data-restore="${e(r.id)}">復元</button> <button data-remove="${e(r.id)}">完全削除</button></div>`,
        )
        .join("") || empty("ゴミ箱は空です。"),
    );
  app.querySelectorAll("[data-restore],[data-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        const id = b.dataset.restore || b.dataset.remove,
          r = rs.find((r) => r.id === id);
        if (b.dataset.restore)
          return save([change("records", { ...r, deletedAt: null })]);
        if (confirm("完全削除すると復元できません。続けますか？"))
          save([
            change("records", r, true),
            ...data.notes
              .filter((n) => n.record === id)
              .map((n) => change("notes", { ...n, record: null })),
          ]);
      }),
  );
}
function allTags() {
  return [
    ...new Set([...data.records, ...data.people].flatMap((r) => r.tags)),
  ].sort();
}
function browse(id, route) {
  const isTime = route === "timeline",
    fav = route === "favorites",
    rs = rows();
  app.innerHTML =
    head(isTime ? "タイムライン" : fav ? "お気に入り" : "全文検索") +
    (fav
      ? panel(
          "人物",
          actions(
            ...data.people
              .filter((p) => p.fav)
              .map((p) => link("person/" + idPath(p.id), p.name)),
          ),
        )
      : "") +
    "<form>" +
    field(
      "q",
      "キーワード",
      new URLSearchParams(location.hash.split("?")[1]).get("q") || "",
    ) +
    "<details><summary>絞り込み・並び順</summary>" +
    select("mode", "検索方法", [
      ["and", "すべて含む"],
      ["or", "いずれかを含む"],
    ]) +
    select(
      "person",
      "人物",
      [["", "すべて"], ...data.people.map((p) => [p.id, p.name])],
      id,
    ) +
    select("category", "カテゴリー", [["", "すべて"], ...categories()]) +
    select("tag", "タグ", [["", "すべて"], ...allTags().map((t) => [t, t])]) +
    field("from", "開始日", "", "date") +
    field("to", "終了日", "", "date") +
    select("priority", "重要度", [
      ["", "すべて"],
      ["high", "重要以上"],
      ...importance,
    ]) +
    check("fav", "お気に入りのみ", fav) +
    select("order", "並び順", [
      ["desc", "新しい順"],
      ["asc", "古い順"],
    ]) +
    (isTime
      ? select("group", "まとめ方", [
          ["month", "月別"],
          ["year", "年別"],
          ["day", "日別"],
          ["person", "人物別"],
          ["category", "カテゴリー別"],
        ])
      : "") +
    '</details></form><div id="result"></div>';
  const f = $("form");
  let limit = 50;
  function draw() {
    const v = value(f);
    const hits = [];
    for (const r of v.order === "asc" ? [...rs].reverse() : rs) {
      const day = localDate(r.at);
      if (
        (v.person && !r.people.includes(v.person)) ||
        (v.category && r.category !== v.category) ||
        (v.tag && !r.tags.includes(v.tag)) ||
        (v.from && day < v.from) ||
        (v.to && day > v.to) ||
        (v.fav && !r.fav) ||
        (v.priority === "high"
          ? Number(r.priority || 0) < 1
          : v.priority && (r.priority || "0") !== v.priority)
      )
        continue;
      const s = search(r, data, v.q, v.mode === "or");
      if (s !== null) hits.push([r, s]);
    }
    const groups = new Map();
    for (const [r, s] of hits.slice(0, limit)) {
      const date = localDate(r.at),
        keys = !isTime
          ? ["会話"]
          : v.group === "person"
            ? r.people.length
              ? r.people.map(name)
              : ["未指定"]
            : [
                v.group === "category"
                  ? cat(r.category)
                  : date.slice(0, { year: 4, month: 7, day: 10 }[v.group]),
              ];
      for (const k of keys)
        groups.set(k, (groups.get(k) || "") + recordLink(r, s));
    }
    const terms = normalize(v.q).trim().split(/\s+/).filter(Boolean);
    const profiles =
      route === "search" &&
      terms.length &&
      !v.from &&
      !v.to &&
      !v.category &&
      !v.priority
        ? data.people.filter((p) => {
            if (
              (v.person && p.id !== v.person) ||
              (v.fav && !p.fav) ||
              (v.tag && !p.tags.includes(v.tag))
            )
              return false;
            const values = normalize(
              [p.name, p.kana, p.nick, p.memo].join(" "),
            );
            return v.mode === "or"
              ? terms.some((t) => values.includes(t))
              : terms.every((t) => values.includes(t));
          })
        : [];
    const matches =
      route === "search" && terms.length
        ? data.notes.filter(
            (n) =>
              (!v.person || n.people.includes(v.person)) &&
              ((!v.category &&
                !v.tag &&
                !v.from &&
                !v.to &&
                !v.priority &&
                !v.fav) ||
                hits.some(([r]) => r.id === n.record)) &&
              (v.mode === "or"
                ? terms.some((t) => normalize(n.text).includes(t))
                : terms.every((t) => normalize(n.text).includes(t))),
          )
        : [];
    $("#result").innerHTML =
      (matches.length
        ? panel(
            "次回話したいこと",
            matches
              .map((n) => link("note/" + idPath(n.id), n.text) + noteLinks(n))
              .join(""),
          )
        : "") +
      (profiles.length
        ? panel(
            "人物",
            profiles
              .map((p) => link("person/" + idPath(p.id), p.name))
              .join(" "),
          )
        : "") +
      "<p>" +
      hits.length +
      " 件</p>" +
      [...groups].map(([k, v]) => panel(k, v)).join("") +
      (hits.length > limit ? button("more", "さらに表示") : "");
    if ($("#more"))
      $("#more").onclick = () => {
        limit += 50;
        draw();
      };
  }
  f.onsubmit = (ev) => ev.preventDefault();
  f.oninput = (ev) => {
    if (!ev.isComposing) {
      limit = 50;
      draw();
    }
  };
  f.oncompositionend = draw;
  draw();
}
function bars(entries) {
  const max = Math.max(1, ...entries.map((x) => x[1]));
  return entries
    .map(
      ([k, v]) =>
        `<div>${e(k)} · ${v} 件<progress class="bar" value="${v}" max="${max}"></progress></div>`,
    )
    .join("");
}
function stats() {
  const rs = rows(),
    d = new Date(),
    today = localDate(d);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const monday = localDate(d);
  d.setDate(d.getDate() + 7);
  const next = localDate(d);
  app.innerHTML =
    head("統計") +
    '<div class="stats">' +
    metric("総会話数", rs.length) +
    metric("登録人物", data.people.length) +
    metric(
      "今週",
      rs.filter((r) => localDate(r.at) >= monday && localDate(r.at) < next)
        .length,
    ) +
    "</div>" +
    metric(
      "今月",
      rs.filter((r) => localDate(r.at).startsWith(today.slice(0, 7))).length,
    ) +
    '<div class="grid">' +
    [
      ["月別", counts(rs, (r) => localDate(r.at).slice(0, 7))],
      ["年別", counts(rs, (r) => localDate(r.at).slice(0, 4))],
      ["カテゴリー別", counts(rs, (r) => cat(r.category))],
      ["人物別", counts(rs, (r) => r.people).map(([id, v]) => [name(id), v])],
    ]
      .map(([l, a]) => panel(l, bars(a) || empty("会話はまだありません。")))
      .join("") +
    "</div>";
}
function calendar(id) {
  let day = /^\d{4}-\d\d-\d\d$/.test(id) ? id : localDate(now());
  app.innerHTML =
    head("カレンダー") +
    "<section>" +
    actions(
      button("prev", "前月"),
      button("today", "今日"),
      button("next", "翌月"),
    ) +
    field("month", "年月", day.slice(0, 7), "month") +
    select("person", "人物", [
      ["", "すべて"],
      ...data.people.map((p) => [p.id, p.name]),
    ]) +
    select("cat", "カテゴリー", [["", "すべて"], ...categories()]) +
    '<div class="calendar"></div></section><div id="daily"></div>';
  function draw() {
    const month = day.slice(0, 7),
      first = new Date(month + "-01T12:00"),
      rs = rows().filter(
        (r) =>
          (!$("[name=person]").value ||
            r.people.includes($("[name=person]").value)) &&
          (!$("[name=cat]").value || r.category === $("[name=cat]").value),
      );
    $("[name=month]").value = month;
    let html =
      [..."日月火水木金土"].map((s) => "<small>" + s + "</small>").join("") +
      "<span></span>".repeat(first.getDay());
    for (
      let i = 1;
      i <= new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      i++
    ) {
      const key = month + "-" + String(i).padStart(2, "0"),
        n = rs.filter((r) => localDate(r.at) === key).length;
      html += `<a href="#/calendar/${key}" data-day="${key}" ${key === day ? 'aria-current="date"' : ""}>${i}<small>${n ? n + "件" : ""}</small></a>`;
    }
    $(".calendar").innerHTML = html;
    $("#daily").innerHTML = panel(
      day,
      list(rs.filter((r) => localDate(r.at) === day)) +
        link("new/" + day, "＋ この日の会話を記録"),
    );
    app.querySelectorAll("[data-day]").forEach(
      (a) =>
        (a.onclick = (ev) => {
          ev.preventDefault();
          day = a.dataset.day;
          draw();
        }),
    );
  }
  for (const [id, delta] of [
    ["prev", -1],
    ["next", 1],
  ])
    $("#" + id).onclick = () => {
      const d = new Date(day.slice(0, 7) + "-01T12:00");
      d.setMonth(d.getMonth() + delta);
      day = localDate(d);
      draw();
    };
  $("#today").onclick = () => {
    day = localDate(now());
    draw();
  };
  $("[name=month]").onchange = (ev) => {
    if (ev.target.value) {
      day = ev.target.value + "-01";
      draw();
    }
  };
  app.querySelectorAll("select").forEach((el) => (el.onchange = draw));
  draw();
}
function taxonomy() {
  app.innerHTML =
    head("カテゴリー・タグ") +
    panel(
      "カテゴリー",
      categories()
        .map(
          ([id, l]) =>
            `<div class="row">${e(l)} <button data-action="rename" data-id="${e(id)}">編集</button> <button data-action="up" data-id="${e(id)}">↑</button> <button data-action="remove" data-id="${e(id)}">削除</button></div>`,
        )
        .join("") +
        "<form>" +
        field("name", "新しいカテゴリー", "", "text", true) +
        "<button>追加</button></form>",
    ) +
    panel(
      "タグ",
      allTags()
        .map(
          (t) =>
            `<div class="row">${e(t)} <button data-tag="${e(t)}">統合・削除</button></div>`,
        )
        .join("") || empty("タグは会話または人物の編集画面で追加できます。"),
    );
  $("form").onsubmit = (ev) => {
    ev.preventDefault();
    const name = value(ev.target).name.trim();
    if (name)
      save([
        change("categories", {
          id: uuid(),
          name,
          order: Math.max(0, ...data.categories.map((c) => c.order)) + 1,
        }),
      ]);
  };
  app.querySelectorAll("[data-action]").forEach(
    (b) =>
      (b.onclick = () => {
        const c = data.categories.find((c) => c.id === b.dataset.id);
        if (b.dataset.action === "rename") {
          const name = prompt("カテゴリー名", c.name)?.trim();
          if (name) save([change("categories", { ...c, name })]);
        }
        if (b.dataset.action === "up") {
          const order = categories().map(([id]) => id),
            i = order.indexOf(c.id);
          if (i > 0) {
            [order[i], order[i - 1]] = [order[i - 1], order[i]];
            save(
              order.map((id, i) =>
                change("categories", {
                  ...data.categories.find((c) => c.id === id),
                  order: i,
                }),
              ),
            );
          }
        }
        if (
          b.dataset.action === "remove" &&
          confirm("カテゴリーを削除し、会話を未分類にしますか？")
        )
          save([
            change("categories", c, true),
            ...data.records
              .filter((r) => r.category === c.id)
              .map((r) => change("records", { ...r, category: "" })),
          ]);
      }),
  );
  app.querySelectorAll("[data-tag]").forEach(
    (b) =>
      (b.onclick = () => {
        const old = b.dataset.tag,
          next = prompt("統合先のタグ名（空欄で削除）", old);
        if (next === null || next === old) return;
        save(
          ["records", "people"].flatMap((t) =>
            data[t]
              .filter((r) => r.tags.includes(old))
              .map((r) =>
                change(t, {
                  ...r,
                  tags: [
                    ...new Set(
                      r.tags.filter((x) => x !== old).concat(tags(next)),
                    ),
                  ],
                }),
              ),
          ),
        );
      }),
  );
}
function settings() {
  const t = data.settings.find((s) => s.id === "theme");
  app.innerHTML =
    head("設定") +
    actions(
      link("taxonomy", "カテゴリー・タグ"),
      link("trash", "ゴミ箱"),
      button("update", "更新を確認"),
    ) +
    panel(
      "表示",
      select(
        "theme",
        "テーマ",
        [
          ["system", "システム設定"],
          ["light", "ライト"],
          ["dark", "ダーク"],
        ],
        t?.value,
      ),
    ) +
    panel(
      "バックアップ・旧版からの移行",
      "<p>iOSが端末内の保存領域を消去する場合があります。JSONには個人情報が含まれます。非公開の場所に保管してください。</p>" +
        button("export", "JSONを書き出す") +
        field(
          "secret",
          "暗号化JSON用パスフレーズ（復旧不可）",
          "",
          "password",
        ) +
        button("encrypt", "暗号化して書き出す") +
        button("legacy", "同じ端末の旧DBを確認") +
        '<label>バックアップを選択<input id="file" type="file" accept=".json,application/json"></label><div id="preview"></div>',
    ) +
    '<section id="security"></section><section id="cloud"></section>';
  $("[name=theme]").onchange = (ev) =>
    save([change("settings", { ...t, id: "theme", value: ev.target.value })]);
  $("#export").onclick = async () => download(backup(await snapshot()));
  $("#update").onclick = async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) {
      message("オフライン登録がありません");
      return;
    }
    if (!reg.waiting) await reg.update();
    if (reg.waiting && confirm("更新を適用しますか？"))
      reg.waiting.postMessage("activate");
    else message("更新を確認しました");
  };
  $("#encrypt").onclick = async () => {
    const f = $("[name=secret]");
    if (f.value.length < 8) {
      message("暗号化には8文字以上のパスフレーズが必要です");
      return;
    }
    download(await encrypt(backup(await snapshot()), f.value));
    f.value = "";
  };
  $("#file").onchange = async (ev) => {
    const file = ev.target.files[0];
    if (file)
      try {
        if (file.size > 64 * 1024 * 1024)
          throw Error("ファイル上限は64 MiBです");
        let raw = JSON.parse(await file.text());
        if (raw.format === "conversation-encrypted-1") {
          const f = $("[name=secret]");
          raw = await decrypt(raw, f.value);
          f.value = "";
        }
        preview(raw);
      } catch (err) {
        $("#preview").textContent = "JSONを読み込めません " + err.message;
      }
  };
  $("#legacy").onclick = async () => {
    try {
      const raw = await readLegacy();
      download(raw);
      preview(raw);
    } catch (err) {
      $("#preview").textContent = err.message;
    }
  };
  function preview(raw) {
    const target = $("#preview");
    target.replaceChildren();
    try {
      const incoming = parse(raw),
        legacy = raw.appName === "kaiwa-log";
      const summary = [
        "records",
        "people",
        "notes",
        "groups",
        "categories",
        "drafts",
      ]
        .map((k, i) => {
          const existing = new Set(data[k].map((r) => r.id));
          return (
            ["会話", "人物", "メモ", "旧グループ", "カテゴリー", "下書き"][i] +
            " " +
            incoming[k].length +
            "（同一ID " +
            incoming[k].filter((r) => existing.has(r.id)).length +
            "）"
          );
        })
        .join("、");
      target.innerHTML =
        "<p>" +
        e(summary) +
        "</p>" +
        (legacy
          ? "<p>旧グループ・未変換項目は原文のまま保存します。旧版の通常JSONには下書きが含まれません。端末の旧DBを選んだ場合は下書きも移行します。</p>"
          : "") +
        select(
          "mode",
          "復元方法",
          legacy
            ? [["add", "追加（同一IDを維持）"]]
            : [
                ["add", "追加（同一IDを維持）"],
                ["merge", "統合（同一IDを更新）"],
                ["replace", "置換（既存の単独項目を削除）"],
              ],
        ) +
        button("apply", "復元前のJSONを保存して続ける");
      $("#apply").onclick = async () => {
        const mode = $("[name=mode]").value;
        const current = await snapshot();
        download(backup(current));
        if (
          !confirm(
            "復元前のJSONが保存できたことを確認してください。選択した方法で反映しますか？",
          )
        )
          return;
        const changes = importPlan(current, incoming, mode);
        if (legacy && changes.length)
          changes.push(
            change("history", { id: uuid(), source: "kaiwa-log/1", summary }),
          );
        await commit(changes, false, current);
        await render();
        message("取り込み完了 " + summary);
      };
    } catch (err) {
      target.textContent = "読み込み失敗 " + err.message;
    }
  }
  lockControls(data, $("#security"), render, message);
  cloudControls($("#cloud"), message);
}
import { cloudControls } from "./sync.js";
window.addEventListener("pageshow", () => {
  if (document.visibilityState === "visible") render();
});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("./sw.js")
    .then((reg) => {
      const notify = () =>
        message("アプリの更新があります。設定から適用できます。");
      if (reg.waiting) notify();
      reg.onupdatefound = () => {
        const w = reg.installing;
        w.onstatechange = () => {
          if (w.state === "installed" && navigator.serviceWorker.controller)
            notify();
        };
      };
    })
    .catch(() => message("オフライン登録に失敗しました"));
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (navigator.serviceWorker.controller)
      message("更新後の画面は再読み込みで開けます");
  });
}
render();
