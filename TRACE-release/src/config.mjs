import { validateCinematic } from "./story.mjs";
import { compileLibrary } from "./library-state.mjs";
import { validMediaLayout } from "./media-layout.mjs";

const requireValue = (ok, message) => {
  if (!ok) throw new Error(message);
};
const hasText = value => typeof value === "string" && Boolean(value.trim());

function checkTitleParts(parts, title, context) {
  requireValue(parts === undefined || (Array.isArray(parts) && parts.length > 1 &&
    parts.every(hasText) && parts.join("") === title), `${context} 的标题分行须保留原始标题。`);
}

function checkFigure(figure, context) {
  if (figure === undefined) return;
  const validSize = value => value === undefined || (Number.isSafeInteger(value) && value > 0);
  requireValue(hasText(figure?.src) && (figure.alt === undefined || typeof figure.alt === "string") &&
    (figure.caption === undefined || hasText(figure.caption)) && validSize(figure.width) && validSize(figure.height) &&
    (figure.credit === undefined || (hasText(figure.credit?.text) &&
      (figure.credit.url === undefined || hasText(figure.credit.url)))), `${context} 的配图或署名无效。`);
}

function checkParagraphBreaks(item, texts) {
  const breaks = item.paragraphBreaks;
  if (breaks === undefined) return;
  requireValue(Array.isArray(breaks) && breaks.every((offset, index) => Number.isSafeInteger(offset) &&
    offset > (breaks[index - 1] ?? 0) && offset < item.body.length &&
    item.body.slice(breaks[index - 1] ?? 0, offset).trim()) &&
    item.body.slice(breaks.at(-1) ?? 0).trim(), `证物 ${item.id} 的正文分段无效。`);
  for (const offset of breaks) {
    for (const text of texts) {
      // Only occurrences crossing the boundary can cut an interactive phrase in two.
      const start = item.body.indexOf(text, Math.max(0, offset - text.length + 1));
      requireValue(start === -1 || start >= offset, `证物 ${item.id} 的正文分段不能切开检索短语。`);
    }
  }
}

function byId(items, kind) {
  requireValue(Array.isArray(items), `${kind}需要数组。`);
  const index = new Map();
  for (const item of items) {
    requireValue(typeof item?.id === "string" && item.id.trim() && !index.has(item.id),
      `${kind}含重复或无效 ID。`);
    index.set(item.id, item);
  }
  return index;
}

function checkRefs(ids, allowed, context) {
  requireValue(Array.isArray(ids) && new Set(ids).size === ids.length &&
    ids.every(id => allowed.has(id)), `${context}含未知或重复引用。`);
}

function checkCondition(condition, allowed, context) {
  if (condition === undefined) return;
  requireValue(condition && typeof condition === "object" && !Array.isArray(condition),
    `${context}条件格式错误。`);
  for (const [key, ids] of Object.entries(condition)) {
    requireValue(["allOf", "anyOf"].includes(key) && ids?.length,
      `${context}条件组无效。`);
    checkRefs(ids, allowed, context);
  }
}

function checkLines(lines, context, lineIds, sources) {
  const index = byId(lines, context);
  requireValue(index.size && [...index.values()].every(line =>
    typeof line.text === "string" && line.text.trim() && typeof line.speaker === "string"),
  `${context}缺少台词或说话人。`);
  for (const id of index.keys()) {
    requireValue(!lineIds.has(id), `${context}台词 ID 重复。`);
    lineIds.add(id);
    const line = index.get(id);
    if (line.sourceIds !== undefined) checkRefs(line.sourceIds, sources, id);
  }
}

function checkClosureSummary(summary, context) {
  if (summary === undefined) return;
  const paragraphs = value => Array.isArray(value) && value.length > 0 && value.every(hasText);
  const { findings, mechanism, keywords, draft } = summary ?? {};
  requireValue(paragraphs(findings) && paragraphs(mechanism) &&
    (draft === undefined || typeof draft === "boolean") &&
    Array.isArray(keywords) && keywords.length >= 2 && keywords.length <= 3 &&
    keywords.every(keyword => hasText(keyword?.label) &&
      (keyword.knowledgeId === undefined || hasText(keyword.knowledgeId))) &&
    new Set(keywords.map(keyword => keyword.label)).size === keywords.length,
  `${context} 的结案总结须有发现、机制观察及 2–3 个不重复关键词。`);
}

