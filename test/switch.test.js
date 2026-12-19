import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import coder from "../index.js";
import { quote, ssh } from "../remote.js";

function harness() {
  const tools = {}, events = {}, commands = {}, branch = [];
  const ctx = { cwd: process.cwd(), isIdle: () => true, sessionManager: { getSessionId: () => "test", getSessionFile: () => undefined, getBranch: () => branch },
    ui: { notify() {}, setStatus() {} } };
  coder({
    registerTool(tool) { tools[tool.name] = tool; },
    registerCommand(name, cmd) { commands[name] = args => cmd.handler(args, ctx); },
    registerFlag() {}, getFlag() {},
    appendEntry(customType, data) { branch.push({ type: "custom", customType, data }); },
    on(name, fn) { events[name] = () => fn({}, ctx); }
  });
  async function run(name, args) {
    const result = await tools[name].execute("test", args, undefined, undefined, ctx);
    return result.content[0].text;
  }
  return { commands, events, run };
}

test("failed switch blocks both agent and interactive shell until local selected", async () => {
  const { commands, events, run } = harness();
  await commands.coder("-bad");
  await assert.rejects(run("bash", { command: "pwd" }), /unavailable/);
  await assert.rejects(events.user_bash().operations.exec(), /unavailable/);
  await commands.local();
  assert.equal((await run("bash", { command: "pwd" })).trim(), process.cwd());
});

const workspace = process.env.TEST_CODER_WORKSPACE;
test("workspace round trip", { skip: !workspace }, async () => {
  const { commands, events, run } = harness();
  const root = "/tmp/pi-coder-" + randomUUID();
  const path = "dir with space/a'$(echo test).txt";
  await ssh(workspace, "mkdir -- " + quote(root));
  try {
    await commands.coder(workspace + ":" + root);
    await events.session_start();
    assert.equal((await run("bash", { command: "pwd" })).trim(), root);
    await run("write", { path, content: "hello world\n" });
    assert.equal(existsSync(root + "/" + path), false);
    await run("edit", { path, edits: [{ oldText: "world", newText: "Coder" }] });
    assert.equal((await run("read", { path })).trim(), "hello Coder");
    assert.match(await run("grep", { pattern: "hello Coder" }), /hello Coder/);
    assert.match(await run("ls", {}), /dir with space/);
    assert.match(await run("find", { pattern: "*.txt" }), /test/);
    const data = [];
    await events.user_bash().operations.exec("pwd", "", { onData: chunk => data.push(chunk) });
    assert.equal(Buffer.concat(data).toString().trim(), root);
    await commands.local();
    assert.equal((await run("bash", { command: "pwd" })).trim(), process.cwd());
  } finally {
    await ssh(workspace, "rm -rf -- " + quote(root));
  }
});
