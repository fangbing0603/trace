import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { compilePack } from "../src/config.mjs";
import { boardState, createGame } from "../src/game.mjs";
import { createSaves } from "../src/saves.mjs";
import { storyNode } from "../src/story.mjs";
import { mediaLayoutPreference } from "../src/media-layout.mjs";

const file = new URL("../cases/trace-case01.pack.json", import.meta.url);
const data = compilePack(JSON.parse(await readFile(file, "utf8")));
const [plan, declaration, dinner, china, usa] = [2, 3, 4, 5, 6].map(n => `E-01-00${n}`);

test("case 01 selects document templates without changing the source text or splitting a search phrase", () => {
  assert.deepEqual([plan, declaration, dinner, china, usa].map(id => data.evidence.get(id).readingTemplate),
    ["T01", "T03", "T02", "T02", "T03"]);
  assert.equal(data.cases.get("CASE-01").report.readingTemplate, "T04");
  const copied = structuredClone(data.pack);
  const news = copied.evidence.find(item => item.id === dinner);
  assert.equal(news.body.slice(0, news.paragraphBreaks[0]).at(-1), "。");
  news.paragraphBreaks = [news.body.indexOf(news.phrases[0].text) + 1];
  assert.throws(() => compilePack(copied), /不能切开检索短语/);
  delete news.paragraphBreaks;
  news.titleParts = ["替换", "标题"];
  assert.throws(() => compilePack(copied), /须保留原始标题/);
  delete news.titleParts;
  news.figure = { src: "./approved.webp", alt: "配图", caption: "图注", credit: { text: "来源", url: "https://example.org/" } };
  assert.doesNotThrow(() => compilePack(copied));
});

test("document media layout keeps editorial overrides and uses the image ratio in auto mode", () => {
  assert.deepEqual([dinner, china, usa].map(id => data.evidence.get(id).mediaLayout),
    ["stacked", "side-by-side", "full-width-image"]);
  assert.equal(mediaLayoutPreference("auto", true, 1024, 384), "stacked");
  assert.equal(mediaLayoutPreference(undefined, true, 450, 299), "side-by-side");
  assert.equal(mediaLayoutPreference("auto", true, 400, 200), "side-by-side");
  assert.equal(mediaLayoutPreference("auto", true), "stacked");
  assert.equal(mediaLayoutPreference("side-by-side", true, 1024, 384), "side-by-side");
  assert.equal(mediaLayoutPreference("text-only", true, 450, 299), "text-only");
  assert.equal(mediaLayoutPreference("full-width-image", false), "text-only");
  const copied = structuredClone(data.pack);
  copied.evidence.find(item => item.id === dinner).mediaLayout = "unknown";
  assert.throws(() => compilePack(copied), /图文布局无效/);
});

function play() {
  const game = createGame(data);
  const act = (type, args) => assert.ok(game.dispatch({ type, ...args }), type);
  const open = id => act("open", { id });
  act("advance");
  act("story-skip");
  assert.equal(game.state.phase, "investigation");
  function collectMainPath() {
    for (const source of [plan, declaration, dinner]) {
      open(source);
      act("phrase", { id: data.evidence.get(source).phrases[0].id });
      act("search");
    }
  }
  return { game, act, open, collectMainPath };
}

