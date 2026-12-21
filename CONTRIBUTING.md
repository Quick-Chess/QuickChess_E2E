# Contributing

Thanks for helping keep QuickChess working end to end.

1. **Start from an issue** (labels: one kind, e.g. `FeatureRequest`, `Bug`, `TechDebt`, plus
   `module: testing`). Priority and size are fields on the
   [project board](https://github.com/orgs/Quick-Chess/projects/3).
2. **Branch** from the latest `main`: `<type>/<issue>-<short-name>` (`feat/`, `fix/`, `test/`,
   `docs/`, `ci/`, `chore/`).
3. **Write or change tests** following [docs/writing-tests.md](docs/writing-tests.md). Run them
   locally against the apps ([docs/running-locally.md](docs/running-locally.md)) and
   `npm run check`.
4. **Open a pull request** whose description says `Closes #N`; assign the issue to yourself, set
   it to **In Code Review**, and add the `READY_FOR_REVIEW` label. Nothing runs before the label.
5. **Checks** (all required): Ready for review, Linked issue, Issue assigned to PR author, Issue
   status: In Code Review, Type check, Lint, Formatting, and End-to-end (your tests against both
   apps' `main`).
6. A reviewer approves (new commits dismiss approvals); the **author** squash-merges.

A failing End-to-end check: open the run, read the summary, download the
`playwright-report-…` artifact and open `playwright-report/index.html` (or a trace with
`npx playwright show-trace`).
