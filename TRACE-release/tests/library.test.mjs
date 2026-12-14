import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { compilePack } from "../src/config.mjs";
import { createGame } from "../src/game.mjs";
import { createSaves } from "../src/saves.mjs";

const read = async name => JSON.parse(await readFile(new URL("../cases/" + name, import.meta.url), "utf8"));
const [pack, library] = await Promise.all([read("trace-case01.pack.json"), read("trace-library.json")]);
const data = compilePack(pack, library);

function run(compiled = data) {
  const game = createGame(compiled);
  const act = (type, options) => assert.ok(game.dispatch({ type, ...options }), type);
  act("advance");
  act("story-skip");
  return { game, act };
}

function searchFrom(act, id) {
  act("open", { id });
  act("phrase", { id: data.evidence.get(id).phrases[0].id });
  act("search");
}

function verify(act) {
  for (const id of ["E-01-002", "E-01-003", "E-01-004"]) searchFrom(act, id);
  act("mode", { mode: "verification" });
  act("segment", { id: "S-01-002" });
  ["E-01-003", "E-01-005", "E-01-006"].forEach((id, slot) => act("put", { id, slot }));
  act("verify");
}

const initialTerms = ["K-01-001", "K-01-003"];
const declarationTerms = [...initialTerms, "K-01-002", "K-01-004", "K-01-006"];
const allTerms = [...declarationTerms, "K-01-005"];

test("knowledge is appended when evidence is collected, before it is read", () => {
  const { game, act } = run();
  assert.deepEqual(game.state.library, { termsUnlocked: initialTerms, termsRead: [], archivesUnlocked: [], archivesRead: [] });
  assert.equal(game.dispatch({ type: "library-read", kind: "term", id: "K-01-005" }), false);
  searchFrom(act, "E-01-002");
  assert.deepEqual(game.state.library.termsUnlocked, declarationTerms);
  assert.ok(!game.state.progress.read.includes("E-01-003"));
  act("search");
  assert.deepEqual(game.state.library.termsUnlocked, declarationTerms);
  act("library-read", { kind: "term", id: "K-01-002" });
  assert.deepEqual(game.state.library.termsRead, ["K-01-002"]);
  assert.equal(game.dispatch({ type: "library-read", kind: "term", id: "K-01-002" }), false);
  searchFrom(act, "E-01-003");
  assert.deepEqual(game.state.library.termsUnlocked, allTerms);
  assert.ok(!game.state.progress.read.includes("E-01-004"));
  assert.deepEqual(game.state.library.termsRead, ["K-01-002"]);
});

test("mechanism archives wait for case closure and preserve collected knowledge when continuing", () => {
  const { game, act } = run();
  verify(act);
  assert.equal(game.state.phase, "check-passed");
  assert.deepEqual(game.state.library.archivesUnlocked, []);
  act("dismiss-check-result");
  assert.deepEqual(game.state.library.archivesUnlocked, ["ARC-01"]);
  assert.deepEqual(game.state.library.termsUnlocked, allTerms);
  assert.equal(game.dispatch({ type: "library-read", kind: "archive", id: "ARC-02" }), false);
  assert.equal(game.dispatch({ type: "put", id: "ARC-01", slot: 0 }), false);
  assert.ok(!game.state.owned.includes("K-01-001") && !game.state.owned.includes("ARC-01"));
  act("library-read", { kind: "archive", id: "ARC-01" });
  assert.equal(game.dispatch({ type: "library-read", kind: "archive", id: "ARC-01" }), false);
  act("advance");
  act("story-skip");
  act("advance");
  assert.equal(game.state.phase, "stage-end");
  assert.deepEqual(game.state.library.termsUnlocked, allTerms);
  assert.deepEqual(game.state.library.archivesRead, ["ARC-01"]);
  assert.deepEqual(createGame(data).state.library.archivesUnlocked, []);
});

test("old snapshots migrate from progress, while early slots cannot inherit later library entries", () => {
  const { game, act } = run();
  const store = new Map();
  const saves = createSaves(data, () => ({ getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) }));
  const oldEarly = structuredClone(game.state);
  delete oldEarly.library;
  assert.ok(saves.write("1", oldEarly, 14));
  assert.deepEqual(saves.read("1").state.library, { termsUnlocked: initialTerms, termsRead: [], archivesUnlocked: [], archivesRead: [] });
  verify(act);
  act("dismiss-check-result");
  const oldClosure = structuredClone(game.state);
  delete oldClosure.library;
  assert.ok(saves.write("3", oldClosure, 80));
  assert.deepEqual(saves.read("3").state.library.archivesUnlocked, ["ARC-01"]);
  assert.deepEqual(saves.read("3").state.library.archivesRead, []);
  assert.deepEqual(saves.read("3").state.library.termsUnlocked, allTerms);
  assert.deepEqual(saves.read("3").state.library.termsRead, []);
  act("library-read", { kind: "term", id: "K-01-002" });
  act("library-read", { kind: "archive", id: "ARC-01" });
  assert.ok(saves.write("auto", game.state, 90));
  assert.ok(saves.write("2", game.state, 90));
  assert.deepEqual(saves.read("auto").state.library, saves.read("2").state.library);
  assert.deepEqual(saves.read("2").state.library.archivesRead, ["ARC-01"]);
  assert.deepEqual(saves.read("2").state.library.termsRead, ["K-01-002"]);
  assert.deepEqual(createGame(data, saves.read("1").state).state.library.termsUnlocked, initialTerms);
  oldEarly.library = { ...game.state.library, termsRead: ["K-01-001", "K-01-002", "K-01-018"] };
  assert.ok(saves.write("1", oldEarly));
  assert.deepEqual(saves.read("1").state.library.archivesUnlocked, []);
  assert.deepEqual(saves.read("1").state.library.termsUnlocked, initialTerms);
  assert.deepEqual(saves.read("1").state.library.termsRead, ["K-01-001"]);
});

test("the six workbook entries retain full explanations, assets and validated collection rules", () => {
  assert.deepEqual(data.library.knowledge.map(item => item.id), allTerms);
  assert.ok(data.library.knowledge.every(item => item.lead && item.paragraphs.length && item.sources.length));
  const bilateral = data.library.knowledge.find(item => item.id === "K-01-005");
  assert.equal(bilateral.lead, "两个国家或其代表围绕共同议题进行的会谈。");
  assert.deepEqual(bilateral.paragraphs, ["参与双方就有关议题交换意见、开展沟通或协商。"]);
  assert.deepEqual(data.library.knowledge.filter(item => item.media).map(item => item.id), ["K-01-001", "K-01-002"]);
  const incomplete = structuredClone(library);
  incomplete.knowledge[0].paragraphs = [];
  delete incomplete.knowledge[0].lead;
  assert.throws(() => compilePack(pack, incomplete), /缺少词条正文/);
  const invalidTrigger = structuredClone(library);
  invalidTrigger.knowledge.at(-1).unlock.evidenceIds = ["E-unknown"];
  assert.throws(() => compilePack(pack, invalidTrigger), /收录证物无效/);
  const invalidLayout = structuredClone(library);
  invalidLayout.knowledge[0].mediaLayout = "unknown";
  assert.throws(() => compilePack(pack, invalidLayout), /图文布局无效/);
});