test("approved opening plays both independent branches and restores a save at the choice", () => {
  let game = createGame(data);
  assert.equal(game.state.phase, "case-title");
  assert.equal(game.state.chapterId, "CHAPTER-01");
  assert.equal(game.state.progress, null);
  assert.ok(game.dispatch({ type: "advance" }));
  const visited = [];
  const values = new Map();
  const slots = createSaves(data, () => ({ getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }));
  while (game.state.phase === "case-story") {
    const node = storyNode(data, game.state);
    assert.equal(game.dispatch({ type: "story-next", nodeId: node.id }), false);
    visited.push(node.id);
    assert.ok(game.dispatch({ type: "story-read", id: node.id }));
    if (node.choices) {
      assert.equal(game.dispatch({ type: "story-next", nodeId: node.id }), false);
      assert.ok(slots.write("auto", game.state, 42, { step: "open", done: false }));
      const stored = slots.latest();
      assert.deepEqual(stored.tutorial, { step: "open", done: false });
      assert.equal(stored.playtimeSeconds, 42);
      game = createGame(data, stored.state);
      assert.equal(storyNode(data, game.state).id, node.id);
      assert.equal(game.state.storyHistory.length, 4);
      const accepted = createGame(data, stored.state);
      assert.ok(accepted.dispatch({ type: "story-choice", nodeId: node.id, id: "accept" }));
      const acceptance = storyNode(data, accepted.state);
      assert.equal(acceptance.scriptId, "D-00-005");
      assert.ok(accepted.dispatch({ type: "story-read", id: acceptance.id }));
      assert.ok(accepted.dispatch({ type: "story-next", nodeId: acceptance.id }));
      assert.equal(storyNode(data, accepted.state).scriptId, "D-00-006");
      assert.ok(game.dispatch({ type: "story-choice", nodeId: node.id, id: "reluctant" }));
    } else assert.ok(game.dispatch({ type: "story-next", nodeId: node.id }));
  }
  assert.deepEqual(visited.slice(4, 8), ["D-00-017", "D-00-018", "D-00-019", "BEFORE-01-06"]);
  assert.equal(visited.length, 16);
  assert.equal(new Set(visited).size, 16);
  assert.equal(game.state.phase, "investigation");
  assert.deepEqual(game.state.owned, [plan]);
  assert.equal(game.state.progress.hint, "调查任务：核实美国暂缓关税上调的原因。");
  assert.deepEqual(game.state.storyChoices,
    [{ chapterId: "CHAPTER-01", part: "before", nodeId: "BEFORE-01-04", choiceId: "reluctant" }]);
  assert.ok(slots.write("2", game.state));
  assert.deepEqual(slots.read("2").state.storyChoices, game.state.storyChoices);
  const oldOpening = { ...createGame(data).state, chapterId: "PROLOGUE", phase: "prologue", lineIndex: 1 };
  assert.ok(slots.write("1", oldOpening));
  const migrated = createGame(data, slots.read("1").state);
  assert.equal(migrated.state.phase, "case-story");
  assert.equal(storyNode(data, migrated.state).id, "BEFORE-01-01");
});

test("skip follows its segment target and future after-story leads to case completion", () => {
  const edited = structuredClone(data.pack);
  const chapter = edited.chapters[1];
  chapter.cinematic.before.skipTo = "BEFORE-01-08";
  chapter.cinematic.after = { entry: "after-line", exit: "case-complete", skipTo: "end",
    nodes: [{ id: "after-line", speaker: "TRACE", text: "测试", background: "observation-station", screen: "black", next: "end" }] };
  const compiled = compilePack(edited);
  const game = createGame(compiled);
  assert.ok(game.dispatch({ type: "advance" }));
  assert.ok(game.dispatch({ type: "story-skip" }));
  assert.equal(storyNode(compiled, game.state).id, "BEFORE-01-08");
  assert.equal(game.state.storyHistory, undefined);

  const { game: played, act, collectMainPath } = play();
  collectMainPath();
  act("mode", { mode: "verification" });
  act("segment", { id: "S-01-002" });
  for (const id of [declaration, china, usa]) act("put", { id });
  act("verify");
  act("dismiss-check-result");
  const closed = createGame(compiled, played.state);
  assert.ok(closed.dispatch({ type: "advance" }));
  assert.equal(storyNode(compiled, closed.state).id, "after-line");
  assert.ok(closed.dispatch({ type: "story-skip" }));
  assert.equal(closed.state.phase, "case-complete");
  assert.ok(closed.dispatch({ type: "advance" }));
  assert.equal(closed.state.phase, "stage-end");
});

