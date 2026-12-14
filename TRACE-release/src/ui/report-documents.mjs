import { mediaLayoutPreference } from "../media-layout.mjs";
import { statusMark } from "./components.mjs";
import { button, el, number } from "./dom.mjs";

function phraseText(item, options, text, start = 0, note = false) {
  const { phraseId, enabled, act } = options;
  if (!enabled || !item.phrases.length) return text;
  const parts = [];
  let offset = 0;
  while (offset < text.length) {
    const next = item.phrases.map(phrase => ({ phrase, index: text.indexOf(phrase.text, offset) }))
      .filter(match => match.index >= 0)
      .sort((a, b) => a.index - b.index || b.phrase.text.length - a.phrase.text.length)[0];
    if (!next) { parts.push(text.slice(offset)); break; }
    const { phrase, index } = next;
    const control = button(phrase.text, () => act({ type: "phrase", id: phrase.id }), {
      class: "phrase", "aria-pressed": String(phraseId === phrase.id),
      "data-focus": "phrase-" + phrase.id + "-" + (start + index) + (note ? "-note" : ""),
    });
    const end = index + phrase.text.length;
    const punctuation = text.slice(end).match(/^[，。；、：！？…）》」』】”’]+/u)?.[0];
    parts.push(text.slice(offset, index), punctuation
      ? el("span", { class: "phrase-run" }, control, punctuation) : control);
    offset = end + (punctuation?.length ?? 0);
  }
  return parts;
}

function dateMark(date) {
  return el("time", {
    datetime: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    "aria-label": "发布日期 " + date,
  }, date);
}

function paperHeader({ title, titleParts, type, source, titleId, revision }) {
  const heading = titleParts?.map(part => el("span", { class: "title-part" }, part)) ?? title;
  const edition = revision ?? (source?.publishedOn
    ? el("div", { class: "edition-date" }, dateMark(source.publishedOn)) : null);
  return el("header", { class: "paper-header" },
    type || edition ? el("div", { class: "paper-strip" }, type, edition) : null,
    el(titleId ? "h3" : "h2", { class: "paper-title", id: titleId }, heading),
    source?.publisher ? el("p", { class: "publication" }, source.publisher) : null);
}

export function publicLink(url, label, name = label) {
  try {
    const address = new URL(url);
    if (["https:", "http:"].includes(address.protocol)) return el("a", {
      href: address.href, target: "_blank", rel: "noopener noreferrer",
      class: "source-link", "aria-label": name,
    }, label);
  } catch { /* The public attribution can still be displayed without a valid URL. */ }
  return null;
}

function sourceList(sources) {
  if (!sources.length) return null;
  return el("footer", { class: "sources" },
    el("h3", {}, "来源"),
    el("ul", {}, sources.map(source => el("li", {},
      el("span", {}, source.title),
      publicLink(source.url, "查看原文", "查看原文 " + source.title),
      sources.length > 1 ? el("p", { class: "publication" },
        source.publisher ? el("span", {}, source.publisher) : null,
        source.publishedOn ? dateMark(source.publishedOn) : null) : null))));
}

function reportFigure(figure, openOriginal = false) {
  if (!figure?.src?.trim()) return null;
  const image = el("img", {
    src: figure.src, alt: figure.alt ?? "", decoding: "async",
    width: figure.width, height: figure.height,
  });
  const credit = figure.credit;
  const attribution = credit ? el("span", { class: "figure-credit" }, "图片来源 ",
    publicLink(credit.url, credit.text) ?? credit.text) : null;
  const preview = openOriginal && /^https?:/.test(image.src) ? el("a", { class: "report-figure-image-link", href: image.src,
    target: "_blank", rel: "noopener noreferrer", "aria-label": `查看原图${figure.alt ? " · " + figure.alt : ""}` }, image) : image;
  const view = el("figure", { class: "report-figure" }, preview,
    figure.caption || attribution ? el("figcaption", {},
      figure.caption ? el("span", {}, figure.caption) : null, attribution) : null);
  if (!openOriginal) image.addEventListener("error", () => view.remove(), { once: true });
  return view;
}

export function documentMedia(className, body, figure, mode, size) {
  const hasImage = Boolean(figure) && mode !== "text-only";
  const grid = el("div", { class: "document-media-grid",
    "data-media-layout": mediaLayoutPreference(mode, hasImage, size?.width, size?.height) }, body,
  hasImage ? figure : null);
  if (hasImage) {
    const image = figure.querySelector("img");
    image.addEventListener("error", () => {
      figure.remove();
      grid.dataset.mediaLayout = "text-only";
    }, { once: true });
    if ((!mode || mode === "auto") && !(size?.width && size.height)) {
      const setRatio = () => {
        grid.dataset.mediaLayout = mediaLayoutPreference(mode, true, image.naturalWidth, image.naturalHeight);
      };
      if (image.naturalWidth) setRatio();
      else image.addEventListener("load", setRatio, { once: true });
    }
  }
  return el("div", { class: className + " document-media-container" }, grid);
}

