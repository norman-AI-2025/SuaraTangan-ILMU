# Import into existing repository
Unzip this archive outside your repo. Review and merge README.md and AGENTS.md if those files already exist; preserve existing docs and instructions. Copy docs/ into the repo. Do not overwrite unrelated files. In VS Code terminal, from the existing clone:

```sh
git status
git switch -c docs/codex-project-context
git add AGENTS.md README.md docs/ GIT_HANDOFF.md
git diff --cached --stat
git diff --cached
git commit -m "docs: add Suara Tangan Codex project context"
git push -u origin docs/codex-project-context
```
Review and merge through a pull request. Confirm origin points to the intended repository before pushing. Do not stage model binaries, raw dataset or secrets. If branch exists use a new name. No GitHub write performed by this handoff.
