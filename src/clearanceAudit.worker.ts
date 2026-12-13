import {reviewSpace, type AuditInput} from './clearanceAudit';

self.onmessage=(e:MessageEvent<{input:AuditInput; gap:number}>)=>{
  try { self.postMessage({report:reviewSpace(e.data.input,e.data.gap)}); }
  catch (err) { self.postMessage({error:err instanceof Error ? err.message : '檢核失敗，請先檢查圖元與軌跡。'}); }
};
