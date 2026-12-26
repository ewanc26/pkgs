/** The rows a text takes once wrapped to the width, counting its own line breaks. */
export function textRows(text: string, columns: number): number {
  return text.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / columns)), 0);
}

/**
 * The slice [start, end) of a list to draw so that the selected item is shown
 * and the items' lines fit the budget. The selected item is always included.
 */
export function visibleRange(heights: readonly number[], selected: number, budget: number): [number, number] {
  let start = selected;
  let end = selected + 1;
  let used = heights[selected] ?? 0;
  // Grow downwards and upwards in turn, so the selection sits mid-list where it can.
  for (let grew = true; grew; ) {
    grew = false;
    if (end < heights.length && used + heights[end]! <= budget) {
      used += heights[end++]!;
      grew = true;
    }
    if (start > 0 && used + heights[start - 1]! <= budget) {
      used += heights[--start]!;
      grew = true;
    }
  }
  return [start, end];
}
