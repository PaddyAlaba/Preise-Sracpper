/* Einrichtung mit nachgebautem wrangler */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const src = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), ID = "0123abcd-0000-4000-8000-0123456789ab";
function lauf(extra = "") {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "frei-")), bin = path.join(d, "bin"); fs.mkdirSync(bin); for (const f of ["freischalten.mjs", "wrangler.toml", "package.json", "schema.sql"]) fs.copyFileSync(path.join(src, f), path.join(d, f));
  fs.writeFileSync(path.join(bin, "npx"), `#!/bin/sh\nshift 2\necho "$*" >> ${d}/log\n${extra}\ncase "$1 $2" in\n"whoami --json") test -f ${d}/login ;;\n"login ") touch ${d}/login ;;\n"d1 list") if test -f ${d}/db; then echo '[{"uuid":"${ID}","name":"focosm-preise"}]'; else echo '[]'; fi ;;\n"d1 create") touch ${d}/db ;;\n"deploy ") echo '{"type":"deploy","targets":["https://focosm-preise.test-abc.workers.dev"]}' > "$WRANGLER_OUTPUT_FILE_PATH" ;;\nesac\n`, { mode: 0o755 });
  const start = () => spawnSync(process.execPath, ["--import", `data:text/javascript,globalThis.fetch=async()=>({ok:true,json:async()=>[]})`, "freischalten.mjs"], { cwd: d, encoding: "utf-8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PAUSE: "1" } }); return { d, start, log: () => fs.readFileSync(path.join(d, "log"), "utf-8") };
}
test("alles in einem Lauf; zweiter Lauf legt nichts doppelt an", () => {
  const x = lauf(), a = x.start(); assert.equal(a.status, 0, a.stderr); assert.match(a.stdout, /Der Dienst läuft/); assert.match(a.stdout, /https:\/\/focosm-preise\.test-abc\.workers\.dev/); assert.match(fs.readFileSync(path.join(x.d, "wrangler.toml"), "utf-8"), new RegExp(`database_id = "${ID}"`)); assert.match(x.log(), /d1 create focosm-preise --jurisdiction eu/);
  assert.equal(x.start().status, 0); assert.equal(x.log().match(/d1 create/g).length, 1); assert.equal(x.log().match(/^login/gm).length, 1);
});
test("scheitert ein Schritt, bricht es mit klarer Meldung ab", () => { const x = lauf('test "$1 $2" = "d1 execute" && exit 1'), r = x.start(); assert.equal(r.status, 1); assert.match(r.stderr, /Tabellen ließen sich nicht anlegen/); assert.doesNotMatch(x.log(), /deploy/); });
