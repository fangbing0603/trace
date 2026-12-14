const mediaLayouts = ["stacked", "side-by-side", "full-width-image", "text-only", "auto"];

export const validMediaLayout = value => value === undefined || mediaLayouts.includes(value);

export function mediaLayoutPreference(mode, hasImage, width, height) {
  if (!hasImage) return "text-only";
  if (mode && mode !== "auto") return mode;
  return width > 0 && height > 0 && width / height <= 2 ? "side-by-side" : "stacked";
}
