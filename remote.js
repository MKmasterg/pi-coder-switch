import { spawn } from "node:child_process";

export const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

function run(args, { input, signal, timeout, onData } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn("coder", ["--no-version-warning", ...args], { stdio: "pipe" });
    const stdout = [], stderr = [];
    let failure, killTimer;
    function stop(reason) {
      if (failure) return;
      failure = reason;
      child.kill();
      killTimer = setTimeout(() => child.kill("SIGKILL"), 1500);
    }
    const abort = () => stop(new Error("aborted"));
    signal?.addEventListener("abort", abort, { once: true });
    const timer = timeout && setTimeout(() => stop(new Error("timeout:" + timeout)), timeout * 1000);
    child.stdout.on("data", onData ?? (chunk => stdout.push(chunk)));
    child.stderr.on("data", onData ?? (chunk => stderr.push(chunk)));
    child.on("error", error => { failure = error; });
    child.stdin.on("error", error => { if (input) failure = error; });
    child.on("close", code => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal?.removeEventListener("abort", abort);
      if (failure) return reject(failure);
      if (onData) return resolve({ exitCode: code ?? 1 });
      if (code !== 0) return reject(new Error(Buffer.concat(stderr).toString().trim() || "Coder exited " + code));
      resolve(Buffer.concat(stdout));
    });
    child.stdin.end(input);
  });
}

export async function list() {
  const result = await run(["list", "-o", "json"], { timeout: 20 });
  return JSON.parse(result).map(w => w.name);
}

export function ssh(workspace, command, options) {
  if (!/^(?:[\w][\w.-]*\/)?[\w][\w.-]*$/.test(workspace)) throw new Error("Invalid workspace name");
  return run(["ssh", workspace, "--", command], options);
}

export async function connect(spec) {
  const [workspace, ...parts] = spec.split(":");
  const dir = parts.join(":");
  const cd = dir ? "cd -- " + quote(dir) + " && " : "";
  const data = await ssh(workspace, cd + 'printf "%s\\0%s" "$PWD" "$HOME"', { timeout: 90 });
  const [cwd, home] = data.toString().split("\0");
  if (!cwd?.startsWith("/") || !home?.startsWith("/") || /[\r\n]/.test(cwd + home))
    throw new Error("Unexpected Coder directory response");
  return { workspace, cwd, home };
}

export function shell({ workspace, cwd }) {
  return {
    exec(command, _, options) {
      const timeout = options.timeout;
      if (timeout !== undefined && (!(timeout > 0) || timeout > 2147483))
        throw new Error("Invalid bash timeout");
      const prefix = timeout ? "timeout -k 2s " + Number(timeout) + "s " : "";
      return ssh(workspace, "cd -- " + quote(cwd) + " && exec " + prefix + "bash -c " + quote(command), options);
    }
  };
}

export function files({ workspace }, signal) {
  const execute = (command, input) => ssh(workspace, command, { signal, input });
  return {
    access: path => execute("test -r " + quote(path)),
    readFile: path => execute("cat -- " + quote(path)),
    mkdir: path => execute("mkdir -p -- " + quote(path)),
    writeFile: (path, text) => execute("cat > " + quote(path), text),
    async detectImageMimeType(path) {
      const mime = (await execute("file -Lb --mime-type -- " + quote(path))).toString().trim();
      return /^image\/(jpeg|png|webp|gif)$/.test(mime) ? mime : null;
    }
  };
}

export function search(name, args) {
  const n = Math.max(1, Math.floor(args.limit ?? (name === "grep" ? 100 : name === "find" ? 1000 : 500)));
  const path = quote(args.path || ".");
  let cmd;
  if (name === "ls") cmd = "ls -1Ap -- " + path;
  if (name === "find") cmd = "cd -- " + path + " && fd --hidden --exclude .git --glob -- " + quote(args.pattern);
  if (name === "grep") {
    cmd = "rg --hidden -g '!.git' -nH --color never" +
      (args.literal ? " -F" : "") + (args.ignoreCase ? " -i" : "") +
      (args.glob ? " -g " + quote(args.glob) : "") +
      (args.context ? " -C " + Math.max(0, Math.floor(args.context)) : "") +
      " -- " + quote(args.pattern) + " " + path;
  }
  return "(" + cmd + ") | head -n " + n + '\nstatus=${PIPESTATUS[0]}\n' +
    (name === "grep" ? 'if [[ $status == 1 ]]; then echo "No matches"; exit 0; fi\n' : "") +
    '[[ $status == 141 ]] || exit "$status"';
}
