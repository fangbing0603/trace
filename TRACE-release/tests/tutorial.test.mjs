import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { compilePack } from "../src/config.mjs";
import { createGame } from "../src/game.mjs";
import { createSaves } from "../src/saves.mjs";
import { autoTutorialUnit, moveTutorial, observeTutorial, recordTutorialScene, restoreTutorial,
  tutorialReady, tutorialReviewScene, tutorialUnits } from "../src/tutorial.mjs";

const data = compilePack(JSON.parse(await readFile(new URL("../cases/trace-case01.pack.json", import.meta.url), "utf8")));
const initial = "E-01-002";
const nextEvidence = "E-01-003";
const stepId = n => "T-01-" + String(n).padStart(3, "0");

function begin() {
  const game = createGame(data);
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "story-skip" });
  const lesson = restoreTutorial(data, game.state);
  const act = (type, details, gameAction = true) => {
    const before = game.state;
    const action = { type, ...details };
    if (gameAction) assert.ok(game.dispatch(action), type);
    observeTutorial(data, lesson, before, game.state, action);
  };
  const expect = (number, ready) => {
    assert.equal(lesson.unit + 1, number);
    assert.equal(tutorialReady(lesson), ready);
  };
  const advance = () => assert.ok(moveTutorial(lesson, 1));
  return { game, lesson, act, expect, advance };
}

function firstSearch(act) {
  act("open", { id: initial });
  act("phrase", { id: data.evidence.get(initial).phrases[0].id });
  act("search");
}

test("operation units wait for the renderer to advance and TRACE still requires confirmation", () => {
  const { game, lesson, act, expect, advance } = begin();
  assert.deepEqual(tutorialUnits.map(unit => unit.ids),
    [[1, 2], [3, 4], [12, 5], [13], [6], [7], [8, 9], [10, 14], [11, 15, 16], [17]].map(group => group.map(stepId)));
  assert.deepEqual(new Set(Object.keys(data.cases.get("CASE-01").tutorial)), new Set(tutorialUnits.flatMap(unit => unit.ids)));
  expect(1, false); assert.equal(moveTutorial(lesson, 1), false);
  assert.ok(autoTutorialUnit(lesson));
  act("open", { id: initial }); expect(1, true); advance();
  act("phrase", { id: data.evidence.get(initial).phrases[0].id }); expect(2, false);
  act("search"); expect(2, true); advance();
  act("search"); expect(3, false);
  act("open", { id: nextEvidence }); expect(3, true); advance();
  expect(4, false); act("library-close", {}, false); expect(4, false);
  act("library-open", {}, false); expect(4, false);
  act("library-close", {}, false); expect(4, true); advance();
  act("mode", { mode: "verification" }); expect(5, true); advance();
  act("segment", { id: "S-01-003" }); expect(6, true); advance();
  act("put", { id: initial, slot: 0 }); expect(7, true); advance();
  expect(8, true);
  assert.ok(!autoTutorialUnit(lesson));
  assert.equal(game.state.progress.mode, "verification");
  assert.match(tutorialUnits[lesson.unit].copy, /本次演示无需提交/);
  const proofScene = tutorialReviewScene(data, game.state, lesson);
  assert.equal(proofScene.state.progress.mode, "verification");
  act("mode", { mode: "search", tutorialDraft: lesson.draft }); expect(8, true); advance();
  assert.equal(game.state.progress.selectedSegmentId, null);
  assert.deepEqual(game.state.progress.slots, [null, null, null]);
  assert.deepEqual(game.state.progress.passed, []);
  assert.deepEqual(game.state.owned, [initial, nextEvidence]);
  act("trace-open", {}, false); expect(9, true);
  assert.ok(!autoTutorialUnit(lesson));
  advance(); expect(10, true);
  assert.equal(moveTutorial(lesson, 1), false);
});

