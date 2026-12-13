import {junctionSpace,type SpaceInput} from './junctionSpace';
self.onmessage=({data}:MessageEvent<SpaceInput>)=>{
  try {self.postMessage({result:junctionSpace(data)});}
  catch(e) {self.postMessage({error:e instanceof Error?e.message:'請檢查路口範圍。'});}
};
