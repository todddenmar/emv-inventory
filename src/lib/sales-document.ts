import {
  companyHeaderHtml,
  escapeHtml,
  formatReceiptDate,
  metaRow,
  normalizeDeliveryReceiptCompany,
  printReceiptHtml,
  wrapReceiptHtml,
} from "@/lib/delivery-receipt";
import { formatCurrency } from "@/lib/format";
import type { DeliveryReceiptCompany, SalesDocument } from "@/types";

export const SALES_DOCUMENT_LABELS = {
  invoice: "Invoice",
  quotation: "Quotation",
} as const;

export function buildSalesDocumentHtml(
  document: SalesDocument,
  company?: DeliveryReceiptCompany | null,
  options?: { title?: string }
): string {
  const details = normalizeDeliveryReceiptCompany(company);
  const { brand, footer } = companyHeaderHtml(details);
  const isQuotation = document.type === "quotation";
  const label = SALES_DOCUMENT_LABELS[document.type];
  const processedBy = document.createdByName?.trim() || "";

  const items = document.items
    .map(
      (item) => `<tr>
        <td>${escapeHtml(item.description)}${
          item.sku
            ? `<div style="color:#666;font-size:10px;">SKU: ${escapeHtml(item.sku)}</div>`
            : ""
        }</td>
        <td class="num">${escapeHtml(item.quantity)}</td>
        <td>${escapeHtml(item.unit || "pcs")}</td>
        <td class="num">${escapeHtml(formatCurrency(item.unitPrice))}</td>
        <td class="num">${escapeHtml(formatCurrency(item.lineTotal))}</td>
      </tr>`
    )
    .join("");

  const customerLines = [
    document.customerName
      ? `<p class="bill-name">${escapeHtml(document.customerName)}</p>`
      : "",
    document.customerMobile
      ? `<p class="bill-line">${escapeHtml(document.customerMobile)}</p>`
      : "",
    document.customerAddress
      ? `<p class="bill-line">${escapeHtml(document.customerAddress)}</p>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const statusText =
    document.status === "void"
      ? "VOID"
      : document.status === "paid"
        ? "PAID"
        : "";

  const discountRow =
    document.discount > 0
      ? `<tr><td>Discount</td><td class="num">-${escapeHtml(formatCurrency(document.discount))}</td></tr>`
      : "";

  const noteBlocks = [
    document.notes
      ? `<div style="margin-top:14px;"><p class="bill-label">Notes</p><p class="bill-line">${escapeHtml(document.notes)}</p></div>`
      : "",
    document.terms
      ? `<div style="margin-top:14px;"><p class="bill-label">Terms and conditions</p><p class="bill-line">${escapeHtml(document.terms)}</p></div>`
      : "",
  ].join("");

  const title = options?.title || `${label} ${document.number}`;
  return wrapReceiptHtml(
    title,
    `  <div class="header">
    ${brand}
    <div class="doc">
      <p class="doc-title">${escapeHtml(label)}</p>
      <table class="meta">
        ${metaRow(`${label} No`, document.number)}
        ${metaRow("Date", formatReceiptDate(document.issueDate))}
        ${
          isQuotation
            ? metaRow(
                "Valid until",
                document.validUntil ? formatReceiptDate(document.validUntil) : ""
              )
            : metaRow(
                "Due date",
                document.dueDate ? formatReceiptDate(document.dueDate) : ""
              )
        }
        ${metaRow("Status", statusText)}
      </table>
    </div>
  </div>
  <div class="bill-to">
    <p class="bill-label">${isQuotation ? "Prepared for" : "Bill To"} :</p>
    ${customerLines || `<p class="bill-line">—</p>`}
  </div>
  <table class="items">
    <thead>
      <tr>
        <th>DESCRIPTION</th>
        <th class="num">QTY</th>
        <th>UNIT</th>
        <th class="num">UNIT PRICE</th>
        <th class="num">AMOUNT</th>
      </tr>
    </thead>
    <tbody>${items || `<tr><td colspan="5">—</td></tr>`}</tbody>
  </table>
  <div class="totals-wrap">
    <table class="totals">
      <tr><td>Subtotal</td><td class="num">${escapeHtml(formatCurrency(document.subtotal))}</td></tr>
      ${discountRow}
      <tr class="due"><td>${isQuotation ? "Total" : "Amount due"}</td><td class="num">${escapeHtml(formatCurrency(document.total))}</td></tr>
    </table>
  </div>
  ${noteBlocks}
  ${
    processedBy
      ? `<div class="processed"><div>Prepared by</div><div class="name">${escapeHtml(processedBy)}</div></div>`
      : ""
  }
  <p class="footer-note">${escapeHtml(footer)}</p>
  <div class="bottom">
    <span>System Generated</span>
    <span>${escapeHtml(formatReceiptDate(new Date()))}</span>
  </div>`
  );
}

export async function printSalesDocument(
  document: SalesDocument,
  company?: DeliveryReceiptCompany | null,
  options?: { title?: string }
): Promise<void> {
  await printReceiptHtml(
    buildSalesDocumentHtml(document, company, options),
    options?.title ?? `${SALES_DOCUMENT_LABELS[document.type]} ${document.number}`
  );
}