test("case 01 keeps the machine report outside evidence and updates five nodes only after reading", () => {
  for (const [first, second, side] of [[china, usa, "中方"], [usa, china, "美方"]]) {
    const { game, act, open, collectMainPath } = play();
    assert.deepEqual(game.state.owned, [plan]);
    assert.equal(data.evidence.has("E-01-001"), false);
    assert.equal(data.cases.get("CASE-01").report.sourceEvidenceId, "E-01-001");
    assert.deepEqual([plan, declaration, dinner, china, usa].map(id => data.evidence.get(id).displayNumber), [1, 2, 3, 4, 5]);
    const initial = boardState(data, game.state);
    assert.equal(initial.nodes.length, 5);
    assert.ok(initial.nodes.every(node => !node.confirmed && !node.label && !node.description));
    assert.equal(initial.edges.length, 0);
    assert.equal(initial.complete, false);
    collectMainPath();
    assert.deepEqual(game.state.progress.results.ids, [china, usa]);
    const early = boardState(data, game.state);
    assert.deepEqual(early.nodes.map(node => node.confirmed), [true, true, true, false, false]);
    assert.equal(early.edges.length, 2);
    assert.deepEqual(early.layout, { columns: 4, lanes: 2 });
    assert.ok(early.nodes[1].position.lane < early.nodes[2].position.lane);
    act("search");
    assert.deepEqual(game.state.owned, [plan, declaration, dinner, china, usa]);
    assert.match(game.state.progress.results.message, /已收录/);
    open(first);
    const partial = boardState(data, game.state);
    assert.deepEqual(partial.nodes.map(node => node.confirmed), [true, true, true, true, false]);
    assert.match(partial.nodes[3].description, new RegExp(side));
    assert.equal(partial.edges.length, 3);
    assert.equal(partial.complete, false);
    open(second);
    const complete = boardState(data, game.state);
    assert.ok(complete.nodes.every(node => node.confirmed));
    assert.equal(complete.edges.length, 4);
    assert.match(complete.nodes[3].description, /中方.*美方/);
    assert.match(complete.nodes[3].summary, /双方/);
    assert.deepEqual(complete.nodes.map(node => node.position), initial.nodes.map(node => node.position));
    assert.deepEqual(complete.edges.map(({ from, to }) => [from.at(-1), to.at(-1)]).sort(),
      [["1", "2"], ["1", "3"], ["3", "4"], ["4", "5"]]);
    assert.equal(complete.complete, true);
  }
});

test("approved closing summary and inserted archive references are validated", () => {
  const sample = structuredClone(data.pack);
  const chapterCase = sample.cases[0];
  chapterCase.trace.closureSummary.keywords[0].knowledgeId = "KNOWLEDGE-FUTURE";
  assert.doesNotThrow(() => compilePack(sample));
  assert.deepEqual(chapterCase.trace.closureSummary.keywords.map(keyword => keyword.label),
    ["非正式机制", "场边会晤", "双边共识"]);
  assert.equal(chapterCase.trace.closureSummary.draft, undefined);
  assert.match(sample.chapters[1].cinematic.after.nodes.at(-1).text, /杭州峰会/);
  const unknownArchive = structuredClone(sample);
  unknownArchive.chapters[1].cinematic.archiveUpdate.sourceIds = ["unknown"];
  assert.throws(() => compilePack(unknownArchive), /未知/);
  chapterCase.trace.closureSummary.keywords.push({ label: "超出三个" });
  assert.throws(() => compilePack(sample), /结案总结/);
  chapterCase.trace.closureSummary.keywords.pop();
  chapterCase.report.checks[0].replacementHighlight = "不是修订稿的原文";
  assert.throws(() => compilePack(sample), /高亮/);
});

test("case 01 requires exact scheme A and ends in the terminal before the reserved next chapter", () => {
  const { game, act, collectMainPath } = play();
  collectMainPath();
  act("mode", { mode: "verification" });
  assert.equal(game.dispatch({ type: "segment", id: "S-01-001" }), false);
  act("put", { id: china });
  for (const id of ["S-01-003", "S-01-004"]) {
    act("segment", { id });
    assert.equal(game.state.progress.selectedSegmentId, id);
    act("verify");
    assert.equal(game.state.progress.feedback.code, "wrong_statement");
    assert.match(game.state.progress.feedback.message, /哪一方/);
  }
  act("segment", { id: "S-01-002" });
  act("put", { id: usa });
  act("verify");
  assert.match(game.state.progress.feedback.message, /峰会宣言/);
  act("remove", { slot: 0 });
  act("put", { id: declaration });
  act("verify");
  assert.match(game.state.progress.feedback.message, /中美双方/);
  act("put", { id: plan });
  act("verify");
  assert.equal(game.state.progress.feedback.code, "mismatch");
  act("remove", { slot: 2 });
  act("put", { id: china });
  act("verify");
  assert.equal(game.state.phase, "check-passed");
  act("dismiss-check-result");
  assert.equal(game.state.phase, "case-closure");
  assert.deepEqual(data.pack.cases[0].report.checks[0].successStory[0].sourceIds, ["SRC-01-016"]);
  act("advance");
  assert.equal(storyNode(data, game.state).id, "D-01-027");
  const storage = new Map();
  const saves = createSaves(data, () => ({ getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) }));
  for (const [i, screen] of ["case-revised", "case-revised", "archive-update", "archive-update", "case-mechanism",
    "case-mechanism", "case-mechanism"].entries()) {
    const node = storyNode(data, game.state);
    assert.equal(node.id, "D-01-" + String(i + 27).padStart(3, "0"));
    assert.equal(node.screen, screen);
    act("story-read", { id: node.id });
    assert.ok(saves.write("auto", game.state));
    const restored = createGame(data, saves.latest().state);
    assert.equal(storyNode(data, restored.state).id, node.id);
    assert.equal(storyNode(data, restored.state).screen, screen);
    assert.deepEqual(restored.state.progress.passed, game.state.progress.passed);
    act("story-next", { nodeId: node.id });
  }
  assert.equal(game.state.phase, "case-complete");
  assert.ok(saves.write("1", game.state));
  assert.equal(createGame(data, saves.read("1").state).state.phase, "case-complete");
  act("advance");
  assert.equal(game.state.phase, "stage-end");
  assert.equal(game.state.pendingChapterId, "CHAPTER-02");
});

