import { useEffect, useMemo, useRef, useState } from 'react';
import type { CadElement } from '../types';
import { groupByType, filterSelection, SelectionMode } from '../selection';
import { SelectionPreview } from './SelectionPreview';

interface Props {
  items: CadElement[];
  selected: CadElement[];
  onClose: () => void;
  onApply: (result: CadElement[], zoom: boolean) => void;
}

export function QuickSelect({ items, selected, onClose, onApply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const [query, setQuery] = useState('');
  const [types, setTypes] = useState(new Set<string>());
  const [mode, setMode] = useState<SelectionMode>('replace');
  const [zoom, setZoom] = useState(false);
  const groups = useMemo(() => groupByType(items), [items]);
  const shown = groups.filter(g => (g.name + ' ' + g.code).toLowerCase().includes(query.trim().toLowerCase()));
  const previous = useMemo(() => new Set(selected.map(el => el.id)), [selected]);
  const result = useMemo(() => filterSelection(items, previous, types, mode), [items, previous, types, mode]);
  function toggle(keys: string[], include: boolean) {
    const next = new Set(types);
    for (const key of keys) include ? next.add(key) : next.delete(key);
    setTypes(next);
  }
  const button = 'rounded px-2 py-1.5 hover:bg-white/10 disabled:opacity-40';
  return <dialog ref={dialog} aria-labelledby="quick-select-title" onCancel={onClose} onKeyDown={e => e.stopPropagation()}
    className="m-auto w-[770px] max-w-[95vw] rounded-md border border-white/15 bg-[#20242b] text-slate-100 backdrop:bg-black/65 shadow-xl">
    <form onSubmit={e => { e.preventDefault(); if (types.size) onApply(result, zoom); }}>
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
        <h2 id="quick-select-title" className="text-base font-semibold">快速選取</h2>
        <span className="text-slate-300">目前選取 {previous.size} ／ 可見 {items.length}</span>
      </div>
      <div className="grid sm:grid-cols-[1.1fr_1fr] gap-4 p-4">
        <div className="space-y-2 min-w-0">
          <input type="search" aria-label="搜尋類型或圖層代碼" placeholder="搜尋類型或圖層代碼" value={query}
            onChange={e => setQuery(e.target.value)} className="w-full p-2 rounded bg-[#11151a] border border-white/15" />
          <div className="flex justify-between items-center">
            <button type="button" className={button} disabled={!shown.length} onClick={() => toggle(shown.map(g => g.key), true)}>勾選搜尋結果</button>
            <button type="button" className={button} disabled={!types.size} onClick={() => setTypes(new Set())}>清除勾選 ({types.size})</button>
          </div>
          <div className="h-[min(32vh,246px)] overflow-auto rounded bg-[#16191e] border border-white/10">
            {!shown.length && <p className="p-4 text-slate-400">找不到符合的物件類型。</p>}
            {shown.map(group => <label key={group.key} title={group.code}
              className="flex items-center gap-2 py-2 px-3 hover:bg-white/5 cursor-pointer has-checked:bg-sky-400/10">
              <input type="checkbox" checked={types.has(group.key)} aria-label={group.name}
                onChange={e => toggle([group.key], e.target.checked)} />
              <span>{group.name}</span><span className="ml-auto text-slate-300 tabular-nums">{group.count}</span>
            </label>)}
          </div>
          <label className="flex items-center gap-3">選取方式
            <select value={mode} onChange={e => setMode(e.target.value as SelectionMode)} className="flex-1 rounded p-2 bg-[#11151a] border border-white/15">
              <option value="replace">取代目前選取</option>
              <option value="add" disabled={!previous.size}>加入目前選取</option>
              <option value="subtract" disabled={!previous.size}>從目前選取移除</option>
              <option value="intersect" disabled={!previous.size}>只保留目前選取中符合的物件</option>
            </select>
          </label>
        </div>
        <div className="min-w-0 self-center"><SelectionPreview original={items} result={types.size ? result : selected} /></div>
      </div>
      <footer className="flex items-center flex-wrap gap-3 px-4 py-3 border-t border-white/10">
        <label className="mr-auto flex items-center gap-2"><input type="checkbox" checked={zoom} onChange={e => setZoom(e.target.checked)} />縮放至選取範圍</label>
        <button type="button" className={button} onClick={onClose}>取消</button>
        <button disabled={!types.size} className="rounded px-4 py-2 bg-slate-100 text-slate-900 disabled:opacity-40" aria-live="polite">
          {!types.size ? '請勾選類型' : result.length ? `選取 ${result.length} 個物件` : '清除選取'}
        </button>
      </footer>
    </form>
  </dialog>;
}
