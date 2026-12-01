import type { jsPDF } from "jspdf";

/** Remove caracteres que o Windows não aceita em nome de arquivo. */
const cleanPart = (s: unknown): string =>
  String(s ?? "")
    .replace(/[\\/:*?"<>|\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Nome padrão do PDF de orçamento / venda:
 *   ORÇAMENTO_Nome do Cliente_OS 878.pdf
 *   NOTA DE COMPRA_Nome do Cliente_OS 878.pdf
 */
export const quotePdfFileName = (
  quote: { customerName?: string | null; quoteNumber?: number | string | null; id?: unknown },
  isSale: boolean
): string => {
  const prefix = isSale ? "NOTA DE COMPRA" : "ORÇAMENTO";
  const name = cleanPart(quote?.customerName) || "Cliente";
  const num = cleanPart(quote?.quoteNumber ?? quote?.id ?? "");
  return `${prefix}_${name}_OS ${num}.pdf`;
};

/**
 * Abre o PDF numa aba nova (pra ver/imprimir) com um botão "Baixar PDF" que
 * salva já com o nome certo — o download pelo visualizador do Chrome usaria
 * o código aleatório do link (blob).
 */
export const openPdfWithName = (doc: jsPDF, fileName: string): void => {
  const title = fileName.replace(/\.pdf$/i, "");
  try {
    doc.setProperties({ title });
  } catch {
    /* ignore */
  }
  const url = doc.output("bloburl").toString();
  const win = window.open("", "_blank");
  if (!win) {
    // Pop-up bloqueado → baixa direto com o nome certo.
    doc.save(fileName);
    return;
  }
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  html,body{margin:0;height:100%;font-family:Arial,sans-serif;background:#323639}
  .bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 16px;background:#16305F;color:#fff}
  .bar span{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .bar a{background:#22c55e;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:8px 16px;border-radius:8px;white-space:nowrap}
  iframe{border:0;width:100%;height:calc(100% - 52px);display:block}
</style></head><body>
<div class="bar"><span>${esc(title)}</span><a href="${esc(url)}" download="${esc(fileName)}">⬇ Baixar PDF</a></div>
<iframe src="${esc(url)}"></iframe>
</body></html>`);
  win.document.close();
};
