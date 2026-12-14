const phases = ["case-title", "case-story", "case-complete"];
export const isCinematic = phase => phases.includes(phase);
export const screenStates = ["black", "station", "trace", "files", "case-overview", "case-revised", "archive-update", "case-mechanism"];
export const sceneBackgrounds = ["observation-station"];

export function storyNode(data, state) {
  const chapter = data.chapters.get(state.chapterId);
  return chapter?.cinematic?.[state.story?.part]?.nodes.find(node => node.id === state.story.nodeId);
}

export function startStory(state, chapter, part) {
  state.phase = "case-story";
  state.story = { part, nodeId: chapter.cinematic[part].entry };
}

export function storySeen(state) {
  return (state.storyHistory ?? []).some(item =>
    item.chapterId === state.chapterId && item.part === state.story?.part && item.nodeId === state.story?.nodeId);
}

export function moveStory(data, state, action) {
  const chapter = data.chapters.get(state.chapterId);
  if (state.phase !== "case-story" || !chapter) return null;
  const node = storyNode(data, state);
  const segment = chapter.cinematic[state.story.part];
  if (action.type === "story-read") {
    if (action.id !== node.id || storySeen(state)) return false;
    (state.storyHistory ??= []).push({ chapterId: chapter.id, ...state.story });
    return true;
  }
  let target;
  if (action.type === "story-skip") target = segment.skipTo;
  else {
    if (action.nodeId !== node.id || !storySeen(state)) return false;
    target = action.type === "story-choice" ? node.choices?.find(choice => choice.id === action.id)?.next :
      action.type === "story-next" && !node.choices ? node.next : null;
  }
  if (!target) return false;
  if (action.type === "story-choice") {
    (state.storyChoices ??= []).push({ chapterId: chapter.id, ...state.story, choiceId: action.id });
  }
  if (target === "end") return segment.exit;
  state.story.nodeId = target;
  return true;
}

export function validateCinematic(chapter, requireValue) {
  const cinematic = chapter.cinematic;
  if (cinematic === undefined) return;
  const text = value => typeof value === "string" && Boolean(value.trim());
  requireValue(chapter.kind === "case" && cinematic?.before &&
    ["label", "name", "context"].every(key => text(cinematic.title?.[key])), `${chapter.id} 的案件演出标题或案前段落无效。`);
  if (cinematic.archiveUpdate !== undefined) {
    const archive = cinematic.archiveUpdate;
    requireValue(text(archive?.id) && text(archive.title) && text(archive.text) &&
      (archive.metric === undefined || ["label", "from", "to"].every(key => text(archive.metric?.[key]))),
    `${chapter.id} 的后续档案内容无效。`);
    const chart = archive.chart;
    if (chart !== undefined) requireValue(
      ["beforeDate", "effectiveDate", "scope", "source"].every(key => text(chart?.[key])) &&
      (chart.note === undefined || text(chart.note)) &&
      (chart.sourceUrl === undefined || text(chart.sourceUrl)) &&
      [archive.metric?.from, archive.metric?.to].every(value => /^[0-9]+(?:\.[0-9]+)?%$/.test(value ?? "")) &&
      Number.parseFloat(archive.metric.to) > Number.parseFloat(archive.metric.from), `${chapter.id} 的关税对比数据无效。`);
  }
  if (cinematic.completion !== undefined) {
    requireValue(cinematic.after && text(cinematic.completion?.id) &&
      cinematic.completion.screen === "next-file" && text(cinematic.completion.actionLabel),
    `${chapter.id} 的案件完成演出无效。`);
  }
  for (const part of ["before", "after"]) {
    const segment = cinematic[part];
    if (segment === undefined) continue;
    requireValue(segment && Array.isArray(segment.nodes) && segment.nodes.length &&
      segment.exit === (part === "before" ? "investigation" : "case-complete"), `${chapter.id} 的剧情出口无效。`);
    const ids = new Set(segment.nodes.map(node => node?.id));
    const target = id => id === "end" || ids.has(id);
    requireValue(ids.size === segment.nodes.length && ids.has(segment.entry) && target(segment.skipTo),
      `${chapter.id} 的剧情节点、入口或跳过目标无效。`);
    for (const node of segment.nodes) {
      requireValue(text(node?.id) && node.id !== "end" && ["TRACE", "玩家"].includes(node.speaker) &&
        text(node.text) && sceneBackgrounds.includes(node.background) && screenStates.includes(node.screen) &&
        (!["case-revised", "case-mechanism"].includes(node.screen) || part === "after") &&
        (node.screen !== "archive-update" || (part === "after" && cinematic.archiveUpdate)) &&
        (node.direction === undefined || text(node.direction)), `${chapter.id} 的剧情节点内容无效。`);
      requireValue(node.choices === undefined ? target(node.next) :
        (node.next === undefined && Array.isArray(node.choices) && node.choices.length &&
          node.choices.every(choice => text(choice?.id) && text(choice.label) && target(choice.next)) &&
          new Set(node.choices.map(choice => choice.id)).size === node.choices.length),
      `${node.id} 的剧情跳转或选项无效。`);
    }
  }
}
