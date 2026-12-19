// 只在未配置服务的预览模式使用。金额为整数分。
module.exports = {
  shop:'爪印小店',
  items: [
    ['P001','鲜鸡成猫粮 1.5kg','主粮',8900,12,'袋','cat'],
    ['P002','小型犬全价粮 2kg','主粮',9800,8,'袋','dog'],
    ['P003','三文鱼冻干 50g','零食',1850,16,'袋','fish'],
    ['P004','鸡肉猫条','零食',650,25,'支','food'],
    ['P005','羽毛逗猫棒','玩具',1500,2,'支','toy'],
    ['P006','豆腐猫砂 6L','日用',2800,9,'袋','bag'],
    ['S001','小型犬洗护 ≤5kg','洗护',5800,null,'次','bath'],
    ['S002','中型犬洗护 5–15kg','洗护',8800,null,'次','dog'],
    ['S003','短毛猫基础洗护','洗护',9800,null,'次','cat'],
    ['S004','修剪指甲','护理',1200,null,'次','care']
  ].map(([id,name,category,price,stock,unit,icon])=>
    ({ id,name,category,price,stock,unit,icon,version:1,kind:stock===null?'service':'goods' }))
}
