import type {View} from './workflow'
export const tabs=['Overview','Targets','Services','Diagnosis','Findings','Evidence','Approvals','Security','History'] as const
export type Tab=typeof tabs[number]
export function lines(tab:Tab,v:View):string[]{
  switch(tab){
    case 'Overview':return ['离线合成实验 · 无服务器连接','状态 '+v.phase+' · R'+v.run,
      '已采集 '+v.evidence.length+'/2 · 目标 fixture-m6',v.report||'报告：完成后生成。']
    case 'Targets':return ['fixture-m6 · 模拟 production','只读 · SSH 未连接 · 无真实主机授权']
    case 'Services':return ['fixture-api · 项目 fixture-project','来源：固定夹具；不发现网络服务。']
    case 'Diagnosis':return ['状态 '+v.phase,'检查：CPU 数量是否持续低于 4？','采样窗口 2 · 并发 1 · 不自动重试',v.events.slice(-5).join(' → ')||'尚未开始']
    case 'Findings':return v.finding?[v.finding.id+' '+v.finding.title,v.finding.verdict,
      '支持：'+(v.finding.supporting.join(', ')||'无'),'反证：'+(v.finding.contradicting.join(', ')||'无'),v.finding.limitation]:['尚无已核验证据形成的结论。']
    case 'Evidence':return v.evidence.length?v.evidence.map(e=>e.id+' · W'+e.window+' · CPU '+e.cpu+' · '+e.classification+' · synthetic'):['尚无证据。']
    case 'Approvals':return v.pending?['等待审查 · R'+v.pending.run,'fixture-m6 / fixture-api · production',
      'service.logs.filtered · lines=10 · P2','限时 3000ms · 最多 256B · 有效期 30s','影响：读取敏感日志摘要；本实验不会执行。',
      '未验证可信签票来源，仅可拒绝。']:['当前没有待审批动作。','P2 不自动授权；生产 P3–P5 无批准入口。']
    case 'Security':return ['模式：隔离只读 · production（合成）','身份 / 主机指纹：仅夹具匹配，未核验真实 SSH',
      'Gateway：未连接 · 授权 Runtime Adapter：无','当前仅固定 P1 合成采样；无远端权限',
      '待审：'+(v.pending?'日志摘要 P2':'无'),'最近拒绝/停止：'+v.recent,
      '最近事件：'+(v.events.at(-1)||'无'),'Kill Switch：'+(v.killed?'已锁定':'未触发')]
    case 'History':return v.history.length?v.history.map(h=>'R'+h.run+' '+h.phase+' · '+h.count+' 条证据 · '+h.report):['本会话暂无历史。']
  }
}
