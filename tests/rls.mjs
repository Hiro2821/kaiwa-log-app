// Optional development dependency. Supply a PGlite module path or install @electric-sql/pglite.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql stable as
'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
grant usage on schema auth to authenticated,anon;`);
await db.exec(
  await fs.readFile(
    new URL("../integrations/supabase.sql", import.meta.url),
    "utf8",
  ),
);
const a = "00000000-0000-4000-8000-000000000001",
  b = "00000000-0000-4000-8000-000000000002";
const login = async (id) => {
  await db.exec("reset role;set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
};
const write = (base, payload) =>
  db.query(
    "select public.conversation_write('records','r',$1,$2::jsonb) as rev",
    [base, JSON.stringify(payload)],
  );
await login(a);
assert.equal((await write(0, { text: "架空甲" })).rows[0].rev, 1);
assert.equal((await write(0, { text: "古い版" })).rows[0].rev, -1);
await login(b);
assert.equal(
  (await db.query("select * from public.conversation_changes")).rows.length,
  0,
);
assert.equal((await write(1, { text: "架空乙" })).rows[0].rev, -1);
assert.equal((await write(0, { text: "架空乙" })).rows[0].rev, 1);
await assert.rejects(db.exec("delete from public.conversation_changes"));
await login(a);
assert.equal(
  (await db.query("select payload from public.conversation_changes")).rows[0]
    .payload.text,
  "架空甲",
);
await db.exec("select public.conversation_write('records','r',1,null)");
assert.equal(
  (await db.query("select payload from public.conversation_changes")).rows[0]
    .payload,
  null,
);
await db.exec("reset role;set role anon");
await assert.rejects(db.exec("select * from public.conversation_changes"));
await assert.rejects(write(0, {}));
await db.close();
console.log(
  "PASS PostgreSQL RLS: two owners, anon, CAS, tombstone, direct write denial",
);
