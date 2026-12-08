// GitHub alerts in READMEs (`> [!NOTE]`, TIP, IMPORTANT, WARNING, CAUTION): GitHub renders them as a box
// with a title, while plain markdown shows a quote with the literal `[!NOTE]`. This rehype plugin removes
// the marker and tags the blockquote (`data-alert="note"`), so the page can render the box. No package:
// a small walk over the HTML tree.
export const ALERT_TYPES = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const MARKER = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(\r?\n)?/i;

const markAlert = (blockquote: HastNode) => {
  const paragraph = blockquote.children?.find((child) => child.type === 'element');
  if (paragraph?.tagName !== 'p') return;
  const first = paragraph.children?.[0];
  if (first?.type !== 'text' || !first.value) return;
  const match = first.value.match(MARKER);
  if (!match) return;

  first.value = first.value.slice(match[0].length);
  if (!first.value) paragraph.children!.shift();
  // The marker was alone on its line: drop the line break (`<br>` or a leading newline) that followed it.
  const next = paragraph.children?.[0];
  if (next?.type === 'element' && next.tagName === 'br') paragraph.children!.shift();
  else if (next?.type === 'text' && next.value) next.value = next.value.replace(/^\s*\n/, '');
  // An empty first paragraph (marker on its own) disappears.
  if (!paragraph.children?.some((child) => child.type !== 'text' || child.value?.trim())) {
    blockquote.children = blockquote.children!.filter((child) => child !== paragraph);
  }
  blockquote.properties = { ...blockquote.properties, dataAlert: match[1].toLowerCase() };
};

const walk = (node: HastNode) => {
  if (node.type === 'element' && node.tagName === 'blockquote') markAlert(node);
  node.children?.forEach(walk);
};

export default function rehypeGithubAlerts() {
  return (tree: HastNode) => walk(tree);
}
