/**
 * 版本与字段集合一致性（R1/R3，task 23）。
 *
 * 依据医保办发〔2021〕34 号与其江苏转发件：
 *   R1 = 版本标识 + 数据指标项数集合（190/193）相等判定；
 *   R3 = 必填字段集合相等 + 空值率差值超阈值（「取消了选填项，清单全表均为必填项」）。
 * 只采 effective_at 最新且 version 明确的生效版本进对拍。
 */

export interface VersionedItem {
  item_path: string;
  version: string;
  effective_at: string;
}

/** 只采生效版本：effective_at 最新 + version 明确；多生效版本与版本缺失有明确判定。 */
export function selectEffectiveVersion(items: VersionedItem[]): {
  selected: VersionedItem | null;
  status: 'ok' | 'no_version' | 'multiple_effective';
  detail: string;
} {
  const withVersion = items.filter((i) => i.version && i.version.trim() !== '');
  if (withVersion.length === 0) {
    return { selected: null, status: 'no_version', detail: '无明确版本号，不进对拍' };
  }
  const sorted = [...withVersion].sort((a, b) => b.effective_at.localeCompare(a.effective_at));
  const latest = sorted[0];
  if (!latest) return { selected: null, status: 'no_version', detail: '无生效版本' };
  const tied = sorted.filter((i) => i.effective_at === latest.effective_at);
  if (tied.length > 1) {
    return { selected: null, status: 'multiple_effective', detail: `同一生效时间存在 ${tied.length} 个版本，拒绝自动配对转人工` };
  }
  return { selected: latest, status: 'ok', detail: `采生效版本 ${latest.version}（${latest.effective_at}）` };
}

/** R1：版本标识 + 指标项数集合相等；集合差异逐项列出。 */
export function compareVersionAndCount(
  main: { version: string; itemCount: number },
  standby: { version: string; itemCount: number },
  allowedCounts: number[],
): { differ: boolean; versionDiffer: boolean; countDiffer: boolean; detail: string } {
  const versionDiffer = main.version !== standby.version;
  const countDiffer = main.itemCount !== standby.itemCount;
  const allowedDiffer = !allowedCounts.includes(main.itemCount) || !allowedCounts.includes(standby.itemCount);
  const differ = versionDiffer || countDiffer || allowedDiffer;
  const parts: string[] = [];
  if (versionDiffer) parts.push(`版本标识 ${main.version}≠${standby.version}`);
  if (countDiffer) parts.push(`指标项数 ${main.itemCount}≠${standby.itemCount}`);
  if (allowedDiffer) parts.push(`项数不在允许集合 ${allowedCounts.join('/')} 内`);
  return { differ, versionDiffer, countDiffer, detail: parts.join('；') || '版本与项数一致' };
}

/** R3：必填字段集合相等 + 空值率差值超阈值。 */
export function compareRequiredFields(
  main: { fields: string[]; nullRate: number },
  standby: { fields: string[]; nullRate: number },
  threshold: number,
): { differ: boolean; setDiffer: boolean; rateDiffer: boolean; missingInStandby: string[]; missingInMain: string[]; detail: string } {
  const ms = new Set(main.fields);
  const ss = new Set(standby.fields);
  const missingInStandby = main.fields.filter((f) => !ss.has(f));
  const missingInMain = standby.fields.filter((f) => !ms.has(f));
  const setDiffer = missingInStandby.length > 0 || missingInMain.length > 0;
  const rateDelta = Math.abs(main.nullRate - standby.nullRate);
  const rateDiffer = rateDelta > threshold;
  const parts: string[] = [];
  if (missingInStandby.length) parts.push(`灾备缺必填项 ${missingInStandby.join('、')}`);
  if (missingInMain.length) parts.push(`主站缺必填项 ${missingInMain.join('、')}`);
  if (rateDiffer) parts.push(`空值率差值 ${rateDelta.toFixed(3)} 超阈值 ${threshold}`);
  return {
    differ: setDiffer || rateDiffer, setDiffer, rateDiffer,
    missingInStandby, missingInMain,
    detail: parts.join('；') || '必填字段集合与空值率一致',
  };
}
