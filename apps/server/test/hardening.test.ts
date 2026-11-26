import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
process.env.PGLITE_DATA_DIR = ":memory:";
process.env.ENABLE_WORKER = "false";
const { db } = await import("../src/db.js");
const { seed } = await import("../src/seed.js");
const { app } = await import("../src/app.js");
const { workerTick } = await import("../src/services.js");
const { todayVN } = await import("../src/utils.js");

let server: Server;
let base = "";
before(async () => {
  await db.migrate();
  await seed();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(async () => {
  server.close();
  await db.close();
});
const json = { "content-type": "application/json" };
async function login(persona = "leader") {
  const r = await fetch(`${base}/auth/demo`, { method: "POST", headers: json, body: JSON.stringify({ persona }) });
  const body: any = await r.json();
  return { ...json, authorization: `Bearer ${body.token}` };
}

test("oversized JSON body returns 413, not 500", async () => {
  const r = await fetch(`${base}/auth/login`, {
    method: "POST",
    headers: json,
    body: JSON.stringify({ email: "a@b.co", password: "x".repeat(200_000) }),
  });
  assert.equal(r.status, 413);
  assert.equal(((await r.json()) as any).code, "PAYLOAD_TOO_LARGE");
});

test("unsupported body charset returns 415, not 500", async () => {
  const r = await fetch(`${base}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=latin9" },
    body: "{}",
  });
  assert.equal(r.status, 415);
  assert.equal(((await r.json()) as any).code, "UNSUPPORTED_MEDIA_TYPE");
});

test("re-entering an invite code as an active member does not log a new join", async () => {
  const h = await login("member");
  const before = (await (await fetch(`${base}/groups/demo-group/activity`, { headers: h })).json()) as any[];
  for (let i = 0; i < 2; i++) {
    const r = await fetch(`${base}/groups/join`, { method: "POST", headers: h, body: JSON.stringify({ code: "DICHUNG" }) });
    assert.equal(r.status, 200);
  }
  const afterLogs = (await (await fetch(`${base}/groups/demo-group/activity`, { headers: h })).json()) as any[];
  const joins = (rows: any[]) => rows.filter((a) => a.action === "MEMBER_JOINED").length;
  assert.equal(joins(afterLogs), joins(before));
});

test("a new member joining twice is logged exactly once", async () => {
  const reg = await fetch(`${base}/auth/register`, {
    method: "POST",
    headers: json,
    body: JSON.stringify({ email: "joiner@example.com", password: "long-enough-1", name: "Người mới" }),
  });
  const { token } = (await reg.json()) as any;
  const h = { ...json, authorization: `Bearer ${token}` };
  for (let i = 0; i < 2; i++)
    await fetch(`${base}/groups/join`, { method: "POST", headers: h, body: JSON.stringify({ code: "DICHUNG" }) });
  const logs = (await (await fetch(`${base}/groups/demo-group/activity`, { headers: h })).json()) as any[];
  assert.equal(logs.filter((a) => a.action === "MEMBER_JOINED").length, 1);
});

test("worker isolates failures per group and still verifies forecasts", async () => {
  const today = todayVN();
  for (const gid of ["live-a", "live-b"]) {
    await db.query(
      `INSERT INTO groups(id,name,city_id,trip_date,start_hour,end_hour,budget_per_person_vnd,invite_code,invite_expires_at,mode)
       VALUES($1,$1,'dalat',$2,0,24,100000,$3,now()+interval '1 day','LIVE')`,
      [gid, today, `CODE-${gid}`],
    );
    await db.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,'demo-leader','LEADER')", [gid]);
    await db.query(
      `INSERT INTO plans(id,group_id,version_no,kind,status,engine,summary,created_by,vote_deadline)
       VALUES($1,$2,1,'INITIAL','APPROVED','RULE_BASED','t','demo-leader',now())`,
      [`plan-${gid}`, gid],
    );
    await db.query("UPDATE groups SET current_plan_id=$1 WHERE id=$2", [`plan-${gid}`, gid]);
  }
  const checked: string[] = [];
  const warn = console.warn;
  console.warn = () => {};
  try {
    const result = await workerTick(async (groupId: string) => {
      checked.push(groupId);
      if (groupId === "live-a") throw new Error("provider exploded");
      return {} as any;
    }, new Date(`${today}T12:00:00+07:00`));
    assert.deepEqual(checked.sort(), ["live-a", "live-b"]);
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].groupId, "live-a");
    assert.equal(result.failures[0].step, "weather-check");
  } finally {
    console.warn = warn;
  }
});
