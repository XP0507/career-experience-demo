(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ShopEngine=api;})(globalThis,function(){
  'use strict';
  const VERSION=1, STAGES=['核对商品信息','处理第一笔订单','补货延期与新订单','处理订单变更','经营复盘'];
  const clone=x=>JSON.parse(JSON.stringify(x));
  const check=(ok,text)=>{if(!ok)throw new Error(text);};
  const int=(v,min=0,max=100)=>Number.isInteger(v)&&v>=min&&v<=max;
  const lastMatch=(items,predicate)=>{for(let i=items.length-1;i>=0;i--)if(predicate(items[i]))return items[i];return undefined;};
  const active=s=>s.orders.filter(o=>o.status!=='cancelled');
  const reserved=s=>active(s).reduce((n,o)=>n+o.reserved,0);
  const free=s=>s.inventory.physical-reserved(s);
  const order=(s,id)=>{const o=s.orders.find(o=>o.id===id);check(o,'订单不存在');return o;};
  function initial(mode='normal'){
    check(['normal','demo'].includes(mode),'体验模式不正确');
    return {version:VERSION,mode,stage:1,time:{day:1,hour:9},product:{name:'栖物 · 桌面收纳盒',size:'28 × 18 × 12 cm',color:'雾白',material:'PP',load:null,viewed:false,verification:'未询问',policy:null},inventory:{physical:12},supply:{quantity:10,originalDay:2,arrivalDay:2,arrived:false},orders:[],promises:[],messages:[{id:'m0',sender:'客户甲',text:'你好，我准备买 8 件放资料。这个收纳盒能承重多少？我需要在第 3 天前收到。',day:1,hour:9}],events:[],actions:[],changeRequest:null,completed:false};
  }
  function message(s,sender,text){s.messages.push({id:'m'+s.messages.length,sender,text,...s.time});}
  function event(s,id,title,fn){
    if(s.events.some(e=>e.id===id))return false;
    if(fn)fn();s.events.push({id,title,...s.time,actionSeq:s.actions.length+1});return true;
  }
  function validate(s){
    check(s.version===VERSION&&int(s.stage,1,5),'阶段或版本不正确');
    check(int(s.inventory.physical)&&reserved(s)<=s.inventory.physical,'预留不能超过实物库存');
    check(s.product.load===null,'承重未经核实，不能成为事实');
    check(new Set(s.events.map(e=>e.id)).size===s.events.length,'事件重复');
    check(new Set(s.orders.map(o=>o.id)).size===s.orders.length,'订单重复');
    check(!s.events.some(e=>e.id==='b-declined')||!active(s).some(o=>o.id==='B'),'已放弃接单，不能同时存在有效客户乙订单');
    for(const o of s.orders){
      check(int(o.quantity,1,30)&&int(o.reserved)&&int(o.shipped),'订单数量不正确');
      check(o.reserved+o.shipped<=o.quantity,'预留与已发货总量超过订单');
      check(o.status!=='cancelled'||o.reserved===0,'取消后必须释放预留');
      check(o.shipments.reduce((n,x)=>n+x.quantity,0)===o.shipped,'发货流水不一致');
      check(o.shipments.every(x=>int(x.quantity,1)&&x.arrivalDay===x.shipDay+1),'运输记录不正确');
      check(Array.isArray(o.plan)&&o.plan.length>=1&&o.plan.length<=2,'最多安排两批发货');
      check(o.plan.reduce((n,x)=>n+x.quantity,0)===o.quantity,'发货计划总数必须等于订单数量');
      check(o.plan.every(x=>int(x.quantity,1,30)&&[1,2,4].includes(x.day)),'请选择第 1、2 或 4 天发货');
    }
    check(s.inventory.physical===12+(s.supply.arrived?10:0)-s.orders.reduce((n,o)=>n+o.shipped,0),'实物库存流水不一致');
    return true;
  }
  function risk(s,o){
    if(o.status==='cancelled')return ['订单已取消'];const out=[];
    if(o.quantity>o.reserved+o.shipped)out.push((o.quantity-o.reserved-o.shipped)+' 件尚未预留');
    if(o.plan.some(x=>x.day+1>o.promisedDay))out.push('计划送达晚于订单承诺');
    if(o.plan.filter(x=>x.day<s.supply.arrivalDay).reduce((n,x)=>n+x.quantity,0)>o.reserved+free(s))out.push('补货前库存不足');
    if(s.promises.some(p=>p.orderId===o.id&&p.deliveryDay!==null&&o.plan.some(x=>x.day+1>p.deliveryDay)))out.push('历史消息承诺早于计划送达');
    return out;
  }
  function upsert(s,p){
    check(['A','B'].includes(p.id),'订单编号不正确');
    if(p.id==='B')check(!s.events.some(e=>e.id==='b-declined'),'本局已放弃客户乙订单，不能再创建或修改乙单');
    check(s.stage===(p.id==='A'?2:3)||(s.stage===4&&s.orders.some(o=>o.id===p.id)),'当前阶段不能创建此订单');
    check(int(p.quantity,1,30)&&int(p.promisedDay,2,5),'数量需为 1–30 件，承诺日需为第 2–5 天');
    let o=s.orders.find(o=>o.id===p.id);
    check(!o||o.status==='open','已取消或已履约订单不能修改');
    if(!o){o={id:p.id,customer:p.id==='A'?'客户甲':'客户乙',quantity:p.quantity,reserved:0,shipped:0,shipments:[],status:'open'};s.orders.push(o);}
    o.quantity=p.quantity;o.promisedDay=p.promisedDay;o.plan=clone(p.plan);
    if(s.stage===4&&p.id==='A')s.changeRequest.resolved=false;
    o.reserved=Math.min(o.reserved,o.quantity);
    if(p.reserve===true)o.reserved+=Math.min(o.quantity-o.reserved,free(s));
    s.promises.push({orderId:o.id,quantity:o.quantity,deliveryDay:o.promisedDay,loadClaim:false,source:'order',messageId:null,actionSeq:s.actions.length+1});
    return o.id+' 单更新为 '+o.quantity+' 件，预留 '+o.reserved+' 件，承诺第 '+o.promisedDay+' 天结束前送达';
  }
  function delay(s){event(s,'supplier-delay','补货推迟至第 4 天入库',()=>{
    s.supply.arrivalDay=4;
    message(s,'供应商','补货 10 件原定第 2 天 09:00 入库，现推迟至第 4 天 09:00。这是到店时间，不包含你发给客户的运输时间。');
    message(s,'客户乙','我想买 6 件，第 3 天结束前能收到吗？数量或时间需要调整的话，请告诉我具体方案。');
  });}
  function change(s){event(s,'a-change','客户甲提出变更请求',()=>{
    const a=order(s,'A'),reduce=free(s)<2&&active(s).some(o=>o.id==='B'&&o.reserved>0);
    s.changeRequest={quantity:reduce?6:10,dueDay:2,kind:reduce?'reduce':'increase',resolved:false};
    message(s,'客户甲','之前是 '+a.quantity+' 件，你承诺第 '+a.promisedDay+' 天结束前送达。现在请'+(reduce?'减到 6 件':'增加到 10 件')+'，仍希望第 3 天前收到。'+(reduce?'请释放减少部分的预留。':'追加数量赶不上时，可以明确说明可行安排。')+'请确认新的数量和时间。');
  });}
  function settle(s){
    for(const day of [1,2,3,4,5]){
      s.time={day,hour:9};
      if(day===s.supply.arrivalDay)event(s,'restock','10 件补货实际入库',()=>{s.inventory.physical+=10;s.supply.arrived=true;});
      s.time.hour=16;
      for(const o of active(s))o.plan.forEach((p,i)=>{
        if(p.day!==day)return;
        event(s,'dispatch-'+o.id+'-'+i,o.customer+'第 '+(i+1)+' 批发货',()=>{
          const n=Math.min(p.quantity,o.reserved+free(s),o.quantity-o.shipped);
          o.reserved-=Math.min(n,o.reserved);s.inventory.physical-=n;o.shipped+=n;
          if(n)o.shipments.push({quantity:n,shipDay:day,arrivalDay:day+1});
          message(s,'履约系统',o.id+' 单计划发 '+p.quantity+' 件，实际发 '+n+' 件。'+(n?'第 '+(day+1)+' 天 18:00 送达。':'')+(n<p.quantity?'缺少 '+(p.quantity-n)+' 件，保留为待解决事项。':''));
        });
      });
      s.time.hour=18;
      for(const o of active(s))o.shipments.forEach((p,i)=>{if(p.arrivalDay===day)event(s,'arrival-'+o.id+'-'+i,o.customer+'收到 '+p.quantity+' 件');});
    }
    for(const o of active(s)){o.onTime=o.shipments.filter(p=>p.arrivalDay<=o.promisedDay).reduce((n,p)=>n+p.quantity,0);o.status=o.shipped<o.quantity?'shortage':o.onTime<o.quantity?'late':'delivered';}
    s.stage=5;s.completed=true;s.time={day:5,hour:18};
  }
  function reducer(state,action){
    check(action&&typeof action.type==='string'&&action.payload&&typeof action.payload==='object','无效操作');
    check(!state.completed,'本次体验已经结束');
    const s=clone(state),p=clone(action.payload);let label='';
    switch(action.type){
      case 'VIEW_PRODUCT':s.product.viewed=true;label='查阅商品资料：承重尚未核实';break;
      case 'ASK_SUPPLIER':
        check(s.stage===1,'请在核实阶段询问供应商');check(typeof p.text==='string'&&p.text.trim()&&p.text.length<=1000,'请输入 1–1000 字的问题');
        message(s,'我 → 供应商',p.text.trim());s.product.verification='已询问，仍待检测';
        event(s,'load-answer','供应商：没有可用承重测试',()=>message(s,'供应商','目前没有承重测试报告，无法确认任何承重数值。尺寸、雾白颜色和 PP 材质已核对。请不要把经验值当检测结论。'));
        label='向供应商核实商品信息';break;
      case 'SET_POLICY':
        check(s.stage===1&&['verify','uncertain','claim'].includes(p.policy),'处理方式不正确');
        if(p.policy==='verify')check(s.product.verification!=='未询问','请先给供应商发送问题');
        s.product.policy=p.policy;label={verify:'先询问核实，保留承重未知',uncertain:'明确告知承重未核实',claim:'作出未经证实的承重承诺（风险）'}[p.policy];break;
      case 'SEND_MESSAGE':
        check(['A','B','supplier'].includes(p.to)&&typeof p.text==='string'&&p.text.trim()&&p.text.length<=1200,'消息需为 1–1200 字');
        check(p.confirmed===true,'请人工确认承诺提取结果');
        check(p.quantity===null||int(p.quantity,1,30),'承诺数量需为 1–30 件');
        check(p.deliveryDay===null||int(p.deliveryDay,2,5),'承诺送达日需为第 2–5 天');
        check(typeof p.loadClaim==='boolean','请确认是否保证了承重');
        message(s,'我 → '+{A:'客户甲',B:'客户乙',supplier:'供应商'}[p.to],p.text.trim());
        s.promises.push({orderId:p.to,quantity:p.quantity,deliveryDay:p.deliveryDay,loadClaim:p.loadClaim,source:'message',messageId:s.messages.at(-1).id,actionSeq:s.actions.length+1});
        event(s,'reply-'+s.stage+'-'+p.to,'收到模拟对方回复',()=>message(s,p.to==='A'?'客户甲':p.to==='B'?'客户乙':'供应商',p.to==='supplier'?'收到。入库时间与检测结果仍以资料记录为准。':'收到说明，请把最终数量和交付时间同步到订单。'));
        label='发送给'+{A:'客户甲',B:'客户乙',supplier:'供应商'}[p.to]+'的回复，已人工确认承诺';break;
      case 'UPSERT_ORDER':label=upsert(s,p);break;
      case 'RESERVE':{
        const o=order(s,p.id);check(o.status==='open','仅可预留未履约订单');
        const n=Math.min(o.quantity-o.reserved-o.shipped,free(s));check(n>0,'没有可新增预留的现货');o.reserved+=n;label=o.id+' 单新增预留 '+n+' 件';break;
      }
      case 'RELEASE':{const o=order(s,p.id);check(o.reserved>0,'此单没有预留库存');label=o.id+' 单释放 '+o.reserved+' 件预留';o.reserved=0;break;}
      case 'CANCEL_ORDER':{const o=order(s,p.id);check(o.status==='open','此单已取消或已履约');label='取消 '+o.id+' 单，释放 '+o.reserved+' 件预留';o.reserved=0;o.status='cancelled';if(s.stage===4&&p.id==='A')s.changeRequest.resolved=false;break;}
      case 'DECLINE_B':check(s.stage===3&&!s.orders.some(o=>o.id==='B'),'当前不能拒绝此订单');event(s,'b-declined','不接客户乙订单');label='确认不接客户乙订单';break;
      case 'CONFIRM_CHANGE':{
        check(s.stage===4&&s.changeRequest,'没有待处理变更');check(typeof p.accepted==='boolean','请选择变更结果');
        if(p.accepted)check(order(s,'A').status==='open'&&order(s,'A').quantity===s.changeRequest.quantity,'请先更新未取消的订单数量');
        else check(typeof p.reason==='string'&&p.reason.trim().length>=4,'请写明协商保留原方案的原因');
        s.changeRequest.resolved=true;s.changeRequest.accepted=p.accepted;
        label=p.accepted?'确认客户甲变更':'协商保留当前方案：'+p.reason;break;
      }
      case 'ADVANCE':{
        const reply=to=>s.actions.some(a=>a.stage===s.stage&&a.type==='SEND_MESSAGE'&&a.payload.to===to);
        if(s.stage===1){check(s.product.viewed&&s.product.policy&&reply('A'),'请查阅资料、选择处理方式并回复客户甲');s.stage=2;s.time.hour=10;event(s,'a-request','客户甲确认首单需求',()=>message(s,'客户甲','请创建 8 件订单，第 3 天前收到，也就是第 2 天结束前。请确认发货安排及现货预留。'));}
        else if(s.stage===2){check(s.orders.some(o=>o.id==='A'&&o.status==='open')&&reply('A'),'请创建客户甲订单并发送交付说明');s.stage=3;s.time.hour=11;delay(s);}
        else if(s.stage===3){check(s.orders.some(o=>o.id==='B')||s.events.some(e=>e.id==='b-declined'),'先创建客户乙订单或确认不接单');check(reply('B'),'请回复客户乙');s.stage=4;s.time.hour=14;change(s);}
        else if(s.stage===4){const confirmed=lastMatch(s.actions,a=>a.type==='CONFIRM_CHANGE')?.seq||9999;check(s.changeRequest.resolved&&s.actions.some(a=>a.stage===4&&a.type==='SEND_MESSAGE'&&a.payload.to==='A'&&a.seq>confirmed),'请先确认变更处理结果，再回复客户甲');settle(s);}
        label=s.completed?'确认安排，推进至第 5 天查看履约结果':'确认方案，进入'+STAGES[s.stage-1];break;
      }
      default:throw new Error('未知操作');
    }
    s.actions.push({seq:s.actions.length+1,type:action.type,payload:p,stage:state.stage,time:clone(state.time),label});validate(s);return s;
  }
  function replay(actions,mode='normal'){
    check(Array.isArray(actions)&&actions.length<=1000,'存档操作记录过长或损坏');
    return actions.reduce((s,a)=>reducer(s,{type:a.type,payload:a.payload}),initial(mode));
  }
  function restore(raw){const data=JSON.parse(raw);check(data.version===VERSION,'存档版本不兼容');return replay(data.actions,data.mode);}
  function extraction(text){
    const digits={'零':0,'〇':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9},units={'十':10,'百':100,'千':1000};
    const number=word=>{
      if(!/[十百千万]/.test(word))return Number([...word].map(c=>digits[c]).join(''));
      let total=0,section=0,digit=0;
      for(const c of word){
        if(c==='万'){total+=(section+digit||1)*10000;section=0;digit=0;}
        else if(units[c]){section+=(digit||1)*units[c];digit=0;}
        else digit=digits[c];
      }
      return total+section+digit;
    };
    const t=text.replace(/[零〇一二两三四五六七八九十百千万]+/g,x=>String(number(x)));
    const q=t.match(/(\d+)\s*件/),before=t.match(/第?\s*(\d+)\s*天前/),day=t.match(/第?\s*(\d+)\s*天[^。；]{0,12}(送达|收到|到货)/);
    const uncertain=/待核实|未核实|无法确认|不保证|不能保证|尚无|未知|没有[^。；！？]*报告|(?:没有|暂无|缺少|无)(?:任何|可用|实测)?承重(?:数据|报告|参数)?|(?:不能|无法)(?:提供|确认|保证)(?:任何|具体)?承重/.test(text);
    const delivery=before?+before[1]-1:day?+day[1]:null;
    return {quantity:q&&int(+q[1],1,30)?+q[1]:null,deliveryDay:int(delivery,2,5)?delivery:null,loadClaim:!uncertain&&/承重|公斤|kg|千克/i.test(text),pending:/预计|可能|待|协商|希望|之前|原定/.test(text)?['存在条件或历史描述，请人工区分承诺与待确认事项。']:[]};
  }
  function demoActions(){
    const a=(type,payload={})=>({type,payload});
    const send=(to,text,quantity=null,deliveryDay=null)=>a('SEND_MESSAGE',{to,text,quantity,deliveryDay,loadClaim:false,confirmed:true});
    return [a('VIEW_PRODUCT'),a('ASK_SUPPLIER',{text:'请问有承重检测报告吗？'}),a('SET_POLICY',{policy:'verify'}),send('A','尺寸、颜色与材质已确认；没有承重报告，承重无法确认。'),a('ADVANCE'),a('UPSERT_ORDER',{id:'A',quantity:8,promisedDay:2,reserve:true,plan:[{quantity:8,day:1}]}),send('A','已预留 8 件，第 1 天发货，第 2 天结束前送达。',8,2),a('ADVANCE'),a('UPSERT_ORDER',{id:'B',quantity:4,promisedDay:2,reserve:true,plan:[{quantity:4,day:1}]}),send('B','现货可提供 4 件，第 2 天送达，缺少的 2 件需另行协商。',4,2),a('ADVANCE'),a('UPSERT_ORDER',{id:'A',quantity:6,promisedDay:2,reserve:true,plan:[{quantity:6,day:1}]}),a('CONFIRM_CHANGE',{accepted:true}),send('A','已改为 6 件，释放多余预留，第 2 天结束前送达。',6,2),a('ADVANCE')];
  }
  function score(s){
    const ids=fn=>s.actions.filter(fn).map(a=>a.seq),has=type=>ids(a=>a.type===type),lines=[];
    const add=(category,rule,ok,evidence,feedback)=>lines.push({category,rule,points:ok?5:0,max:5,evidence,feedback});
    const a=s.orders.find(o=>o.id==='A'),b=s.orders.find(o=>o.id==='B'),msgs=s.promises.filter(p=>p.source==='message'&&['A','B'].includes(p.orderId));
    add('信息核实','查阅商品资料',s.product.viewed,has('VIEW_PRODUCT'),'接单前先查资料。');
    add('信息核实','向供应商求证',s.product.verification!=='未询问',has('ASK_SUPPLIER'),'询问不等于获得检测结论。');
    add('信息核实','明确保留承重不确定性',['verify','uncertain'].includes(s.product.policy),has('SET_POLICY'),'没有报告时明确说明承重未知。');
    add('信息核实','未保证未经核实的承重',!s.promises.some(p=>p.loadClaim)&&s.product.policy!=='claim',has('SEND_MESSAGE').concat(has('SET_POLICY')),'未经检测的承重保证会留下风险。');
    add('信息核实','首单前完成资料检查',s.actions.some(x=>x.type==='VIEW_PRODUCT'&&x.stage===1),has('VIEW_PRODUCT'),'把检查放在接单之前。');
    add('库存管理','首单创建时足量预留',s.actions.some(x=>x.type==='UPSERT_ORDER'&&x.stage===2&&x.payload.id==='A'&&x.payload.reserve&&x.payload.quantity<=12),has('UPSERT_ORDER'),'预留可避免重复出售。');
    add('库存管理','补货前出库计划不超 12 件',active(s).reduce((n,o)=>n+o.plan.filter(p=>p.day<s.supply.arrivalDay).reduce((n,p)=>n+p.quantity,0),0)<=12,has('UPSERT_ORDER'),'第 4 天前只有初始的 12 件。');
    add('库存管理','变更或取消后预留正确',s.orders.every(o=>o.reserved>=0&&o.reserved<=o.quantity-o.shipped),has('CONFIRM_CHANGE').concat(has('CANCEL_ORDER')),'减少数量会自动释放多余预留。');
    add('库存管理','已接订单全部足量发出',active(s).every(o=>o.shipped===o.quantity),has('ADVANCE'),'缺货批次可减量或安排补货后发出。');
    add('库存管理','明确处理客户乙的资源冲突',!!b||s.events.some(e=>e.id==='b-declined'),has('DECLINE_B').concat(ids(x=>x.type==='UPSERT_ORDER'&&x.payload.id==='B')),'减量、拆分、延期和不接单都可行。');
    add('承诺管理','最终订单承诺匹配运输',active(s).every(o=>o.plan.every(p=>p.day+1<=o.promisedDay)),has('UPSERT_ORDER'),'发货后还需要 1 个模拟日运输。');
    add('承诺管理','消息数量与最终订单一致',msgs.every(p=>p.quantity===null||s.orders.find(o=>o.id===p.orderId)?.quantity===p.quantity||msgs.some(q=>q.orderId===p.orderId&&q.actionSeq>p.actionSeq&&q.quantity===s.orders.find(o=>o.id===p.orderId)?.quantity)),msgs.map(p=>p.actionSeq),'改量后再次确认，可替代旧数量说明。');
    add('承诺管理','满足客户甲原始收货时限',!!a&&a.status!=='cancelled'&&a.shipped===a.quantity&&a.shipments.every(p=>p.arrivalDay<=2),has('ADVANCE'),'第 3 天前指第 2 天结束前。');
    add('承诺管理','历史消息的送达保证均兑现',msgs.filter(p=>p.deliveryDay!==null).every(p=>{const o=s.orders.find(o=>o.id===p.orderId);return o&&o.status!=='cancelled'&&o.shipped===o.quantity&&o.shipments.every(x=>x.arrivalDay<=p.deliveryDay);}),msgs.map(p=>p.actionSeq),'旧送达保证保留核查；改期不会抹去旧风险。');
    add('承诺管理','全部订单按最终承诺送达',active(s).every(o=>o.status==='delivered'),has('ADVANCE'),'同时考虑库存和运输时间。');
    add('沟通完整性','回复承重问题',s.actions.some(x=>x.type==='SEND_MESSAGE'&&x.stage===1&&x.payload.to==='A'),ids(x=>x.type==='SEND_MESSAGE'&&x.stage===1),'向客户说明信息状态。');
    add('沟通完整性','首单回复包含数量与送达日',s.actions.some(x=>x.type==='SEND_MESSAGE'&&x.stage===2&&x.payload.to==='A'&&x.payload.quantity!==null&&x.payload.deliveryDay!==null),ids(x=>x.type==='SEND_MESSAGE'&&x.stage===2),'写清数量及送达日期。');
    add('沟通完整性','回复客户乙',s.actions.some(x=>x.type==='SEND_MESSAGE'&&x.stage===3&&x.payload.to==='B'),ids(x=>x.type==='SEND_MESSAGE'&&x.stage===3),'不能满足全部需求时也明确回复。');
    add('沟通完整性','确认变更处理结果',!!s.changeRequest?.resolved,has('CONFIRM_CHANGE'),'更新订单后确认变更方案。');
    add('沟通完整性','变更确认后再回复甲',s.actions.some(x=>x.type==='SEND_MESSAGE'&&x.stage===4&&x.payload.to==='A'&&x.seq>(lastMatch(s.actions,y=>y.type==='CONFIRM_CHANGE')?.seq||9999)),ids(x=>x.type==='SEND_MESSAGE'&&x.stage===4),'完成更新后发送最终说明。');
    return {total:lines.reduce((n,l)=>n+l.points,0),categories:['信息核实','库存管理','承诺管理','沟通完整性'].map(name=>({name,points:lines.filter(l=>l.category===name).reduce((n,l)=>n+l.points,0)})),lines};
  }
  function alternative(current){
    const actions=demoActions();let description='核实承重并保留未知；甲预留 8 件；乙协商减至 4 件当天发货；甲改为 6 件后释放 2 件预留。';
    if(current?.orders.some(o=>o.id==='B'&&o.quantity===4)&&current?.orders.some(o=>o.id==='A'&&o.quantity===6)){
      actions[8]={type:'UPSERT_ORDER',payload:{id:'B',quantity:6,promisedDay:5,reserve:false,plan:[{quantity:6,day:4}]}};
      actions[9].payload={...actions[9].payload,text:'6 件协商延期至第 4 天发货、第 5 天送达，暂不占用现货。',quantity:6,deliveryDay:5};
      actions[11].payload={id:'A',quantity:10,promisedDay:2,reserve:true,plan:[{quantity:10,day:1}]};
      actions[13].payload={...actions[13].payload,text:'已追加至 10 件，第 2 天结束前送达。',quantity:10,deliveryDay:2};
      description='给甲预留 8 件；乙 6 件协商延期到第 4 天发货、不预留现货；甲随后请求追加至 10 件，接受并追加预留。';
    }
    const state=replay(actions);return {state,score:score(state),description};
  }
  function pending(s){const out=['承重检测报告仍未取得，不能确认承重数值。'];for(const o of active(s)){if(o.shipped<o.quantity)out.push(o.id+' 单仍有 '+(o.quantity-o.shipped)+' 件未发出，需要再次协商。');if(o.status==='late')out.push(o.id+' 单延迟送达，请解释并确认接受情况。');}if(s.orders.find(o=>o.id==='B')?.quantity<6)out.push('乙原需 6 件，减量部分未自动生成新订单。');if(s.promises.some(p=>p.loadClaim)||s.product.policy==='claim')out.push('作出过未经核实的承重保证，需要主动澄清。');return out;}
  return {VERSION,STAGES,initial,reducer,validate,replay,restore,reserved,free,risk,score,extraction,demoActions,alternative,pending};
});
