# agent-claim-check

Your AI coding agent says "all tests pass". Did it run all of them? Did it change the code afterwards?

agent-claim-check compares what the agent **claims** with what it **ran**, at the end of every turn:

```
agent-claim-check
- PARTIAL: "All tests pass."
  Only a part was run: `vitest run src/auth.test.ts`
```

It works on your machine, makes no network calls and uses no AI.

## Install

You need Node.js 22.18 or newer and Git.

**Claude Code**

```bash
claude plugin marketplace add narektu/agent-claim-check
claude plugin install agent-claim-check@agent-claim-check
```

**Codex**

```bash
codex plugin marketplace add narektu/agent-claim-check
codex plugin add agent-claim-check@agent-claim-check
```

Codex asks you to review and trust the plugin's hooks before they run. Open `/hooks` to do that.

## What it reports

| Report         | Meaning                                          |
| -------------- | ------------------------------------------------ |
| `CONTRADICTED` | The last run failed                              |
| `STALE`        | The code changed after the last run              |
| `PARTIAL`      | "All tests" was claimed, but only a part was run |
| `NO_EVIDENCE`  | No matching run was recorded in this session     |

It stays silent when the claim is confirmed, and when it can't tell.

It checks claims about tests, builds, linting and type checks. It knows Vitest, Jest, Mocha, pytest, Go, Cargo, tsc, mypy, ESLint, Biome, Ruff, Vite, Next.js, webpack, Rollup and tsup, and it reads the scripts in `package.json`.

## Strict mode

By default you only see a message. Set `AGENT_CLAIM_CHECK_STRICT=1` to make the agent correct itself, once per turn.

## Privacy

Only recognized checks are stored: the command without its environment variables, the result, and a hash of your code. Command output is never stored. The files are in `~/.local/state/agent-claim-check` and are removed after 14 days.

## Limits

- It understands claims in English only.
- It can't tell whether the tests are good.
- It isn't a security tool. An agent that tries to deceive it can.
- Codex doesn't report exit codes, so there the result comes from the command's output.
- Outside a Git repository it can't notice later changes.
- Windows isn't tested.

## Accuracy

`npm run bench` scores the checker on the labelled cases in `bench/cases.jsonl` and prints every mistake.

## Development

```bash
npm install
npm run check
npm run build
```

To support another agent, add an adapter in `src/adapters` and register it in `src/adapters/index.ts`.

## License

MIT