export function evidenceDocument(item, sources, options) {
  const layout = item.readingTemplate ?? (item.figure?.src
    ? (item.readingLayout === "side" ? "T03" : "T02") : "T01");
  const type = el("p", { class: "document-type" },
    el("span", { class: "file-number" }, number(item)), item.type);
  const header = paperHeader({ title: item.title, titleParts: item.titleParts, type,
    source: sources.length === 1 ? sources[0] : null });
  const note = item.archiveNote ? el("aside", { class: "archive-note" },
    el("h3", {}, "档案备注"), el("p", {}, phraseText(item, options, item.archiveNote, 0, true))) : null;
  const figure = item.mediaLayout === "text-only" ? null : reportFigure(item.figure, true);
  const starts = [0, ...(item.paragraphBreaks ?? [])];
  const copy = el("div", { class: "copy" },
    layout === "T03" ? el("h3", { class: "summary-label" }, "中文摘要") : null,
    starts.map((start, index) => el("p", {},
      phraseText(item, options, item.body.slice(start, starts[index + 1]), start))),
    layout !== "T01" || figure ? note : null);
  const content = figure ? documentMedia("article-content", copy, figure, item.mediaLayout, item.figure) :
    el("div", { class: "article-content", "data-media-layout": "text-only" }, copy, layout === "T01" ? note : null);
  return el("article", { class: "reading-paper", "data-template": layout }, header,
    content, sourceList(sources));
}

function highlightedRevision(check) {
  const { replacementText, replacementHighlight } = check;
  if (!replacementHighlight) return replacementText;
  const start = replacementText.indexOf(replacementHighlight);
  return [replacementText.slice(0, start), el("mark", { class: "revised-passage" }, replacementHighlight),
    replacementText.slice(start + replacementHighlight.length)];
}

function revisionComparison(inference, segments, revisions, wholeRevision) {
  const flow = inference?.flow ?? [...segments.keys()].map(segmentId => ({ segmentId }));
  const compose = clause => {
    const parts = flow.map(part => typeof part === "string" ? part : clause(segments.get(part.segmentId)));
    return inference ? el("p", {}, parts) : parts.map(part => el("p", {}, part));
  };
  return el("div", { class: "revision-comparison" },
    el("section", { class: "revision-section revision-before" }, el("h4", {}, "原始机器推断"),
      compose(segment => revisions.has(segment.id) ? el("del", {}, segment.text) : segment.text)),
    el("section", { class: "revision-section revision-after" }, el("h4", {}, "修订后报告"),
      wholeRevision ? el("p", {}, highlightedRevision(wholeRevision)) :
        compose(segment => revisions.has(segment.id) ? highlightedRevision(revisions.get(segment.id)) : segment.text)));
}

export function machineDocument(report, progress, ui, closed = false) {
  const { body, inference, figure, note } = report.document ?? {};
  const segments = new Map(report.segments.map(segment => [segment.id, segment]));
  const revisions = new Map(report.checks.filter(check =>
    progress.passed.some(item => item.id === check.id)).map(check => [check.segmentId, check]));
  const result = [...revisions.values()].find(check => check.replacementScope === "inference");
  const revisedFigures = closed ? [...revisions.values()].flatMap(check => check.figure ? [check.figure] : []) : [];
  const inferenceText = closed ? null : result?.replacementText ?? inference.flow.map(part => {
    if (typeof part === "string") return part;
    const segment = segments.get(part.segmentId);
    const revision = revisions.get(segment.id);
    if (revision) return el("span", { class: "machine-revision" }, revision.replacementText);
    if (progress.mode !== "verification" || !segment.selectable) return segment.text;
    const select = () => ui.act({ type: "segment", id: segment.id });
    return el("span", {
      class: "machine-clause", role: "button", tabindex: 0,
      "aria-pressed": String(progress.selectedSegmentId === segment.id),
      "data-focus": "segment-" + segment.id,
      onclick: select,
      onkeydown: event => {
        if (event.key === " ") event.preventDefault();
        if (event.key === "Enter" && !event.repeat) select();
      },
      onkeyup: event => {
        if (event.key === " ") select();
      },
    }, segment.text);
  });
  return el("article", { class: "reading-paper machine-paper", "data-template": report.readingTemplate ?? "T04",
    "aria-labelledby": "machine-report-title" },
  paperHeader({ title: report.title ?? "机器报告", titleParts: report.titleParts,
    type: closed ? el("p", { class: "document-type" }, "机器报告") : null, titleId: "machine-report-title",
    revision: closed ? el("span", { class: "machine-revision" }, statusMark("success"), " 已修订") : null }),
  body?.length ? el("div", { class: "report-context" }, body.map(text => el("p", {}, text))) : null,
  closed ? revisionComparison(inference, segments, revisions, result) :
    el("section", { class: "inference" }, el("h4", {}, inference.label), el("p", {}, inferenceText)),
  revisedFigures.length ? revisedFigures.map(item => reportFigure(item)) : reportFigure(figure),
  note ? el("aside", { class: "archive-note" }, el("h4", {}, "附注"), el("p", {}, note)) : null);
}
