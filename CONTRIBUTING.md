# Contributing

Set up the project first: [docs/setup.md](docs/setup.md). The commands below use the [GitHub command line](https://cli.github.com) (`gh auth login` once) and run inside your clone.

Questions before you start, or not sure where something belongs? Ask in `#mitbauen` on the [RheineWelt Discord server](https://discord.gg/YuFnGA62p9), in German or English. Discord is for talking; the work itself is agreed in issues, as described below.

## 1. Find or propose work

Every piece of work is one GitHub issue. Look at what is running and what is free:

```sh
gh issue list --label "in progress"
gh issue list --label ready
gh issue view <number>
```

Read the **Touches** line of every issue in progress. If your work needs the same files, comment there and agree who goes first.

If there is no issue yet, write one. The body starts with these three lines, then says what is wanted and how one can see that it is done:

```markdown
**Who:** <GitHub name, or "free">
**Branch:** <branch, or "none yet">
**Touches:** <folders and files, e.g. src/traffic/, regions/de-0211-duesseldorf/content/jobs/>
```

```sh
gh issue create --title "<one plain sentence>" --body-file <file> --label ready --label "area: engine"
```

| Label | Meaning |
|---|---|
| `ready` | described well enough to pick up |
| `in progress` | somebody works on it now |
| `parked` | started and paused; the branch is in the issue |
| `area: engine`, `area: world`, `area: region 0211`, `area: docs` | which part |
| `release` | needed for the public release |

Issues can be read by everybody: no private details, no addresses, no paths of your computer.

## 2. Claim it

```sh
gh issue edit <number> --add-label "in progress" --remove-label ready
gh issue comment <number> --body "I am working on this. Branch: <branch>. Touches: <folders and files>."
```

Without write access you cannot set labels; the comment is enough.

## 3. Work on a branch

- Branch from the current `main`. Commit early and in small pieces.
- A commit message is one plain sentence that says what changed, for the player where possible: "Buses pull in to the kerb at stops".
- Add files by path (`git add src/traffic/bus.ts`), not with `git add -A`, which picks up stray files.
- Never commit world data, downloads, or anything from `worlds/` and `data/`.

Where things go:

| What | Where |
|---|---|
| code that holds for every town | `src/` |
| rules and numbers that hold for every town | `content/` |
| places, people, lines, races, texts of one town | `regions/<id>/content/` |
| tests that hold for one town only | `regions/<id>/tests/unit/` |
| notes on one town | `regions/<id>/docs/` |

A new part of the game gets a switch, see [docs/architecture.md](docs/architecture.md#switches).

**Language.** Code, comments, documentation, issues and commits are plain English. Everything a player of region 0211 sees is German.

## 4. Sources, names and licences

- Every asset, library and data source gets a line in [CREDITS.md](CREDITS.md) with source and licence **before** it is used.
- No imagery, map tiles or 3D data from Google, no commercial music, nothing copied from other games. Use open state data, OpenStreetMap and material under an open licence.
- No logos, badges or emblems. Names of companies and cars may appear as plain lettering only; the default build shows invented names, so every real name needs an invented one beside it ([src/core/names.ts](src/core/names.ts)). Builds with `VITE_NAMES=real` are for private use. Private persons, and businesses shown as victims of a crime, are always invented.
- Your contribution comes under the licence that already covers that kind of file (inbound = outbound): MIT for code, CC BY 4.0 for content, art and documentation, ODbL 1.0 for map-derived data. See [NOTICE.md](NOTICE.md). Contribute only what you may license that way.

## 5. Check and hand over

```sh
git fetch origin
git merge origin/main
pnpm typecheck      # on the merged tree: a merge without conflicts can still be wrong
pnpm test
```

Known red tests are listed in [docs/setup.md](docs/setup.md#unit-tests). If you changed what a player sees, look at it in the game too.

```sh
git push -u origin <branch>
gh pr create
gh issue comment <number> --body "Handed over in <commit>. Seen in the game: … Measured: … Only read in the code: … Not run: …"
```

Put `Closes #<number>` in the pull request, so that the merge closes the issue.

`main` is protected: a change gets there only through a pull request with one approval. The maintainers also publish snapshots of their own working repository onto `main` (commits named "… snapshot" or after a playable version); a merged pull request is carried over into that repository first, so later snapshots contain it.

If you stop before it is done, push the branch, say in a comment what is left, and park the issue:

```sh
gh issue edit <number> --add-label parked --remove-label "in progress"
```
