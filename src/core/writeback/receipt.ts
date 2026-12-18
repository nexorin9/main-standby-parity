/**
 * 回执解析与状态推进（task 11 / 47）：回执号是唯一销号凭据。
 *
 * 解析失败保留原始响应片段；状态迁移 open → confirmed → submitted → ticketed →
 * rechecked → closed；非法跃迁被拒并记错误码。
 */
export interface ReceiptParseResult {
  ok: boolean;
  receipt_no?: string;
  status?: string;
  reason?: string;
  /** 解析失败保留原始响应片段。 */
  rawFragment?: string;
}

export function parseReceipt(body: Record<string, unknown>): ReceiptParseResult {
  const receipt = body.receipt_no ?? body.receiptNo ?? body.ticketNo;
  if (typeof receipt === 'string' && receipt.trim() !== '') {
    return { ok: true, receipt_no: receipt, status: String(body.status ?? 'created') };
  }
  return {
    ok: false,
    reason: '回执解析失败：响应无 receipt_no',
    rawFragment: JSON.stringify(body).slice(0, 200),
  };
}

/** 回执号存在才允许 ticketed → rechecked；closed 还需复拍一致。 */
export function canClose(receiptNo: string | undefined, recheckedConsistent: boolean): boolean {
  return Boolean(receiptNo && receiptNo.trim() !== '') && recheckedConsistent;
}
