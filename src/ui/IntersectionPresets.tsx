import { useState } from 'react';
import type { IntersectionPreset, IntersectionSettings } from '../intersectionPresets';

interface Props {
  presets: IntersectionPreset[];
  settings: IntersectionSettings | null;
  onChange: (items: IntersectionPreset[]) => void;
  onLoad: (s: IntersectionSettings) => string;
  disabled: boolean;
}

export function IntersectionPresets({ presets, settings, onChange, onLoad, disabled }: Props) {
  const [selected, setSelected] = useState('');
  const [mode, setMode] = useState<'save' | 'delete' | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const name = draft.trim();
  const duplicate = presets.some(item => item.name === name);
  const button = 'px-3 py-1.5 rounded border border-white/20 hover:bg-white/10 disabled:opacity-40';
  const field = 'w-44 min-w-0 rounded border border-white/20 bg-[#11151a] px-2 py-1.5';
  const current = presets.find(p => p.name === selected);
  return <div className="border-b border-white/10 px-5 py-3">
    <form onSubmit={e => {
      e.preventDefault();
      if (disabled) return;
      if (mode === 'save' && name && !duplicate && settings) {
        onChange([...presets, { name, settings }]);
        setSelected(name);
        setMessage(`已將「${name}」加入專案。請儲存專案 JSON 以保留方案。`);
      } else if (mode === 'delete' && current) {
        onChange(presets.filter(item => item !== current));
        setSelected('');
        setMessage('已刪除方案，圖面與預覽保持不變。');
      } else return;
      setMode(null);
    }}>
      <fieldset disabled={disabled} className="flex flex-wrap items-center gap-2 disabled:opacity-50">
        <h2 id="intersection-title" className="text-base font-semibold mr-auto">設計十字路口</h2>
        {mode === 'save' ? <>
          <input autoFocus className={field} aria-label="方案名稱" placeholder="輸入方案名稱" value={draft}
            onChange={e => setDraft(e.target.value)} />
          <button className={button} disabled={!name || duplicate || !settings}>儲存方案</button>
        </> : mode === 'delete' ? <>
          <span className="max-w-60 truncate text-red-200">刪除「{selected}」？</span>
          <button className={button + ' bg-red-900'}>確認刪除</button>
        </> : <>
          {presets.length > 0 && <>
            <select aria-label="專案方案" className={field} value={selected} onChange={e => {
              setSelected(e.target.value);
              setMessage('');
            }}>
              <option value="">選擇方案（{presets.length}）</option>
              {presets.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
            <button type="button" className={button} disabled={!current} onClick={() => {
              if (current) setMessage(onLoad(current.settings));
            }}>載入方案</button>
            <button type="button" className={button} disabled={!current} onClick={() => {
              setMode('delete');
              setMessage('');
            }}>刪除方案</button>
          </>}
          <button type="button" className={button} disabled={!settings} onClick={() => {
            setDraft('');
            setMode('save');
            setMessage('');
          }}>另存方案</button>
        </>}
        {mode && <button type="button" className={button} onClick={() => setMode(null)}>返回</button>}
      </fieldset>
    </form>
    {mode === 'save' && duplicate && <p role="alert" className="mt-2 text-amber-300">方案名稱已使用，請換一個名稱。</p>}
    {message && <p role="status" className="mt-2 text-sky-200 break-words">{message}</p>}
  </div>;
}