test("case 01 restores pending success, closure and compatible earlier end states", () => {
  const { game, act, collectMainPath } = play();
  collectMainPath();
  act("mode", { mode: "verification" });
  act("segment", { id: "S-01-002" });
  for (const id of [declaration, china, usa]) act("put", { id });
  act("verify");
  const values = new Map();
  const saves = createSaves(data, () => ({
    getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
  }));
  assert.equal(saves.write("auto", game.state), true);
  const pending = createGame(data, saves.latest().state);
  assert.equal(pending.state.phase, "check-passed");
  assert.equal(pending.dispatch({ type: "verify" }), false);
  assert.equal(pending.dispatch({ type: "dismiss-check-result" }), true);
  assert.equal(saves.write("1", pending.state), true);
  const closure = createGame(data, saves.read("1").state);
  assert.equal(closure.state.phase, "case-closure");
  assert.equal(closure.dispatch({ type: "verify" }), false);
  assert.equal(closure.dispatch({ type: "dismiss-check-result" }), false);
  assert.deepEqual(closure.state.progress.passed, game.state.progress.passed);
  assert.deepEqual(boardState(data, closure.state), boardState(data, game.state));

  const legacySummary = { ...closure.state, phase: "summary", lineIndex: 1 };
  assert.equal(saves.write("2", legacySummary), true);
  assert.deepEqual(createGame(data, saves.read("2").state).state, closure.state);
  const legacyStory = { ...game.state, phase: "check-story" };
  assert.equal(saves.write("3", legacyStory), true);
  const resumedStory = createGame(data, saves.read("3").state);
  assert.equal(resumedStory.dispatch({ type: "advance" }), true);
  assert.deepEqual(resumedStory.state, closure.state);
});

test("case 01 resumes old saves while discarding only the retired background selection", () => {
  const { game, act, collectMainPath } = play();
  collectMainPath();
  act("mode", { mode: "verification" });
  act("put", { id: declaration });
  const values = new Map();
  const saves = createSaves(data, () => ({
    getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
  }));
  const oldState = structuredClone(game.state);
  oldState.progress.selectedSegmentId = "S-01-001";
  oldState.progress.feedback = { code: "wrong_statement", message: "旧背景选择" };
  assert.equal(saves.write("1", oldState), true);
  const restored = saves.read("1").state;
  assert.equal(restored.progress.selectedSegmentId, null);
  assert.equal(restored.progress.feedback, null);
  assert.deepEqual(restored.owned, game.state.owned);
  assert.deepEqual(restored.progress.slots, game.state.progress.slots);
  const savedBoard = boardState(data, game.state);
  assert.deepEqual(savedBoard.nodes.map(node => node.confirmed), [true, true, true, false, false]);
  assert.deepEqual(boardState(data, restored), savedBoard);

  oldState.progress.selectedSegmentId = "S-01-002";
  assert.equal(saves.write("auto", oldState), true);
  assert.equal(saves.latest().state.progress.selectedSegmentId, "S-01-002");
  assert.deepEqual(boardState(data, saves.latest().state), savedBoard);
});
