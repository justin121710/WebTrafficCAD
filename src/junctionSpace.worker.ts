import {createJunctionSolver,type SpaceInput} from './junctionSpace';

let solve:ReturnType<typeof createJunctionSolver>|undefined;
self.onmessage=({data:input}:MessageEvent<Pick<SpaceInput,'settings'>&Partial<Pick<SpaceInput,'data'>>>)=>{
  try {
    if(input.data) solve=createJunctionSolver(input.data);
    if(!solve) throw new Error('缺少圖面及模擬資料。');
    self.postMessage({result:solve(input.settings)});
  } catch(e) {self.postMessage({error:e instanceof Error?e.message:'請檢查路口範圍。'});}
};
