import { Text } from "@earendil-works/pi-tui";
import {
  createReadToolDefinition, createWriteToolDefinition, createEditToolDefinition,
  createBashToolDefinition, createFindToolDefinition, createGrepToolDefinition, createLsToolDefinition
} from "@earendil-works/pi-coding-agent";
import { connect, files, list, search, shell } from "./remote.js";

const factories = [createReadToolDefinition, createWriteToolDefinition, createEditToolDefinition,
  createBashToolDefinition, createFindToolDefinition, createGrepToolDefinition, createLsToolDefinition];
const searches = new Set(["ls", "find", "grep"]);
const key = "pi-coder-target";

export default function coder(pi) {
  let target;
  let blocked;
  let changing = false;
  const label = () => blocked ? "Coder blocked · " + blocked :
    target ? "Coder · " + target.workspace + ":" + target.cwd : "Local";
  function status(ctx) {
    ctx.ui.setStatus(key, label());
  }
  function check() {
    if (blocked || changing) throw new Error("Coder unavailable. Select /coder again or /local.");
  }
  async function select(spec, ctx, save) {
    if (changing) return;
    changing = true;
    try {
      target = spec === "local" ? undefined : await connect(spec);
      blocked = undefined;
      if (save) pi.appendEntry(key, target ? target.workspace + ":" + target.cwd : "local");
      ctx.ui.notify(label(), "info");
    } catch (error) {
      blocked = spec;
      target = undefined;
      ctx.ui.notify("Coder connection failed. Tools paused until /coder or /local. " + error.message, "error");
    } finally {
      changing = false;
      status(ctx);
    }
  }

  pi.registerFlag("coder", { type: "string", description: "Workspace[:directory] or local" });
  async function restore(_, ctx) {
    const saved = ctx.sessionManager.getBranch().findLast(e => e.type === "custom" && e.customType === key);
    const flag = pi.getFlag("coder");
    const spec = flag || saved?.data;
    if (spec) await select(spec, ctx, !!flag && flag !== saved?.data);
    else {
      target = blocked = undefined;
      status(ctx);
    }
  }
  pi.on("session_start", restore);
  pi.on("session_tree", restore);

  async function handler(args, ctx) {
    let spec = args.trim();
    if (spec === "status") return ctx.ui.notify(label() + (target || blocked ? "" : " · " + ctx.cwd), "info");
    if (!ctx.isIdle()) return ctx.ui.notify("Wait for the current turn to finish before switching.", "warning");
    if (!spec) {
      try {
        spec = await ctx.ui.select("Development environment", ["local", ...await list()]);
      } catch (error) {
        return ctx.ui.notify("Cannot list Coder workspaces. " + error.message, "error");
      }
      if (!spec || !ctx.isIdle()) return;
    }
    await select(spec, ctx, true);
  }
  pi.registerCommand("coder", { description: "Pick a workspace or use /coder workspace[:directory], local, status", handler });
  pi.registerCommand("local", { description: "Return development tools to this machine", handler: (_, ctx) => handler("local", ctx) });

  for (const factory of factories) {
    const local = factory(process.cwd());
    const name = local.name;
    // Pi's default edit preview computes a diff against the local filesystem.
    if (name === "edit") {
      const render = local.renderCall;
      local.renderCall = (args, theme, context) => target || blocked
        ? new Text(theme.bold("edit ") + (args.path ?? ""), 0, 0)
        : render(args, theme, context);
    }
    pi.registerTool({
      ...local,
      defaultActive: !searches.has(name),
      async execute(id, args, signal, update, ctx) {
        check();
        const remote = target;
        if (!remote) return local.execute(id, args, signal, update, ctx);
        if (args.path?.match(/^~(\/|$)/)) args = { ...args, path: remote.home + args.path.slice(1) };
        if (name === "bash" || searches.has(name)) {
          const bash = createBashToolDefinition(remote.cwd, { operations: shell(remote) });
          const input = name === "bash" ? args : { command: search(name, args) };
          const result = await bash.execute(id, input, signal, update);
          return name === "bash" ? result : { ...result, details: undefined };
        }
        const tool = factory(remote.cwd, { operations: files(remote, signal) });
        return tool.execute(id, args, signal, update);
      }
    });
  }

  pi.on("user_bash", () => {
    if (blocked || changing) return { operations: { exec: async () => { throw new Error("Coder unavailable. Use /coder or /local."); } } };
    if (target) return { operations: shell(target) };
  });
  pi.on("before_agent_start", (event, ctx) => {
    const instruction = blocked ? "Tools paused. Ask the user to reconnect with /coder or select /local." :
      target ? "Run development work only through read, write, edit, bash, ls, find and grep. These run on Coder. Other extensions, subagents, attachments and Pi configuration remain local. Check remote AGENTS.md before editing. Do not assume files or changes from previous environments exist here." :
      "Development tools run locally in " + ctx.cwd + ". Recheck paths after environment changes.";
    return { systemPrompt: event.systemPrompt + "\n\nActive development environment: " + label() + ". " + instruction };
  });
}
