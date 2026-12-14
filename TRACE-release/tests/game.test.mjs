import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { compilePack } from "../src/config.mjs";
import { availableEvidence, boardState, canSubmitVerification, createGame, evidenceList, storyLines } from "../src/game.mjs";
import { createSaves } from "../src/saves.mjs";

const pack = JSON.parse(await readFile(new URL("../cases/trace-test.pack.json", import.meta.url), "utf8"));
const data = compilePack(pack);
const notice = "TEST-E-NOTICE";
const log = "TEST-E-LOG";
const receipt = "TEST-E-RECEIPT";
const actor = "TEST-SEG-A1";
const handoff = "TEST-SEG-A2";

function play(config = data) {
  const game = createGame(config);
  const act = (type, props = {}) => assert.equal(game.dispatch({ type, ...props }), true, type);
  const search = (item, phrase) => {
    act("open", { id: item });
    act("phrase", { id: phrase });
    act("search");
  };
  act("advance");
  return { game, act, search };
}

test("configuration rejects unknown node references, invalid combinations and test evidence in release", () => {
  const badGraph = structuredClone(pack);
  badGraph.cases[0].graph.edges[0].from = "missing";
  assert.throws(() => compilePack(badGraph), /端点无效/);
  const badReport = structuredClone(pack);
  badReport.cases[0].report.checks[0].acceptedSets[0] = [log, log];
  assert.throws(() => compilePack(badReport), /重复引用/);
  assert.throws(() => compilePack({ ...pack, environment: "release" }), /测试内容/);
});

test("display numbers are consecutive within each case and exclude the report", () => {
  const misnumbered = structuredClone(pack);
  misnumbered.evidence[0].displayNumber = 4;
  assert.throws(() => compilePack(misnumbered), /从 1 连续排列/);
  misnumbered.evidence[0].displayNumber = 2;
  assert.throws(() => compilePack(misnumbered), /证物编号重复/);

  const mixed = structuredClone(pack);
  mixed.cases[0].report.sourceEvidenceId = notice;
  assert.throws(() => compilePack(mixed), /待核验报告不能作为证物/);
});

test("search reevaluates prerequisites, deduplicates results and separates collecting from reading", () => {
  const { game, act, search } = play();
  assert.deepEqual(game.state.progress.read, []);
  assert.deepEqual(game.state.owned, [notice]);
  const initialBoard = boardState(data, game.state);
  assert.deepEqual(initialBoard.nodes.map(node => node.confirmed), [false, false]);
  assert.equal(initialBoard.edges.length, 0);
  search(notice, "TEST-P-CHECKLIST");
  assert.deepEqual(game.state.progress.results.ids, []);
  search(notice, "TEST-P-CLOCK");
  assert.deepEqual(game.state.owned, [notice, log]);
  assert.equal(boardState(data, game.state).nodes[0].confirmed, false);
  const queue = game.state.progress.traceQueue;
  act("search");
  assert.deepEqual(game.state.owned, [notice, log]);
  assert.deepEqual(game.state.progress.traceQueue, queue);
  assert.match(game.state.progress.results.message, /已收录/);
  search(notice, "TEST-P-CHECKLIST");
  act("mode", { mode: "board" });
  assert.deepEqual(game.state.owned, [notice, log, receipt]);
  assert.deepEqual(game.state.progress.read, [notice]);
  assert.equal(boardState(data, game.state).nodes[1].confirmed, false);
  assert.equal(boardState(data, game.state).edges.length, 0);
  act("open", { id: log });
  assert.equal(boardState(data, game.state).nodes[0].confirmed, true);
  act("open", { id: receipt });
  assert.equal(boardState(data, game.state).nodes[1].confirmed, true);
  assert.equal(boardState(data, game.state).edges[0].id, "TEST-EDGE-HANDOFF");
  assert.match(game.state.progress.traceQueue[0], /搜集完毕/);
});

test("verification is available early and rejects missing, extra or wrong evidence", () => {
  const { game, act, search } = play();
  act("mode", { mode: "verification" });
  act("segment", { id: handoff });
  assert.equal(canSubmitVerification(game.state), false);
  assert.equal(game.dispatch({ type: "verify" }), false);
  act("put", { id: notice, slot: 2 });
  assert.equal(canSubmitVerification(game.state), true);
  act("verify");
  assert.equal(game.state.progress.feedback.code, "mismatch");
  assert.equal(game.state.progress.selectedSegmentId, handoff);
  assert.deepEqual(game.state.progress.slots, [null, null, notice]);
  act("remove", { slot: 2 });
  assert.deepEqual(game.state.owned, [notice]);
  search(notice, "TEST-P-CLOCK");
  act("put", { id: log, slot: 2 });
  assert.equal(game.dispatch({ type: "put", id: log }), false);
  act("verify");
  assert.equal(game.state.progress.feedback.code, "insufficient");
  act("segment", { id: "TEST-SEG-A0" });
  act("verify");
  assert.equal(game.state.progress.feedback.code, "wrong_statement");
  search(log, "TEST-P-RECEIPT");
  act("segment", { id: handoff });
  act("put", { id: receipt });
  act("put", { id: notice });
  act("verify");
  assert.equal(game.state.progress.feedback.code, "mismatch");
  act("remove", { slot: 1 });
  act("verify");
  assert.equal(game.state.phase, "check-passed");
  assert.deepEqual(game.state.progress.slots, [null, null, null]);
});

