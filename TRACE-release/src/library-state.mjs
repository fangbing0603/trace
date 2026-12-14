import { validMediaLayout } from "./media-layout.mjs";

const text = value => typeof value === "string" && Boolean(value.trim());

export function compileLibrary(raw, data) {
  if (!raw) return null;
  const ids = new Set();
  const orders = new Set();
  const missions = new Set();
  const archiveChapters = new Set();
  const require = (condition, message) => {
    if (!condition) throw new Error("辅助资料库配置无效：" + message);
  };
  function addId(item) {
    require(text(item?.id) && !ids.has(item.id), "条目 ID 重复或缺失");
    ids.add(item.id);
  }
  function checkMedia(media, id) {
    const validSize = n => n === undefined || (Number.isSafeInteger(n) && n > 0);
    require(media == null || (text(media.src) && text(media.alt) && text(media.caption) && text(media.source) &&
      (media.sourceUrl === undefined || text(media.sourceUrl)) && validSize(media.width) && validSize(media.height)), id + " 图片或来源不完整");
  }
  require(raw.version === 1 && Array.isArray(raw.knowledge) && Array.isArray(raw.archives), "数据版本或列表无效");
  for (const item of raw.knowledge) {
    addId(item);
    require(text(item.title) && text(item.kind) && Number.isInteger(item.order) && !orders.has(item.order), item.id + " 标题、类型或顺序无效");
    orders.add(item.order);
    checkMedia(item.media, item.id);
    require(validMediaLayout(item.mediaLayout), item.id + " 图文布局无效");
    require(Array.isArray(item.paragraphs) && item.paragraphs.every(text) &&
      (text(item.lead) || item.paragraphs.length), item.id + " 缺少词条正文");
    require(Array.isArray(item.sources) && item.sources.length && item.sources.every(text), item.id + " 缺少文案来源");
    const { chapterId, event, evidenceIds } = item.unlock ?? {};
    require(data.chapters.get(chapterId)?.kind === "case" &&
      ["case_entered", "evidence_acquired", "case_closed"].includes(event), item.id + " 收录事件或案件无效");
    require(event === "evidence_acquired" ? Array.isArray(evidenceIds) && evidenceIds.length > 0 &&
      new Set(evidenceIds).size === evidenceIds.length &&
      evidenceIds.every(id => data.evidence.get(id)?.caseId === data.chapters.get(chapterId).caseId) : evidenceIds === undefined,
    item.id + " 收录证物无效");
  }
  for (const item of raw.archives) {
    addId(item);
    require(data.chapters.get(item.chapterId)?.kind === "case" && !archiveChapters.has(item.chapterId) &&
      Number.isInteger(item.mission) && item.mission > 0 && !missions.has(item.mission) &&
      item.unlock === "case_closed" && (item.title == null || text(item.title)), item.id + " 档案规则无效");
    checkMedia(item.media, item.id);
    archiveChapters.add(item.chapterId);
    missions.add(item.mission);
  }
  return { knowledge: [...raw.knowledge].sort((a, b) => a.order - b.order),
    archives: [...raw.archives].sort((a, b) => a.mission - b.mission) };
}

export function archiveSummary(data, archive) {
  const chapter = data.chapters.get(archive.chapterId);
  const chapterCase = data.cases.get(chapter?.caseId);
  const summary = chapterCase?.trace.closureSummary;
  return chapter?.status === "playable" && summary && !summary.draft
    ? { title: archive.title ?? chapterCase.title, caseTitle: chapterCase.title, summary } : null;
}

function closed(data, state, chapterId) {
  const chapter = data.chapters.get(chapterId);
  const required = data.cases.get(chapter?.caseId)?.report.requiredCheckIds;
  if (!required?.length) return false;
  const past = state.completed.find(item => item.chapterId === chapterId);
  const current = state.chapterId === chapterId &&
    (["summary", "case-closure", "case-complete"].includes(state.phase) ||
      (state.phase === "case-story" && state.story?.part === "after"));
  const passed = past?.passed ?? (current ? state.progress?.passed : null);
  return required.every(id => passed?.some(item => item.id === id));
}

function termAvailable(data, state, { chapterId, event, evidenceIds }) {
  if (event === "case_closed") return closed(data, state, chapterId);
  const entered = state.chapterId === chapterId || state.completed.some(item => item.chapterId === chapterId);
  return entered && (event === "case_entered" || evidenceIds.every(id => state.owned.includes(id)));
}

export function syncLibrary(data, state) {
  if (!data.library) return;
  const old = state.library;
  const eligible = new Set(data.library.knowledge.filter(item => termAvailable(data, state, item.unlock)).map(item => item.id));
  const previous = Array.isArray(old?.termsUnlocked) ? old.termsUnlocked : [];
  // Preserve this playthrough's collection order and append newly eligible terms in config order.
  const termsUnlocked = [...new Set([...previous.filter(id => eligible.has(id)), ...eligible])];
  const oldTermsRead = Array.isArray(old?.termsRead) ? old.termsRead : [];
  const archivesUnlocked = data.library.archives.filter(item => archiveSummary(data, item) && closed(data, state, item.chapterId)).map(item => item.id);
  const oldRead = Array.isArray(old?.archivesRead) ? old.archivesRead : [];
  state.library = { termsUnlocked, termsRead: termsUnlocked.filter(id => oldTermsRead.includes(id)),
    archivesUnlocked, archivesRead: archivesUnlocked.filter(id => oldRead.includes(id)) };
}

export function markLibraryRead(state, { kind, id }) {
  if (!state.library || !["investigation", "case-closure"].includes(state.phase)) return false;
  const { termsUnlocked, termsRead, archivesUnlocked, archivesRead } = state.library;
  const lists = kind === "term" ? [termsUnlocked, termsRead] : kind === "archive" ? [archivesUnlocked, archivesRead] : null;
  if (!lists) return false;
  const [unlocked, read] = lists;
  if (!unlocked.includes(id) || read.includes(id)) return false;
  read.push(id);
  return true;
}
