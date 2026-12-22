import test from "node:test";
import assert from "node:assert/strict";
import { withNeonConnectTimeout, waitForDatabase } from "../src/lib/db-startup.ts";

const base = "postgresql://test:p%40ss@ep-example-pooler.c-3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&pgbouncer=true";

test("extend the default or short timeout without changing credentials or options", () => {
  for (const original of [base, base + "&connect_timeout=5"]) {
    const a = new URL(original), b = new URL(withNeonConnectTimeout(original));
    assert.equal(b.searchParams.get("connect_timeout"), "15");
    for (const key of ["username", "password", "hostname", "pathname"]) assert.equal(b[key], a[key]);
    assert.equal(b.searchParams.get("sslmode"), "require");
    assert.equal(b.searchParams.get("pgbouncer"), "true");
  }
});
test("preserve existing long or unlimited timeouts and unrelated URLs", () => {
  for (const value of [base+"&connect_timeout=30",base+"&connect_timeout=0","postgres://localhost/db","not a URL"]) assert.equal(withNeonConnectTimeout(value),value);
});
test("warm DB succeeds without delay/disconnect", async () => {
  let probes = 0;
  await waitForDatabase(async()=>{probes++},async()=>assert.fail("unexpected reset"),async()=>assert.fail("unexpected wait"));
  assert.equal(probes,1);
});
test("recover cold start with known code and undefined-code message", async () => {
  let probes=0,resets=0;const waits=[];
  await waitForDatabase(async()=>{
    probes++;
    if(probes===1)throw {code:"P1001"};
    if(probes===2)throw new Error("Can't reach database server");
  },async()=>{resets++},async(ms)=>{waits.push(ms)},()=>{});
  assert.equal(probes,3); assert.equal(resets,2); assert.deepEqual(waits,[2000,5000]);
});
test("do not retry an authentication failure", async () => {
  const err={code:"P1000",message:"Can't reach database server"};
  await assert.rejects(waitForDatabase(async()=>{throw err},async()=>assert.fail("unexpected reset"),async()=>assert.fail("unexpected wait")),e=>e===err);
});
test("stop after five attempts if the server stays unreachable", async () => {
  let probes=0;const waits=[];const err={errorCode:"P1001"};
  await assert.rejects(waitForDatabase(async()=>{probes++;throw err},async()=>{},async(ms)=>{waits.push(ms)},()=>{}),e=>e===err);
  assert.equal(probes,5); assert.deepEqual(waits,[2000,5000,10000,20000]);
});
test("a failed disconnect does not prevent the retry", async () => {
  let probes=0;
  await waitForDatabase(async()=>{if(++probes===1)throw {code:"P1002"}},async()=>{throw Error("already closed")},async()=>{},()=>{});
  assert.equal(probes,2);
});
