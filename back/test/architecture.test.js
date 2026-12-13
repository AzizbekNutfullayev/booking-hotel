// The 3 border checks. They read the import lines of every file inside src/<module>/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const MODULES = ["rooms", "reservations", "payments", "notifications"];

function filesOf(module) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".js")) found.push(full);
    }
  };
  walk(path.join(SRC, module));
  return found.sort();
}

// Every relative import in a file, as an absolute path.
function importsOf(file) {
  const text = fs.readFileSync(file, "utf8");
  const specs = [];
  for (const pattern of [/from\s+["']([^"']+)["']/g, /import\(\s*["']([^"']+)["']\s*\)/g]) {
    for (const match of text.matchAll(pattern)) specs.push(match[1]);
  }
  return specs.filter((s) => s.startsWith(".")).map((s) => path.resolve(path.dirname(file), s));
}

const show = (file) => path.relative(SRC, file).split(path.sep).join("/");

test("1. modules only use each other's public contract (index.js)", () => {
  const bad = [];
  for (const owner of MODULES) {
    for (const file of filesOf(owner)) {
      for (const target of importsOf(file)) {
        const parts = path.relative(SRC, target).split(path.sep);
        const isPublic = parts.length === 2 && parts[1] === "index.js";
        if (MODULES.includes(parts[0]) && parts[0] !== owner && !isPublic) {
          bad.push(`${show(file)} imports ${parts.join("/")}`);
        }
      }
    }
  }
  assert.deepEqual(bad, [], "A module reached into another module's inside");
});

test("2. Notifications never depends on Reservations", () => {
  const bad = [];
  for (const file of filesOf("notifications")) {
    for (const target of importsOf(file)) {
      if (path.relative(SRC, target).split(path.sep)[0] === "reservations") {
        bad.push(`${show(file)} imports ${show(target)}`);
      }
    }
  }
  assert.deepEqual(bad, [], "Notifications must not know Reservations");
});

test("3. Reservations never names the email sender", () => {
  const bad = filesOf("reservations")
    .filter((file) => fs.readFileSync(file, "utf8").includes("EmailNotificationSender"))
    .map(show);
  assert.deepEqual(bad, [], "Reservations may only use the NotificationSender contract");
});