export function compilePack(pack, libraryConfig) {
  requireValue(pack?.schemaVersion === 1 && typeof pack.contentVersion === "string" &&
    pack.contentVersion.trim() && typeof pack.title === "string" && pack.title.trim() &&
    ["test", "release"].includes(pack.environment), "案件配置版本或环境无效。");
  const chapters = byId(pack.chapters, "章节");
  const cases = byId(pack.cases, "案件");
  const evidence = byId(pack.evidence, "证物");
  const sources = byId(pack.sources, "来源");
  const caseOrder = new Map();
  requireValue(pack.chapters[0]?.status === "playable", "首个章节必须可进入。");
  for (const [order, chapter] of pack.chapters.entries()) {
    requireValue(["playable", "reserved"].includes(chapter.status) &&
      ["prologue", "case", "epilogue"].includes(chapter.kind), "章节状态或类型无效。");
    if (chapter.status !== "playable") continue;
    validateCinematic(chapter, requireValue);
    if (chapter.cinematic?.archiveUpdate?.sourceIds !== undefined) {
      checkRefs(chapter.cinematic.archiveUpdate.sourceIds, sources, chapter.cinematic.archiveUpdate.id);
    }
    checkFigure(chapter.cinematic?.mechanismPhoto, chapter.id);
    if (chapter.replacedBy !== undefined) requireValue(chapter.kind === "prologue" &&
      chapters.get(chapter.replacedBy)?.status === "playable" && chapters.get(chapter.replacedBy)?.cinematic?.before,
    `${chapter.id} 的新案前剧情无效。`);
    if (chapter.kind !== "case") {
      checkLines(chapter.lines, chapter.id, new Set(), sources);
      continue;
    }
    requireValue(cases.has(chapter.caseId) && !caseOrder.has(chapter.caseId),
      `章节 ${chapter.id} 缺少有效案件。`);
    caseOrder.set(chapter.caseId, order);
  }
  requireValue(caseOrder.size === cases.size, "存在未绑定可玩章节的案件。");

  const phraseIds = new Set();
  const numbers = new Map();
  for (const item of evidence.values()) {
    requireValue(cases.has(item.caseId) && typeof item.body === "string" &&
      typeof item.title === "string" && Number.isInteger(item.displayNumber) && item.displayNumber > 0,
    `证物 ${item.id} 缺少案件、正文或显示编号。`);
    requireValue(item.readingTemplate === undefined || ["T01", "T02", "T03"].includes(item.readingTemplate),
      `证物 ${item.id} 的阅读模板无效。`);
    requireValue(validMediaLayout(item.mediaLayout), `证物 ${item.id} 的图文布局无效。`);
    checkTitleParts(item.titleParts, item.title, item.id);
    checkFigure(item.figure, item.id);
    const used = numbers.get(item.caseId) ?? new Set();
    requireValue(!used.has(item.displayNumber), `案件 ${item.caseId} 的证物编号重复。`);
    used.add(item.displayNumber);
    numbers.set(item.caseId, used);
    checkRefs(item.sourceIds, sources, item.id);
    requireValue(item.archiveNote === undefined || typeof item.archiveNote === "string" && item.archiveNote.trim(),
      `证物 ${item.id} 的档案备注无效。`);
    requireValue(["real", "fictional_report", "fictional_test"].includes(item.origin),
      `证物 ${item.id} 来源类型无效。`);
    if (pack.environment === "release") {
      requireValue(item.origin !== "fictional_test" &&
        item.sourceIds.every(id => sources.get(id).verification === "verified") &&
        (item.origin !== "real" || item.sourceIds.length),
      `正式版证物 ${item.id} 缺少已核验来源或含测试内容。`);
    }
    const texts = new Set();
    for (const phrase of byId(item.phrases, item.id).values()) {
      requireValue(typeof phrase.text === "string" && phrase.text.trim() &&
        (item.body.includes(phrase.text) || item.archiveNote?.includes(phrase.text)) &&
        !phraseIds.has(phrase.id) && !texts.has(phrase.text),
      `证物 ${item.id} 的短语缺失或重复。`);
      phraseIds.add(phrase.id);
      texts.add(phrase.text);
    }
    checkParagraphBreaks(item, texts);
  }
  for (const [caseId, used] of numbers) {
    requireValue([...used].every(number => number <= used.size),
      `案件 ${caseId} 的证物显示编号须从 1 连续排列。`);
  }

  for (const chapterCase of cases.values()) {
    const own = new Set([...evidence.values()].filter(item => item.caseId === chapterCase.id)
      .map(item => item.id));
    const imported = chapterCase.importedEvidenceIds ?? [];
    checkRefs(chapterCase.initialEvidenceIds, own, chapterCase.id);
    requireValue(chapterCase.initialEvidenceIds.length > 0, `${chapterCase.id} 缺少初始线索。`);
    checkRefs(imported, evidence, chapterCase.id);
    requireValue(imported.every(id => {
      const item = evidence.get(id);
      return item.carryForward && caseOrder.get(item.caseId) < caseOrder.get(chapterCase.id);
    }), `${chapterCase.id} 有无效跨案证物。`);
    const usable = new Set([...own, ...imported]);

    for (const rule of byId(chapterCase.searchRules, "检索规则").values()) {
      const source = evidence.get(rule.sourceEvidenceId);
      requireValue(source && usable.has(source.id) && (rule.match ?? "single") === "single" &&
        rule.phraseIds?.length === 1 && rule.resultEvidenceIds?.length, `检索规则 ${rule.id} 不可用。`);
      checkRefs(rule.phraseIds, byId(source.phrases, source.id), rule.id);
      checkRefs(rule.resultEvidenceIds, own, rule.id);
      checkCondition(rule.when, usable, rule.id);
    }

    const nodes = byId(chapterCase.graph?.nodes, "线索节点");
    const layout = chapterCase.graph.layout;
    if (layout !== undefined) {
      requireValue(Number.isSafeInteger(layout?.columns) && layout.columns > 0 &&
        Number.isSafeInteger(layout.lanes) && layout.lanes > 0, `${chapterCase.id} 线索板层级布局无效。`);
    }
    const positions = new Set();
    for (const node of nodes.values()) {
      if (layout) {
        const { column, lane, role, caption } = node.position ?? {};
        const key = `${column}/${lane}`;
        requireValue(Number.isInteger(column) && column >= 1 && column <= layout.columns &&
          typeof lane === "number" && Number.isInteger(lane * 2) && lane >= 1 && lane <= layout.lanes &&
          (role === undefined || ["start", "branch", "conclusion"].includes(role)) &&
          (caption === undefined || typeof caption === "string") && !positions.has(key),
        `${node.id} 线索板位置或层级标记无效。`);
        positions.add(key);
      }
      checkCondition(node.revealWhen, usable, node.id);
      checkCondition(node.readWhen, usable, node.id);
      if (node.variants !== undefined) {
        requireValue(Array.isArray(node.variants) && node.variants.length, `${node.id}缺少状态变体。`);
        for (const variant of node.variants) {
          requireValue(variant?.readWhen && Object.keys(variant.readWhen).length &&
            typeof variant.description === "string" && variant.description.trim(), `${node.id}状态变体无效。`);
          checkCondition(variant.readWhen, usable, node.id);
        }
      }
    }
    for (const edge of byId(chapterCase.graph?.edges, "关系线").values()) {
      requireValue(nodes.has(edge.from) && nodes.has(edge.to), `关系线 ${edge.id} 的端点无效。`);
      checkCondition(edge.revealWhen, usable, edge.id);
    }
    if (chapterCase.graph.completionHintNodeIds !== undefined) {
      requireValue(chapterCase.graph.completionHintNodeIds.length, "线索齐全列表不能为空。");
      checkRefs(chapterCase.graph.completionHintNodeIds, nodes, chapterCase.id);
    }

    const report = chapterCase.report;
    if (report?.sourceEvidenceId !== undefined) {
      requireValue(typeof report.sourceEvidenceId === "string" && report.sourceEvidenceId.trim() &&
        !evidence.has(report.sourceEvidenceId), `${chapterCase.id} 的待核验报告不能作为证物收录。`);
    }
    if (report?.contextSourceIds !== undefined) checkRefs(report.contextSourceIds, sources, chapterCase.id);
    const segments = byId(report?.segments, "报告表述");
    requireValue(report.readingTemplate === undefined || (report.readingTemplate === "T04" && report.document),
      `${chapterCase.id} 的机器报告阅读模板无效。`);
    checkTitleParts(report.titleParts, report.title, chapterCase.id);
    if (report.document !== undefined) {
      const { body, inference, figure, note } = report.document ?? {};
      requireValue(hasText(report.title) && Array.isArray(body) && body.length && body.every(hasText) &&
        hasText(inference?.label) && Array.isArray(inference?.flow) && inference.flow.length > 0,
      `${chapterCase.id} 报告文档缺少标题、正文或推断。`);
      const segmentRefs = [];
      for (const part of inference.flow) {
        if (typeof part === "string") continue;
        requireValue(hasText(part?.segmentId), `${chapterCase.id} 报告文档的行内表述无效。`);
        segmentRefs.push(part.segmentId);
      }
      checkRefs(segmentRefs, segments, chapterCase.id);
      requireValue(segmentRefs.length === segments.size &&
        [...segments.values()].every(segment => hasText(segment.text)),
      `${chapterCase.id} 报告文档须引用每条表述一次。`);
      checkFigure(figure, chapterCase.id);
      requireValue(note === undefined || hasText(note), `${chapterCase.id} 报告附注无效。`);
    }
    const checks = byId(report?.checks, "核验项");
    const targets = new Set();
    const lineIds = new Set();
    requireValue(report.requiredCheckIds?.length, `${chapterCase.id} 缺少必核项。`);
    checkRefs(report.requiredCheckIds, checks, chapterCase.id);
    for (const check of checks.values()) {
      checkFigure(check.figure, check.id);
      requireValue(segments.get(check.segmentId)?.selectable && !targets.has(check.segmentId) &&
        typeof check.replacementText === "string" && Array.isArray(check.acceptedSets) &&
        check.acceptedSets.length, `核验项 ${check.id} 内容无效。`);
      requireValue(check.replacementScope === undefined ||
        (check.replacementScope === "inference" && report.document && checks.size === 1),
      `核验项 ${check.id} 的整段推断修订仅适用于单项机器报告。`);
      const highlight = check.replacementHighlight;
      requireValue(highlight === undefined || (hasText(highlight) &&
        check.replacementText.indexOf(highlight) !== -1 &&
        check.replacementText.indexOf(highlight) === check.replacementText.lastIndexOf(highlight)),
      `核验项 ${check.id} 的高亮必须是修订文中仅出现一次的原文片段。`);
      targets.add(check.segmentId);
      for (const group of check.acceptedSets) {
        requireValue(group?.length >= 1 && group.length <= 3, `核验项 ${check.id} 证物数无效。`);
        checkRefs(group, usable, check.id);
      }
      checkCondition(check.availableWhen, usable, check.id);
      if (check.insufficientWhenMissing !== undefined) {
        requireValue(Array.isArray(check.insufficientWhenMissing), `${check.id}缺证反馈无效。`);
        const expected = new Set(check.acceptedSets.flat());
        for (const rule of check.insufficientWhenMissing) {
          requireValue(rule?.evidenceIds?.length && typeof rule.message === "string" && rule.message.trim(),
            `${check.id}缺证反馈缺少条件或文本。`);
          checkRefs(rule.evidenceIds, expected, check.id);
        }
      }
      checkLines(check.successStory, check.id, lineIds, sources);
    }
    const trace = chapterCase.trace;
    for (const script of byId(trace?.dialogues, "TRACE 对话").values()) {
      requireValue(["case_entered", "evidence_acquired", "check_passed", "case_verified"]
        .includes(script.event), `${script.id} 事件类型无效。`);
      if (script.evidenceId !== undefined) checkRefs([script.evidenceId], usable, script.id);
      if (script.checkId !== undefined) checkRefs([script.checkId], checks, script.id);
      checkCondition(script.when, usable, script.id);
      checkLines(script.lines, script.id, lineIds, sources);
    }
    for (const hint of byId(trace?.hintTracks, "TRACE 提示").values()) {
      checkCondition(hint.when, usable, hint.id);
      checkCondition(hint.until, usable, hint.id);
      checkLines(hint.lines, hint.id, lineIds, sources);
    }
    checkLines(trace.summary, chapterCase.id, lineIds, sources);
    checkClosureSummary(trace.closureSummary, chapterCase.id);
  }
  const data = { pack, chapters, cases, evidence, sources, caseOrder };
  data.library = compileLibrary(libraryConfig, data);
  return data;
}

export async function loadPack() {
  const useTestPack = new URLSearchParams(globalThis.location?.search).get("pack") === "test";
  const filename = useTestPack ? "trace-test.pack.json" : "trace-case01.pack.json";
  async function read(name) {
    const response = await fetch(new URL(`../cases/${name}`, import.meta.url));
    if (!response.ok) throw new Error(`读取配置 ${name} 失败（HTTP ${response.status}）。`);
    return response.json();
  }
  const [pack, library] = await Promise.all([read(filename), useTestPack ? null : read("trace-library.json")]);
  return compilePack(pack, library);
}
