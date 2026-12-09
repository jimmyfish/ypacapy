# AGENTS.md

## Project knowledge: read the graphify graph first

This repo has a graphify knowledge graph in `graphify-out/`. Read it before you explore the code.

1. At the start of every task, read `graphify-out/GRAPH_REPORT.md`. It lists the communities, the most connected nodes ("god nodes"), the links between modules, and the group relationships.
2. To answer a question about structure, ownership, call flow or data flow, query the graph before you grep or open files:
   - `graphify query "<question>"`: broad context (BFS)
   - `graphify query "<question>" --dfs`: follow one specific path
   - `graphify path "A" "B"`: shortest path between two nodes
   - `graphify explain "X"`: a node and its neighbors
3. Use the graph to find the right files, then read those files to confirm. Edges marked INFERRED or AMBIGUOUS are guesses that need checking. Treat only EXTRACTED edges as facts.
4. Keep the graph current whenever a file in the project changes:
   - Claude Code does this automatically. A `PostToolUse` hook in `.claude/settings.json` runs `graphify update .` after every Edit or Write.
   - A git `post-commit` hook runs the same update after every commit, which covers changes made outside Claude Code.
   - Any other agent, or any change made with shell commands, must run `graphify update .` itself after changing files.
   - `graphify update` only re-reads code and document structure. After a large change to README.md or other docs, run `/graphify . --update` so the LLM-extracted concepts are refreshed too.
   - After changing `package.json` or `tsconfig.json`, graphify rebuilds the whole code graph and can drop LLM-extracted concepts. Run `/graphify . --update` afterwards to restore them.
5. If `graphify-out/graph.json` is missing, run `/graphify .` to build it before relying on the graph.


## Previews and proposals: always through /hallmark

Run the `/hallmark` skill (the Skill tool, `hallmark`) before you start work on any of these:

- a change to the preview in `.hallmark/` (a new page, a new state, or an edit to an existing one)
- a proposal for a feature that has UI, such as a new engine, screen, pane or dialog
- a design proposal of any size

This file names Hallmark, which counts as the owner naming it, so the skill's verbs apply here too (`redesign`, `audit`).

- A proposal is a Hallmark preview, not a markdown plan or a written spec. Data-layer notes (Rust, guard rules, drivers) can go alongside it as written notes, not code, but the preview is the proposal.
- The preview is built from `.hallmark/build/`: `build.mjs`, the shared build helpers in `kit.mjs`, each engine's pages in its `*-pages.mjs` (data in `*-data.mjs`), and the `page-*.js` and `ypacapy.css` files there. Regenerate it with `node .hallmark/build/build.mjs`. Never edit `.hallmark/preview/` by hand.
- Nothing gets implemented until the owner approves the preview. That covers everything, not only `src/` components and CSS: no Rust commands, drivers, store actions, types, CI, test writing or test runs before approval. Before approval the only work is the preview itself (and the read-only research it needs). Show the preview, then stop and wait.

## Styles: one CSS file per component

- A component's own rules live next to it: `src/components/Foo.css` for `Foo.tsx`, `src/App.css` for `App.tsx`. `src/styles.css` holds only tokens, base and the shared kit (`.btn`, `.field`, `.menu`, `.dialog`, `.ico`, grid, tabs: classes used by more than one component).
- A component imports its CSS as its **first** import: `import "./Foo.css";`. `main.tsx` imports `styles.css` before `App`. This makes the bundle load the shared kit first, then each parent before its children. Keep that order.
- All CSS is still global. A per-component file is a place to put rules, not a scope. Prefix new classes with the component's area (`jv-`, `erd-`, `auth-`, `upd-`) so they don't collide.
- When two rules have equal specificity, the later one in the bundle wins. Never depend on one file's rule overriding another file's rule at equal specificity. Raise the specificity (`.foo .btn`, not `.btn`) or keep both rules in the same file.
- A few component rules stay in `styles.css` on purpose: they have to load before a later shared rule they interact with. Don't move one out without checking which shared rule it overrides or yields to.
- New rules ported from the Hallmark preview (`.hallmark/build/ypacapy.css`) go into the matching component's CSS file, not at the end of `styles.css`.


## Implementation work: parallel agents, never one long agent

Capy doesn't like to wait. For any frontend (`src/`) or Rust (`src-tauri/`) work bigger than a few edits, don't hand the whole job to one agent and sit waiting on it.

This starts only after the work is approved. When the work needs a Hallmark preview (see above), no agent is launched until the owner approves it.

- Split the work into independent slices first: Rust commands and drivers, store actions and types, components and their CSS, preview sync. Give each slice its own implementation agent and launch them **in one message** so they run at the same time.
- Write tests in parallel with the code. Start a separate test agent (Rust `#[test]`s, frontend checks) alongside the implementation agents. Don't wait for the code to finish before tests get written.
- Writing tests and running them are different things. The test agent only writes them; it doesn't run them. Running tests (`cargo test`, `bun test`, Docker or cross-target builds) happens once, in the main session, after the merge.
- Each agent gets a narrow, explicit scope: which files it owns, which it must not touch, and the contract it builds against (command names, payload types, store shape). Settle that contract before launching so slices don't block each other or edit the same file.
- Slices that truly depend on each other (a component that needs a new Rust command's types) build against the agreed contract, not the finished code.
- When the agents finish, the main session merges, runs `bun run typecheck`, `bun run build` and `cargo test`, and fixes the seams.
- Small jobs (a handful of edits in one or two files) stay inline. Don't spawn agents for those.
