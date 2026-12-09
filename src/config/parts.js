// src/config/parts.js —— 部件热点说明（W5 / docs/cz10b-技术方案.md F8）
// 纪律：只写通识功能描述；不含尺寸、数量、时刻与任务结论（R1~R6 卡口覆盖）。
// 键名对应各 mesh 的 userData.partId，拾取时向上追溯最近一个。

export const PART_INFO = {
  core:    { name: '芯级', text: '装填推进剂的主箭体，相当于整枚火箭的躯干' },
  stage1:  { name: '一级动力段', text: '起飞阶段的主要推力来源，工作结束后与上级脱离' },
  booster: { name: '助推器', text: '起飞时提供额外推力，燃尽后分离抛掉以减轻重量' },
  fairing: { name: '整流罩', text: '飞行途中保护载荷穿过大气层，冲出稠密大气后抛离' },
  payload: { name: '载荷舱位', text: '整流罩内部的空间用于安置卫星等有效载荷' },
  tower:   { name: '发射塔架', text: '含脐带塔与钢结构服务塔：在架时提供供电、供气、人员通道与防雷，起飞时不随箭移动' },
  table:   { name: '发射平台', text: '承载全箭并承受起飞载荷，可载着火箭整体转运' },
  arm:     { name: '脐带摆杆', text: '在架时连接箭体与塔架，起飞瞬间向外摆开' },
};
