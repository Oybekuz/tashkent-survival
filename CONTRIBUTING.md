# Contributing

Thank you for helping. This is a large, opinionated project with one owner who decides what goes in. Read this page and
[docs/DESIGN.md](docs/DESIGN.md) before you start; it saves both of us time.

## Before you write code

- **Small fixes** (a bug, a typo, a broken test, a wall that clips): open the pull request directly.
- **Anything bigger** (a new system, a new building family, a change to the server protocol, the map pipeline or the art):
  open an issue first, describe the plan, and wait for a yes. Unrequested large PRs are usually closed.
- Check [design/wip/STATUS.md](design/wip/STATUS.md) for what is in progress and what is next, so you do not duplicate work.

## Setting up

```
./start.sh                                # play: checks requirements, builds the city and the server, starts it
node tools/setup.mjs --dev                # the npm packages for tests and tools
```

For tests that need a throwaway world: `tools/testserver.sh --build --fresh` starts a second server on :8090 with its data
in `data/test/`. Rebuilding the city from the map: [docs/WORLD.md](docs/WORLD.md).

## Fixing the map

A building that should not be there, is missing, has the wrong outline, type or height: add a map patch, see
[map/README.md](map/README.md). You never publish world files or releases: every server builds the city from the map data
and patches in git.

## What a pull request must have

1. **One topic.** One fix or one feature per PR. No drive-by reformatting, renames or moved files.
2. **Tests pass.** `node tools/test.mjs light` always, `node tools/test.mjs full` for generator / pipeline / server / tile changes
   (see [AGENTS.md](AGENTS.md#tests)); paste the summary lines in
   the PR. Server changes: `cd server && go vet ./... && go test ./...`. New behaviour needs a test.
3. **Screenshots for anything visible**, at the same place and time of day before and after, next to the matching concept
   shot when it is about the look. Give the URL you used (`index.html?x=..&z=..&time=..`), at a public place, never near your home.
4. **Numbers for anything heavy**: triangles / draw calls / frame time before and after; server tick time for server work.
5. **Saved worlds**: say whether the change alters generated content or ids of existing tiles (see DESIGN.md §3). If it
   does, explain why it is needed.
6. **A clear description**: what and why, how you tested it, what is left. Fill in the PR template.

## What is not accepted

- Breaking a rule in [docs/DESIGN.md](docs/DESIGN.md): chain names other than the agreed ones, copied logo files, ancient or stereotyped content, single-player
  code paths, trusting the client, non-deterministic generation, 2D stand-ins for 3D.
- Large files in git. Nothing over 1 MB without asking (textures and models in `public/assets/` excepted). `map/data/` is written
  only by the world generator (`worldgen extract`), never by hand.
- New dependencies (npm or Go) without agreement in an issue. The client has no build step and must stay that way.
- Content you do not have the right to give: photos, street panoramas or screenshots of map services, textures or models
  from the web, code copied from projects whose licence does not allow it. Research material stays on your machine.
- Secrets, personal data, server databases or logs.
- A developer's own coordinates (home or play-test position, debug-info pastes, view links, game x / z, lat / lon) anywhere in
  the repository, an issue or a PR. Use public places or points picked from the map data (see the README).
- Generated output committed by hand (`world/`, `kit/`, `export/`, `data/gamedata/`).
- Tool or assistant attribution in code, comments, docs or commit messages.

## Style

- JavaScript: ES modules, no framework, no bundler; two-space indent; match the surrounding code (it is dense on purpose).
- Go: `gofmt`; the server is authoritative, so every new client message is validated (types, ranges, reach, rate).
- World generator (`server/worldgen`): deterministic (docs/WORLD.md, "Rules for the generator"); each stage has a test against
  a reference build where one exists.
- Comments say why, not what. Plain English.
- Commit messages: short imperative subject (`Fix stair landing on 4.5 m shop floors`), body when the why is not obvious.

## Licence of contributions

The project is **all rights reserved** (see [LICENSE](LICENSE)). By sending a pull request you confirm that the work is
your own (or that you have the right to submit it) and you grant the copyright holder a perpetual, worldwide, irrevocable,
royalty-free licence to use, modify, distribute, sublicense and relicense it. If you cannot agree to that, please do not
send the PR.

## Review

The owner reviews every PR. Expect requests for changes; a PR that goes quiet for 30 days after a review is closed.
Merging is done by the owner only.