test("review and load preserve earned actions and only the practice draft is reverted on return", () => {
  const { game, lesson, act, expect, advance } = begin();
  firstSearch(act);
  expect(1, true); advance(); expect(2, true); advance(); expect(3, false);
  act("open", { id: nextEvidence }); expect(3, true);
  const legacy = restoreTutorial(data, game.state, { done: false, step: "T-01-005" });
  assert.equal(legacy.unit, 2);
  assert.ok(tutorialReady(legacy));
  assert.ok(restoreTutorial(data, game.state, { done: true, step: "helpers" }).done);
  advance(); act("library-open", {}, false); act("library-close", {}, false); advance();
  act("mode", { mode: "verification" }); expect(5, true); advance();
  act("mode", { mode: "search" }); expect(6, false);
  act("mode", { mode: "verification" }); expect(6, false);
  assert.ok(game.dispatch({ type: "segment", id: "S-01-002" }));
  assert.ok(game.dispatch({ type: "put", id: nextEvidence, slot: 2 }));
  act("segment", { id: "S-01-003" }); advance();
  act("put", { id: initial, slot: 0 }); expect(7, true);
  const beforeReview = structuredClone(game.state);
  assert.ok(moveTutorial(lesson, -1));
  expect(6, true);
  assert.deepEqual(game.state, beforeReview);
  const values = new Map();
  const saves = createSaves(data, () => ({
    getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
  }));
  assert.ok(saves.write("1", game.state, 1, lesson));
  const loaded = saves.read("1");
  const resumed = createGame(data, loaded.state);
  const restored = restoreTutorial(data, resumed.state, loaded.tutorial);
  assert.equal(restored.unit, 5);
  assert.equal(restored.furthest, 6);
  assert.ok(tutorialReady(restored));
  assert.ok(resumed.dispatch({ type: "mode", mode: "search", tutorialDraft: restored.draft }));
  assert.equal(resumed.state.progress.selectedSegmentId, "S-01-002");
  assert.deepEqual(resumed.state.progress.slots, [null, null, nextEvidence]);
});

test("review scenes rewind the reader and mode while replay cannot collect or change live progress", () => {
  const { game, lesson, act, advance } = begin();
  act("open", { id: initial }); advance();
  act("phrase", { id: data.evidence.get(initial).phrases[0].id });
  act("search"); advance();
  const ui = { menu: false, library: { expanded: false }, scroll: [["results", 13]] };
  assert.ok(recordTutorialScene(lesson, game.state.progress, ui));
  act("open", { id: nextEvidence }); advance();
  act("library-open", {}, false); act("library-close", {}, false); advance();
  act("mode", { mode: "verification" }); advance();
  const live = structuredClone(game.state);
  assert.ok(moveTutorial(lesson, -1));
  assert.ok(moveTutorial(lesson, -1));
  const drawer = tutorialReviewScene(data, game.state, lesson);
  assert.equal(drawer.state.progress.mode, "investigation");
  assert.ok(drawer.library.expanded);
  assert.ok(moveTutorial(lesson, -1));
  const results = tutorialReviewScene(data, game.state, lesson);
  assert.equal(results.state.progress.readerView, "results");
  assert.deepEqual(results.state.progress.results.ids, [nextEvidence]);
  assert.deepEqual(results.scroll, ui.scroll);
  const review = createGame(data, results.state, { review: true });
  assert.ok(review.dispatch({ type: "open", id: nextEvidence }));
  assert.ok(review.dispatch({ type: "phrase", id: data.evidence.get(nextEvidence).phrases[0].id }));
  assert.ok(review.dispatch({ type: "search" }));
  assert.deepEqual(review.state.progress.results.ids, []);
  assert.ok(!review.dispatch({ type: "verify" }));
  assert.deepEqual(review.state.owned, live.owned);
  assert.deepEqual(review.state.progress.read, live.progress.read);
  assert.deepEqual(review.state.progress.traceQueue, live.progress.traceQueue);
  assert.deepEqual(review.state.library, live.library);
  assert.deepEqual(game.state, live);
  assert.ok(!autoTutorialUnit(lesson));
});