test("partial pass keeps its story and the last mandatory check opens the case closure", () => {
  const { game, act, search } = play();
  search(notice, "TEST-P-CLOCK");
  act("mode", { mode: "verification" });
  act("segment", { id: actor });
  act("put", { id: log });
  act("verify");
  assert.equal(game.dispatch({ type: "advance" }), false);
  act("dismiss-check-result");
  assert.equal(game.state.phase, "check-story");
  assert.match(storyLines(data, game.state)[0].text, /接下来/);
  act("advance");
  assert.equal(game.state.phase, "investigation");
  assert.equal(game.state.progress.passed.length, 1);
  search(log, "TEST-P-RECEIPT");
  act("segment", { id: handoff });
  act("put", { id: receipt });
  act("put", { id: log });
  act("verify");
  act("dismiss-check-result");
  assert.equal(game.state.phase, "case-closure");
  assert.equal(game.state.progress.passed.length, 2);
  act("advance");
  assert.equal(game.state.phase, "stage-end");
  assert.equal(game.state.pendingChapterId, "FW-CASE-02");
});

test("portable evidence stays visible and needs explicit permission in a later case", () => {
  const nextPack = structuredClone(pack);
  const next = nextPack.chapters[2];
  Object.assign(next, { status: "playable", caseId: "TEST-CASE-B" });
  const nextNotice = "TEST-E-NEXT";
  nextPack.evidence.push({ ...nextPack.evidence[0], id: nextNotice, caseId: next.caseId, phrases: [] });
  const endLine = [{ id: "TEST-B-END", speaker: "TRACE", text: "虚构第二案总结。" }];
  nextPack.cases.push({
    id: next.caseId, title: "虚构后案", initialEvidenceIds: [nextNotice], searchRules: [],
    graph: { nodes: [], edges: [] },
    report: {
      segments: [{ id: "target", text: "需核对。", selectable: true }],
      checks: [{ id: "check", segmentId: "target", acceptedSets: [[nextNotice]], replacementText: "已核对。",
        successStory: [{ id: "done", speaker: "TRACE", text: "核验通过。" }] }],
      requiredCheckIds: ["check"],
    },
    trace: { dialogues: [], hintTracks: [], summary: endLine },
  });
  function finishFirst(config) {
    const { game, act, search } = play(config);
    search(notice, "TEST-P-CLOCK");
    search(log, "TEST-P-RECEIPT");
    act("mode", { mode: "verification" });
    for (const [id, ids] of [[actor, [log]], [handoff, [log, receipt]]]) {
      act("segment", { id });
      for (const evidence of ids) act("put", { id: evidence });
      act("verify");
      act("dismiss-check-result");
      if (game.state.phase === "check-story") act("advance");
    }
    act("advance");
    return game.state;
  }
  const local = compilePack(nextPack);
  const state = finishFirst(local);
  assert.equal(state.chapterId, next.id);
  assert.deepEqual(evidenceList(local, state).map(item => item.id), [nextNotice, log]);
  assert.deepEqual(evidenceList(local, state).map(item => item.displayNumber), [1, 2]);
  assert.deepEqual([...availableEvidence(local, state)], [nextNotice]);
  assert.ok(state.owned.includes(receipt));
  assert.deepEqual(state.completed[1].read, [notice, log]);
  nextPack.cases[1].importedEvidenceIds = [log];
  const shared = compilePack(nextPack);
  assert.equal(availableEvidence(shared, finishFirst(shared)).has(log), true);
});

test("saved draft prioritizes the independent auto slot and falls back when it is malformed", () => {
  const { game, act, search } = play();
  const values = new Map();
  const saves = createSaves(data, () => ({
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
  }));
  search(notice, "TEST-P-CLOCK");
  act("mode", { mode: "verification" });
  act("segment", { id: actor });
  act("put", { id: log });
  assert.equal(saves.write("auto", game.state), true);
  act("remove", { slot: 0 });
  assert.equal(saves.write("1", game.state), true);
  assert.deepEqual(saves.latest().state.progress.slots, [log, null, null]);
  values.set([...values.keys()].find(key => key.endsWith("autoSave")), "broken");
  assert.deepEqual(saves.latest().state.progress.slots, [null, null, null]);
  assert.equal(createSaves(data, () => { throw Error("storage denied"); }).write("auto", game.state), false);
});

test("the shared slot list preserves legacy saves and reads the newest valid manual record by save time", () => {
  const { game } = play();
  const values = new Map();
  const saves = createSaves(data, () => ({
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
  }));
  assert.deepEqual(saves.listSlots(), [
    { id: "auto", kind: "auto", record: null },
    ...["1", "2", "3"].map(id => ({ id, kind: "manual", record: null })),
  ]);
  const prefix = `trace:${data.pack.environment}:${data.pack.contentVersion}:`;
  const legacy = { saveVersion: 1, contentVersion: data.pack.contentVersion, state: game.state };
  values.set(prefix + "manual:1", JSON.stringify({ ...legacy, savedAt: 10, playtimeSeconds: 900 }));
  values.set(prefix + "manual:2", JSON.stringify({ ...legacy, savedAt: 20 }));
  values.set(prefix + "manual:3", JSON.stringify({ ...legacy, savedAt: 30, state: null }));
  assert.deepEqual(saves.listSlots().map(item => item.record?.savedAt ?? null), [null, 10, 20, null]);
  assert.equal(saves.latest().savedAt, 20);
  assert.equal(saves.latest().playtimeSeconds, undefined);
  assert.equal(saves.write("4", game.state), false);
  assert.equal(values.has(prefix + "manual:4"), false);
  assert.equal(saves.write("auto", game.state, 42), true);
  assert.equal(saves.listSlots()[0].record.playtimeSeconds, 42);
  assert.equal(saves.read("1").savedAt, 10);
  assert.equal(saves.read("1").playtimeSeconds, 900);
});
