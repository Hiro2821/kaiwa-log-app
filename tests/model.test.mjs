import test from "node:test";
import assert from "node:assert/strict";
import { blank, active, counts, search, localDate, tags } from "../js/model.js";
import { parse, backup, importPlan } from "../js/backup.js";
const legacy = {
  schemaVersion: 1,
  appName: "kaiwa-log",
  people: ["a", "b"].map((id) => ({ id, name: "試験" + id, memo: "仮" })),
  groups: [{ id: "g", name: "架空" }],
  records: [
    {
      id: "r",
      text: "匿名本文",
      createdAt: "2025-12-31T23:30:00Z",
      personIds: ["a", "b"],
      groupIds: ["g"],
      topics: ["旧話題"],
      keyPoints: ["要点"],
      nextTimeNotes: [{ text: "予定", done: true }],
      extra: "保持",
    },
  ],
};
test("旧JSONの件数・本文・日時・関連・未変換項目・完了メモと再実行", () => {
  const d = parse(legacy);
  assert.deepEqual(d.records[0].legacy, legacy.records[0]);
  assert.equal(d.people.length, 2);
  assert.equal(d.groups.length, 1);
  assert.equal(d.notes[0].done, true);
  assert.equal(active(d).length, 1);
  assert.deepEqual(
    counts(active(d), (r) => r.people),
    [
      ["a", 1],
      ["b", 1],
    ],
  );
  assert.deepEqual(importPlan(d, parse(legacy), "add"), []);
  assert.equal(d.records[0].at, "2025-12-31T23:30:00.000Z");
});
test("破損・欠損参照・未知形式を拒否", () => {
  for (const mutate of [
    (d) => d.people.pop(),
    (d) => d.records.push(d.records[0]),
    (d) => (d.schemaVersion = 9),
    (d) => (d.groups = []),
  ]) {
    const d = structuredClone(legacy);
    mutate(d);
    assert.throws(() => parse(d));
  }
});
test("検索・タグの正規化、部分一致、AND/OR", () => {
  const d = parse(legacy),
    r = d.records[0];
  r.text = "ＡＢＣ 本文";
  assert.ok(search(r, d, "abc 試験a", false));
  assert.equal(search(r, d, "abc 不一致", false), null);
  assert.ok(search(r, d, "abc 不一致", true));
  assert.deepEqual(tags("Ａ, a、Ｂ"), ["a", "b"]);
});
test("バックアップの往復と設定の分離", () => {
  const d = parse(legacy);
  d.settings = [{ id: "lock", hash: "test" }];
  const restored = parse(backup(d));
  assert.deepEqual(restored.records, d.records);
  assert.deepEqual(restored.settings, []);
  assert.ok(
    importPlan(d, blank(), "replace").every((c) => c.row.id !== "lock"),
  );
});
test("端末の日付とゴミ箱の集計", () => {
  assert.equal(localDate(new Date(2025, 11, 31, 23, 59)), "2025-12-31");
  const d = parse(legacy);
  d.records[0].deletedAt = "2026-01-01";
  assert.equal(active(d).length, 0);
});
import { encrypt, decrypt } from "../js/cipher.js";
test("暗号化JSONの復号・誤入力・改変を検出", async () => {
  const box = await encrypt(legacy, "unit-test-only");
  assert.deepEqual(await decrypt(box, "unit-test-only"), legacy);
  await assert.rejects(decrypt(box, "wrong"));
  box.ciphertext =
    (box.ciphertext[0] === "0" ? "1" : "0") + box.ciphertext.slice(1);
  await assert.rejects(decrypt(box, "unit-test-only"));
});
test("追加・統合・置換のID別計画と不足項目の拒否", () => {
  const old = parse(legacy),
    incoming = structuredClone(old);
  incoming.records[0].text = "更新";
  incoming.people.push({ id: "c", name: "架空丙", tags: [] });
  old.categories = [{ id: "onlyLocal", name: "既存", revision: 3 }];
  const add = importPlan(old, incoming, "add"),
    merge = importPlan(old, incoming, "merge"),
    replace = importPlan(old, incoming, "replace");
  assert.deepEqual(
    add.map((c) => c.row.id),
    ["c"],
  );
  assert.equal(merge.find((c) => c.table === "records").row.text, "更新");
  assert.ok(merge.every((c) => !c.remove));
  assert.equal(replace.find((c) => c.row.id === "onlyLocal").remove, true);
  delete incoming.records[0].text;
  assert.throws(() => parse(backup(incoming)));
});
test('下書きと人物プロフィールの不正値を拒否',()=>{
 for(const mutation of [d=>d.drafts[0].form.at='invalid',d=>d.drafts[0].form.people=['missing'],d=>d.people[0].memo={},d=>d.people[0].archived='false']){
 const data=parse(legacy);data.drafts=[{id:'new/',form:{at:legacy.records[0].createdAt,text:'試験',tags:[],people:['a']}}];mutation(data);assert.throws(()=>parse(backup(data)));
 }
});
