import { computeQuantities } from './markings';

export type Quantities = ReturnType<typeof computeQuantities>;
type Amount = Pick<Quantities[number], 'count' | 'area' | 'length'>;
const zero = { count: 0, length: 0, area: 0 };

function combine(a: Amount, b: Amount, sign = 1): Amount {
  return { count: a.count + sign * b.count, length: a.length + sign * b.length, area: a.area + sign * b.area };
}

// 銜接時，原有標線已在新路段內。先扣除再計入完整延伸線，虛線週期才會與出圖一致。
export function updateQuantities(original: Quantities, removed: Quantities, added: Quantities): Quantities {
  const result = new Map(original.map(row => [row.key, row]));
  for (const [rows, sign] of [[removed, -1], [added, 1]] as const) {
    for (const row of rows) {
      const current = result.get(row.key) ?? zero;
      const amount = combine(current, row, sign);
      if (amount.count > 0) result.set(row.key, { key: row.key, name: row.name, ...amount });
      else result.delete(row.key);
    }
  }
  return [...result.values()];
}

export function compareQuantities(before: Quantities, after: Quantities) {
  const a = new Map(before.map(row => [row.key, row]));
  const b = new Map(after.map(row => [row.key, row]));
  const pair = (key: string, name: string, first: Amount, second: Amount) =>
    ({ key, name, before: first, after: second, delta: combine(second, first, -1) });
  const rows = [...new Set([...a.keys(), ...b.keys()])].map(key =>
    pair(key, (a.get(key) ?? b.get(key))!.name, a.get(key) ?? zero, b.get(key) ?? zero));
  const total = (rows: Quantities) => rows.reduce<Amount>((sum, row) => combine(sum, row), zero);
  return { rows, total: pair('total', '合計', total(before), total(after)) };
}

export function amountText(value: number, signed = false) {
  const fixed = Math.abs(value).toFixed(2);
  if (fixed === '0.00') return fixed;
  return (value < 0 ? '-' : signed ? '+' : '') + fixed;
}

export function comparisonCsv(data: ReturnType<typeof compareQuantities>, baseline: string) {
  const groups = [baseline, '目前方案', '增減'];
  const columns = groups.flatMap(label => ['物件數', '實線長度(m)', '面積(m²)'].map(unit => label + unit));
  const cells = (a: Amount) => [a.count, amountText(a.length), amountText(a.area)];
  const lines = [ ['項目', ...columns], ...[...data.rows, data.total].map(row => [
    row.name, ...cells(row.before), ...cells(row.after), ...cells(row.delta),
  ]) ];
  return '\ufeff' + lines.map(line => line.join(',')).join('\r\n');
}
