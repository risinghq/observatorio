/**
 * Copies the brief as it reads, with its headings and links for a word
 * processor and as plain text for a chat. Its buttons stay behind.
 */
export async function copyArticle(article: HTMLElement): Promise<string> {
  const clone = article.cloneNode(true) as HTMLElement;
  for (const button of clone.querySelectorAll("button")) button.remove();
  // The page's own text keeps the line breaks, which a clone has not.
  const selection = getSelection()!;
  selection.selectAllChildren(article);
  const text = selection.toString();
  selection.removeAllRanges();
  const blob = (type: string, body: string) => new Blob([body], { type });
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": blob("text/html", clone.innerHTML),
        "text/plain": blob("text/plain", text),
      }),
    ]);
    return "Copiado";
  } catch {
    return "El navegador no dejó copiar. Selecciona el texto y cópialo.";
  }
}
