import assert from "node:assert/strict";
import { test } from "node:test";

import { MemorySpecialRequestRepo, SpecialRequests } from "../src/coordination/specialRequests.js";

const make = () => new SpecialRequests(new MemorySpecialRequestRepo(), async (id) => id === "R101");

test("a newer edit is accepted, an older one is refused, a concurrent one is a clash", async () => {
  const requests = make();
  assert.equal((await requests.submit("R101", { machine: "web", text: "late arrival", vector: { web: 1, tablet: 0 } })).status, "accepted");
  assert.equal((await requests.submit("R101", { machine: "web", text: "old", vector: { web: 0, tablet: 0 } })).status, "stale");
  const clash = await requests.submit("R101", { machine: "tablet", text: "quiet room", vector: { web: 0, tablet: 1 } });
  assert.equal(clash.status, "clash");
});

test("an edit that has seen the other machine's edit is accepted, not a clash", async () => {
  const requests = make();
  await requests.submit("R101", { machine: "web", text: "a", vector: { web: 1, tablet: 0 } });
  assert.equal((await requests.submit("R101", { machine: "tablet", text: "b", vector: { web: 1, tablet: 1 } })).status, "accepted");
});

test("unknown reservation and bad input", async () => {
  const requests = make();
  assert.equal((await requests.submit("R999", { machine: "web", text: "x", vector: {} })).status, "notfound");
  assert.equal((await requests.submit("R101", { machine: "phone", text: "x", vector: {} })).status, "invalid");
});
