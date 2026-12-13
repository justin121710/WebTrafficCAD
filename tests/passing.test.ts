import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exampleSection,validSection,widthCheck} from '../src/passing';
import {readStreetBrief} from '../src/street';
import {projectError} from '../src/projectCheck';

test('會車寬只在最外側加餘裕，保留步行帶後區分接近與不足',()=>{
  const {available,rows}=widthCheck(exampleSection);
  assert.equal(available,3);
  assert.deepEqual(rows.map(v=>[v.single,v.pair,v.soloMargin,v.pairMargin]),[
    [2.7,5.3,.3,-2.3],[3,5.6,0,-2.6],[3.2,5.8,-.2,-2.8],
  ]);
  const alt=widthCheck({...exampleSection,mirrors:.2,opposing:.8}).rows[1];
  assert.equal(alt.soloMargin,-.2);
  assert.equal(alt.pair,4.5);
  assert.equal(widthCheck({...exampleSection,walk:5}).available,-.5);
});
test('斷面可隨專案保存，拒絕空值、負值及非有限寬度，舊專案不套用假設',()=>{
  assert.equal(readStreetBrief().section,undefined);
  const brief={role:0,notes:'',section:exampleSection};
  assert.deepEqual(readStreetBrief(brief),brief);
  for (const bad of [{total:NaN},{meeting:-1},{opposing:0},{fixed:Infinity},{mirrors:null},{walk:'1'}]) {
    const section={...exampleSection,...bad};
    assert.equal(validSection(section),false);
    assert.match(projectError({cad:{elements:[],streetBrief:{...brief,section}}}),/會車/);
  }
});
