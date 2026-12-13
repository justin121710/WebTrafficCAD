import type { CadElement } from './types';
import { MARKING_NAMES, layerKeyOf, LAYERS, roadTextSpan } from './markings';

const arrowNames = { straight: '直行', left: '左轉', right: '右轉', straight_left: '直行左轉', straight_right: '直行右轉' };

export function selectionType(el: CadElement) {
  if (el.type === 'road_arrow') return 'road_arrow-' + el.arrowType;
  if (el.type === 'island' && el.hatchPattern === 'cross') return 'grid_box';
  if ('isLeftTurnGuide' in el && el.isLeftTurnGuide) return el.type + '-turn';
  return el.type;
}

export function groupByType(items: CadElement[]) {
  const groups = new Map<string, { key: string; name: string; code: string; count: number }>();
  for (const el of items) {
    const key = selectionType(el);
    const group = groups.get(key);
    if (group) { group.count++; continue; }
    const layer = LAYERS[layerKeyOf(el)];
    let name = MARKING_NAMES[key] ?? MARKING_NAMES[el.type] ?? el.type;
    if (el.type === 'road_arrow') name += ' · ' + (arrowNames[el.arrowType] ?? el.arrowType);
    if (key.endsWith('-turn')) name += ' · 左彎導引線';
    groups.set(key, { key, name, code: layer?.name ?? '', count: 1 });
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

export type SelectionMode = 'replace' | 'add' | 'subtract' | 'intersect';

export function filterSelection(visible: CadElement[], previous: Set<string>, types: Set<string>, mode: SelectionMode) {
  return visible.filter(el => {
    const matched = types.has(selectionType(el));
    const selected = previous.has(el.id);
    switch (mode) {
      case 'replace': return matched;
      case 'add': return selected || matched;
      case 'subtract': return selected && !matched;
      case 'intersect': return selected && matched;
    }
  });
}

// 批次套用規格時保留各自的錨點、控制點、關聯與衍生幾何。
export function updateSelection(items: CadElement[], ids: Set<string>, original: CadElement, updated: CadElement) {
  const changes = Object.fromEntries(Object.entries(updated).filter(([key, value]) =>
    !['id', 'outerCurveId', 'angleDeg', 'isValid', 'minRadius'].includes(key) &&
    ['number', 'string', 'boolean'].includes(typeof value) && value !== original[key as keyof CadElement]));
  const hasChanges = Object.keys(changes).length > 0;
  return items.map(item => {
    if (item.id === original.id) return updated;
    if (!ids.has(item.id) || item.type !== original.type || !hasChanges) return item;
    return { ...item, ...changes };
  });
}

export function flipMarkings(items: CadElement[], type: 'road_arrow' | 'road_text'): CadElement[] {
  return items.map(el => {
    if (el.type !== type) return el;
    const a = el.angle || 0;
    const angle = Math.atan2(-Math.sin(a), -Math.cos(a));
    if (el.type === 'road_arrow') return { ...el, angle };
    // 標字最後一格改作插入點，以保持原有位置。
    const length = roadTextSpan(el);
    return { ...el, angle, p: { x: el.p.x + Math.cos(a) * length, y: el.p.y + Math.sin(a) * length } };
  });
}
