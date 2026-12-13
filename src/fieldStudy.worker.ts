import {buildStudy,type StudyInput} from './fieldStudy';

self.onmessage=({data}:MessageEvent<StudyInput>)=>{
  try {self.postMessage(buildStudy(data));}
  catch(e) {self.postMessage({error:e instanceof Error?e.message:'無法建立，請檢查配置。'});}
};
