/**
 * 编码探测与逐级回退。
 *
 * 院内导出件编码混乱是常态：同一批投递目录里可能有 utf-8、GBK，也有 GB18030
 * 的生僻字。**实际命中的编码必须被记录下来**，否则「为什么这一批全是乱码」
 * 会变成一个查不清的问题 —— 猜是查不出来的。
 *
 * 探测顺序不能想当然：GBK 是 GB18030 的**字节前缀**，一份 GB18030 文件用 GBK
 * 解码常常「不报错」却解出一片乱码。所以先按超集 GB18030 严格解码，再回头
 * 判断文本里有没有 GBK 装不下的字，据此报出实际编码。
 */
import iconv from 'iconv-lite';

export type EncodingName = 'utf-8' | 'gbk' | 'gb18030';

/** 逐级尝试顺序：先严格 utf-8，再按超集 GB18030 解并判定实际档位。 */
export const ENCODING_CANDIDATES: EncodingName[] = ['utf-8', 'gbk', 'gb18030'];

export interface DecodeResult {
  text: string;
  /** 实际命中的编码。 */
  encoding: EncodingName;
  /** 是否发生了回退（首个候选没命中）。 */
  fallbackUsed: boolean;
}

/** 某个字符能否用 GBK 无损编码（往返一致）。 */
export function isGbkEncodableChar(char: string): boolean {
  return iconv.decode(iconv.encode(char, 'gbk'), 'gbk') === char;
}

/** 文本里有没有 GBK 装不下的字 —— 有就说明这份件其实是 GB18030。 */
function needsGb18030(text: string): boolean {
  const seen = new Set<string>();
  for (const char of text) {
    if (seen.has(char)) continue;
    seen.add(char);
    if (!isGbkEncodableChar(char)) return true;
  }
  return false;
}

function decodeStrict(buf: Buffer, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(buf);
  } catch {
    return null;
  }
}

/**
 * 按 utf-8 → gbk → gb18030 逐级尝试解码。
 * 命中的实际编码会被记录下来（utf-8 / gbk / gb18030 三档之一）。
 */
export function decodeBytes(buf: Buffer): DecodeResult {
  const utf8 = decodeStrict(buf, 'utf-8');
  if (utf8 !== null) {
    return { text: utf8, encoding: 'utf-8', fallbackUsed: false };
  }

  // GB18030 是超集：GBK 件按它解结果一致，GB18030 件也能解出
  const superset = decodeStrict(buf, 'gb18030');
  if (superset === null) {
    return { text: iconv.decode(buf, 'gb18030'), encoding: 'gb18030', fallbackUsed: true };
  }
  const encoding: EncodingName = needsGb18030(superset) ? 'gb18030' : 'gbk';
  return { text: superset, encoding, fallbackUsed: true };
}

/** 按指定编码写字节（生成夹具与文件投递适配层用）。 */
export function encodeBytes(text: string, encoding: EncodingName = 'utf-8'): Buffer {
  if (encoding === 'utf-8') return Buffer.from(text, 'utf8');
  return iconv.encode(text, encoding);
}
