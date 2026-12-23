/** Without the marks that make a heading or list in pasted notes. */
export const plainTitle = (title: string) => title.replace(/^[#>*\s]+/, "") || title;

/** Names a chat that branches off another, such as "Harbor (branch 2)". */
export function branchTitle(title: string, taken: string[]): string {
  const base = title.replace(/ \(branch \d+\)$/, "").slice(0, 180);
  let n = 1;
  while (taken.includes(`${base} (branch ${n})`)) n++;
  return `${base} (branch ${n})`;
}

/** Names a chat after its first message, or its cast when it starts without one. */
export function chatTitle(message: string, names: string[]): string {
  const line = plainTitle(message.trim().split("\n")[0].trim());
  if (!line) return names.length ? names.join(" and ").slice(0, 200) : "Untitled chat";
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 30)).replace(/[\s,;:.]+$/, "")}...`;
}
