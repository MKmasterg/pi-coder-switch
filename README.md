# Pi Coder Switch

Keep a Pi conversation open while moving its development tools between this machine and a Coder workspace. Uses the local Coder CLI and its current login. No Pi install or model credentials are required on Coder.

![Pi switching from a local project to a Coder workspace and back](https://raw.githubusercontent.com/MKmasterg/pi-coder-switch/main/assets/pi-demo.gif)

*Recorded in Pi with a custom status bar. The username and workspace name are anonymized.*

## Install

Use Pi 1.10+, Node 22.19+ and a configured Coder CLI. Check `coder list` first. If needed, run `coder login https://coder.example.com` with your own deployment URL. The Linux workspace needs Bash, file, GNU coreutils, rg and fd.

```sh
pi install git:github.com/MKmasterg/pi-coder-switch
```

Restart Pi or run `/reload`. To uninstall, use `pi remove git:github.com/MKmasterg/pi-coder-switch`.

## Inside Pi

| Command | Action |
| --- | --- |
| `/coder` | Pick local or a workspace from coder list |
| `/coder dev` | Open the default workspace directory |
| `/coder dev:/work/src/app` | Select a specific checkout |
| `/coder status` | Check the current target |
| `!pwd` | Verify the actual shell directory |
| `/local` or `/coder local` | Return to Pi's local session directory |

Start directly with `pi --coder dev:/work/src`. New sessions default to local. The choice is stored on the session branch and restored when resumed. A startup flag takes precedence on session load and branch navigation. Coder SSH may start a stopped workspace. A failed connection pauses the routed tools until another selection. Use absolute directories after the colon, or paths relative to the workspace's login directory.

## Scope

- Routes read, write, edit, bash, user shell commands and, when enabled, ls, find and grep. Remote searches use command-line output and cap output by lines. Remote edit previews omit the pre-execution diff. Each operation opens a fresh connection, so use shell batches for large jobs. Interrupting SSH may leave remote background processes running.
- Switching keeps chat history. Checkouts, uncommitted files, shell variables and running processes stay on their original machine. Commit and push changes before pulling them elsewhere. Verify the branch with `!git status -sb`.
- Pi itself, its saved transcripts, @ file attachments, project context, skills, MCP servers and other extensions (including subagents) stay local. This is not a sandbox. Use a neutral local launch directory to avoid unrelated project context, review remote AGENTS.md, and avoid competing tool overrides. Remote file contents and command output may reach your local logs and model provider.
- Uses whichever deployment the Coder CLI is logged into. Check the target before working.

## Testing

Run `npm ci`, then `npm test`. Set `TEST_CODER_WORKSPACE=dev npm test` to include the live test. It creates a unique temporary directory under /tmp in that workspace and removes it on completion.
