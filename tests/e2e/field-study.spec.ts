import {test,expect} from './cad';

test('空白推演保留獨立建築線、車道及三種車流，推算後才建立曲線島',async({page,cad})=>{
  test.setTimeout(220000);
  await cad.button('荷式保護路口').click();
  await page.locator('#aerial-start').click();
  await cad.button('配置左轉車道').click();
  await cad.button('配置自行車道').click();
  await expect(page.locator('#cycle-check')).toContainText('6.05 m');
  await cad.button('推算全路口差集').click();
  await expect(page.locator('#space-counts')).toContainText('1054.78',{timeout:125000});
  await cad.button('勾選內部 8 區').click();
  await expect(page.locator('#space-balance')).toContainText('125.91');
  await cad.button('建立曲線島（8）').click();
  await cad.button('確認建立').click();
  const json=await cad.project();
  expect(json.simulation.paths).toHaveLength(14);
  expect(json.cad.streetBrief.space.built).toHaveLength(8);
});
