/**
 * 跨站点实体绑定：配置项键 = 系统编码 + 配置项路径。
 *
 * 同一路径在两侧出现多候选时 **拒绝自动配对**，转人工 —— 配错比不配更糟。
 */
import type { ConfigDescriptor } from '../snapshot/types.ts';

export interface AlignedPair {
  /** 对齐键：system_code::item_path */
  key: string;
  left?: ConfigDescriptor;
  right?: ConfigDescriptor;
  /** 一侧出现多候选，本轮不自动配对。 */
  ambiguous: boolean;
}

export interface AlignResult {
  pairs: AlignedPair[];
  /** 歧义条目：同键多候选，需人工重锚。 */
  ambiguous: AlignedPair[];
}

export function alignKey(descriptor: ConfigDescriptor): string {
  return `${descriptor.system_code}::${descriptor.item_path}`;
}

function groupByKey(items: ConfigDescriptor[]): Map<string, ConfigDescriptor[]> {
  const map = new Map<string, ConfigDescriptor[]>();
  for (const item of items) {
    const key = alignKey(item);
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return map;
}

/**
 * 两侧描述 → 对齐结果。
 * 配对成功的进 pairs；同键多候选的进 ambiguous（不自动配对，保留全部候选）。
 */
export function alignByKey(
  left: ConfigDescriptor[],
  right: ConfigDescriptor[],
): AlignResult {
  const leftMap = groupByKey(left);
  const rightMap = groupByKey(right);
  const pairs: AlignedPair[] = [];
  const ambiguous: AlignedPair[] = [];
  const keys = new Set([...leftMap.keys(), ...rightMap.keys()]);

  for (const key of [...keys].sort()) {
    const leftItems = leftMap.get(key) ?? [];
    const rightItems = rightMap.get(key) ?? [];
    if (leftItems.length > 1 || rightItems.length > 1) {
      ambiguous.push({
        key,
        left: leftItems[0],
        right: rightItems[0],
        ambiguous: true,
      });
      continue;
    }
    const pair: AlignedPair = { key, ambiguous: false };
    if (leftItems[0]) pair.left = leftItems[0];
    if (rightItems[0]) pair.right = rightItems[0];
    pairs.push(pair);
  }

  return { pairs, ambiguous };
}
