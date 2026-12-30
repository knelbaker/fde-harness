# Working on FDE Harness

Use Node 24 and run commands from the repository root. The server and tests resolve fixtures relative to the working directory.

## Where changes belong

- Keep React views and their styles in `src/client/`. Preserve the terminal aesthetic and make failures inspectable.
- Put HTTP routes, persistence, provider calls, grading and container execution in `src/server/`. Keep browser-safe types and pure run logic in `src/shared/`.
- Keep `src/cli/` entry points thin. Reuse the dashboard’s grader and sandbox.
- Add regression coverage in `test/*.test.mjs`. Keep customer fixtures synthetic and separate public expectations in `checks/` from adapter inputs in `scenarios/`.

## Verification

1. Run `npm ci` on a fresh checkout. Run `npm run build` and `npm test` before opening a PR.
2. For UI changes, use `npm run dev` and follow the [dashboard walkthrough](evidence/README.md). Rebuild after edits. Set `HARNESS_DB=:memory:` for a disposable session.
3. For runner changes, pull `node:24-alpine` and run `npm run test:sandbox` with Linux containers. Report skipped checks explicitly.
4. For scoring changes, run `npm run --silent bench` and explain any changed outcomes. Label scripted evidence clearly.

## Safety and review

- Run generated adapters only through the Docker sandbox. Keep credentials, the grader and expected outputs outside the container.
- Preserve approval checks and retry budgets. Freeze builds before held-out grading. Only public feedback may reach repair prompts.
- Use local doubles in automated tests. Keep API keys, SQLite databases and real customer data out of commits and PRs.
- Create a branch per change from current `origin/main`. Use focused commits and the GitHub PR template. Open a draft for the maintainer to merge. For dependent branches, confirm the intended base still contains the prerequisite commits.
