/* UI 只渲染数据；全部业务修改通过 ShopEngine.reducer。 */
(function(){
  'use strict';
  const E=ShopEngine,KEY='career-shop-v1',app=document.getElementById('app'),modal=document.getElementById('modal');
  let state=null,tab='messages',target='A',aiEnabled=false,aiBusy=false,aiMode=false,aiOutput=null;
  // AI 用量是界面元数据，不进入 reducer、操作序列或评分。
  const emptyUsage=()=>({last:null,total:0,reported:0,unreported:0});
  let aiUsage=emptyUsage();
  let storageError='',drafts={A:'',B:'',supplier:''},toastTimer,experienceId=0,aiController=null,aiBase=location.protocol==='file:'?'http://127.0.0.1:8780':location.origin;
  try{const raw=localStorage.getItem(KEY);if(raw){state=E.restore(raw);const value=JSON.parse(raw).aiUsage;if(value&&['total','reported','unreported'].every(k=>Number.isSafeInteger(value[k])&&value[k]>=0)&&(value.last===null||Number.isSafeInteger(value.last)&&value.last>=0))aiUsage={last:value.last,total:value.total,reported:value.reported,unreported:value.unreported};}}catch(_){storageError='本机存档无法读取，或浏览器禁止保存。可以重新体验；当前操作仍可在本页完成。';}
  if(state?.stage===3)target='B';
  function h(tag,attrs,...children){
    const node=document.createElement(tag);
    for(const [key,value] of Object.entries(attrs||{})){
      if(key.startsWith('on'))node.addEventListener(key.slice(2).toLowerCase(),value);
      else if(key==='class')node.className=value;
      else if(key==='checked'||key==='disabled'||key==='selected'||key==='hidden')node[key]=!!value;
      else if(key==='value')node.value=value;
      else node.setAttribute(key,String(value));
    }
    for(const child of children.flat(Infinity)){if(child!==null&&child!==undefined&&child!==false)node.append(child instanceof Node?child:document.createTextNode(String(child)));}
    return node;
  }
  const button=(text,onClick,cls='',attrs={})=>h('button',{type:'button',class:cls,onClick,...attrs},text);
  const tag=(text,color='')=>h('span',{class:'tag '+color},text);
  const note=text=>h('p',{class:'muted'},text);
  function icon(name){
    const paths={clock:'M12 8v4l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',arrow:'M4 12h15m-6-6 6 6-6 6',message:'M20 11a7 7 0 0 1-7 7H5l-3 3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3z M7 8h8 M7 12h5',box:'m3 7 9-4 9 4-9 4z M3 7v10l9 4 9-4V7 M12 11v10 M7 5l9 4',file:'M14 3H5v18h14V8z M14 3v5h5 M8 12h8 M8 16h6',check:'m5 12 4 4L19 6',shield:'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z m-4 9 3 3 5-6',leaf:'M19 4C9 3 3 7 5 14s15 7 14-10 M5 20l9-11'};
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'icon'}))svg.setAttribute(key,value);
    const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]||paths.arrow);svg.append(path);return svg;
  }
  const time=t=>'第 '+t.day+' 天 · '+String(t.hour).padStart(2,'0')+':00';
  function toast(text){const box=document.getElementById('toast');box.textContent=text;box.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.hidden=true,4400);}
  function clearActionError(){
    document.getElementById('action-error')?.remove();
    document.querySelectorAll('[aria-describedby~="action-error"]').forEach(node=>{
      const ids=node.getAttribute('aria-describedby').split(' ').filter(id=>id!=='action-error');
      if(ids.length)node.setAttribute('aria-describedby',ids.join(' '));else node.removeAttribute('aria-describedby');
      if(node.dataset.actionInvalid){node.removeAttribute('aria-invalid');delete node.dataset.actionInvalid;}
    });
  }
  function showActionError(message,control=document.activeElement){
    clearActionError();
    const error=h('p',{id:'action-error',class:'action-error',role:'alert'},message);
    const surface=modal.open?modal:control?.closest('.composer,.order-card,.task-tools,.workspace-footer')||document.getElementById('task-tools');
    if(!surface){toast(message);return;}
    if(control?.matches('button,input,textarea,select')){
      control.setAttribute('aria-describedby',((control.getAttribute('aria-describedby')||'')+' action-error').trim());
      if(control.matches('input,textarea,select')){control.setAttribute('aria-invalid','true');control.dataset.actionInvalid='true';}
    }
    surface.append(error);
  }
  function save(){try{localStorage.setItem(KEY,JSON.stringify({version:E.VERSION,mode:state.mode,actions:state.actions,aiUsage}));}catch(_){storageError='浏览器未能保存进度，请保持本页打开；可导出操作记录。';}}
  function usageText(){return '最近一次：'+(aiUsage.last===null?'未报告':aiUsage.last+' Token')+' · 本局已报告累计：'+aiUsage.total+' Token'+(aiUsage.unreported?' · '+aiUsage.unreported+' 次用量未确认':'')+'。仅累计网关报告值，不代表账单。';}
  function rememberUsage(usage){
    const n=usage?.total_tokens;
    aiUsage.last=Number.isSafeInteger(n)&&n>=0?n:null;
    if(aiUsage.last!==null&&Number.isSafeInteger(aiUsage.total+n)){aiUsage.total+=n;aiUsage.reported++;}else{aiUsage.last=null;aiUsage.unreported++;}
    save();const view=document.getElementById('ai-usage');if(view)view.textContent=usageText();
  }
  function dispatch(type,payload={},demo=false){
    if(state?.mode==='demo'&&!demo){toast('快速演示由“演示下一步”推进；可随时重新开始自由体验。');return false;}
    try{state=E.reducer(state,{type,payload});clearActionError();save();aiOutput=null;render();return true;}catch(error){showActionError(error.message);return false;}
  }
  function start(mode){experienceId++;if(aiController)aiController.abort();aiUsage=emptyUsage();state=E.initial(mode);tab='messages';target='A';drafts={A:'',B:'',supplier:''};aiOutput=null;save();render();window.scrollTo(0,0);}
  function openDialog(title,...children){modal.setAttribute('role',/清空|重新开始|取消 .*订单/.test(title)?'alertdialog':'dialog');modal.replaceChildren(h('div',{class:'dialog-heading row between'},h('h2',{id:'modal-title'},title),button('关闭',()=>modal.close(),'small',{'aria-label':'关闭对话框'})),...children);if(!modal.open)modal.showModal();}
  modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();}});
  function confirmReset(clear=false){
    openDialog(clear?'清空本机体验数据':'重新开始体验',note(clear?'将删除这个浏览器中本项目保存的操作记录，返回开始页面。':'当前体验进度将被新体验替换。你也可以先导出操作记录。'),h('div',{class:'dialog-actions'},button('保留当前进度',()=>modal.close()),button(clear?'确认清空':'开始新的体验',()=>{
      experienceId++;if(aiController)aiController.abort();try{localStorage.removeItem(KEY);}catch(_){}state=null;aiUsage=emptyUsage();drafts={A:'',B:'',supplier:''};aiOutput=null;aiEnabled=false;aiMode=false;storageError='';modal.close();if(!clear)start('normal');else render();
    },'primary')));
  }
  function header(){return h('header',{class:'app-header'},h('div',{class:'brand'},h('span',{class:'brand-icon','aria-hidden':'true'},'15',h('i')),h('div',{},h('div',{class:'brand-title'},'十五分钟职业体验'),h('div',{class:'brand-sub'},'给好奇心，一次上手的机会'))),h('div',{class:'header-actions'},tag('模拟经营体验','green'),button('场景与评分规则',showRules,'small quiet'),button('清空数据',()=>confirmReset(true),'small quiet')));}
  function footer(){return h('footer',{class:'site-foot'},h('span',{},'所有人物、商品、订单和对话均为虚构 · 发送只作用于模拟环境'),h('span',{},'十五分钟，走进一种工作的日常。'));}
  function render(){
    const focused=app.contains(document.activeElement)?document.activeElement:null;
    const focusKey=focused?.getAttribute('data-testid')||focused?.getAttribute('aria-label');
    document.body.classList.toggle('in-experience',!!state);
    app.replaceChildren(header(),state?workspace():landing());
    if(storageError)app.querySelector('main').prepend(h('div',{class:'warning',role:'status'},storageError));
    if(tab==='messages'){const list=app.querySelector('.conversation');if(list)list.scrollTop=list.scrollHeight;}
    if(focusKey){const next=[...app.querySelectorAll('[data-testid],[aria-label]')].find(node=>node.tagName===focused.tagName&&(node.getAttribute('data-testid')===focusKey||node.getAttribute('aria-label')===focusKey));next?.focus({preventScroll:true});}
  }
  function landing(){
    const tasks=[['01','核对商品信息','先查资料，再回答客户的承重问题。'],['02','处理第一笔订单','确认 8 件需求，安排交付与预留。'],['03','应对突发变化','补货延期、新订单，如何分配现货？'],['04','完成变更与复盘','修改订单，回看每一次操作的后果。']];
    return h('main',{id:'main',class:'container landing'},
      h('section',{class:'hero'},
        h('div',{class:'hero-copy'},h('div',{class:'edition'},h('span',{class:'edition-number'},'职业体验 01'),h('span',{},'一人电商经营者')),
          h('h1',{},'一家小店的日常，',h('br'),h('em',{},'等你亲手安排。')),
          h('p',{class:'hero-description'},'从一条客户消息开始，做十五分钟的小店经营者。查资料、回消息、分配现货，再为一次意外找到办法。'),
          h('div',{class:'hero-actions'},button([h('span',{},'开始体验'),icon('arrow')],()=>start('normal'),'primary',{'data-testid':'start'}),button([icon('clock'),h('span',{},'快速演示 · 约 2 分钟')],()=>start('demo'),'demo-start',{'data-testid':'demo-start'})),
          h('div',{class:'hero-facts'},h('span',{},icon('clock'),'约 15 分钟'),h('span',{},icon('file'),'4 个连续任务'),h('span',{},icon('shield'),'无需注册 · 免费体验')),
          h('div',{class:'hero-caption'},h('span',{class:'caption-line'}),h('p',{},'这里没有标准话术。你的安排，会成为接下来发生的事。'))),
        h('div',{class:'scene-board','aria-label':'栖物小店场景预览'},
          h('div',{class:'scene-heading'},h('div',{},h('span',{class:'eyebrow'},'本期体验场景'),h('h2',{},'栖物 · 一个人的小店')),tag('即将营业','green')),
          h('div',{class:'scene-product'},h('span',{class:'product-caption'},'桌面收纳盒 / 雾白'),h('span',{class:'scene-stamp','aria-hidden':'true'},icon('leaf')),h('img',{src:'product.svg',alt:'雾白桌面收纳盒，分格中放着文具与文件'})),
          h('div',{class:'scene-message'},h('span',{class:'avatar'},'甲'),h('div',{},h('div',{class:'row between'},h('b',{},'客户甲'),h('small',{},'一条待回复消息')),h('p',{},'想买 8 件，第 3 天前能收到吗？',h('br'),'另外，这个盒子能承重多少？'))),
          h('div',{class:'scene-ledger'},h('div',{},h('span',{},'可用现货'),h('strong',{},'12',h('small',{},'件'))),h('div',{},h('span',{},'第一笔需求'),h('strong',{},'8',h('small',{},'件'))),h('div',{},h('span',{},'承重资料'),h('b',{class:'pending-label'},'待核实'))))),
      h('section',{class:'experience-route','aria-labelledby':'route-title'},h('div',{class:'route-heading'},h('span',{class:'eyebrow'},'接下来的十五分钟'),h('h2',{id:'route-title'},'小店的每一步，都由你接手。'),h('p',{},'不需要经营经验，带着好奇心开始就好。')),h('ol',{class:'flow-cards'},...tasks.map((t,i)=>h('li',{class:'flow-card'},h('div',{class:'flow-top'},h('span',{class:'step'},t[0]),icon(['file','box','message','check'][i])),h('h3',{},t[1]),h('p',{},t[2]))))),
      h('div',{class:'landing-note'},icon('shield'),h('div',{},h('strong',{},'放心试，也可以重新来过。'),h('p',{},'全程使用虚构数据，结束后可回看操作证据与另一条路径。默认离线即可完成；AI 由你主动开启。本体验不能判断职业适合度，也不代表真实收益。'))),footer());
  }
  const descriptions=['商品承重尚未核实。先打开商品资料，再决定如何回复客户。','客户甲需要 8 件，第 3 天前收到。创建订单，明确预留与运输安排。','补货延迟到第 4 天，客户乙想买 6 件。现货怎么分配？','根据最新请求更新甲订单，检查预留，再发送最终回复。'];
  function workspace(){
    return h('main',{id:'main',class:'container dashboard'},h('div',{class:'page-heading'},h('div',{},h('div',{class:'eyebrow'},'职业体验 / 一人电商经营者'),h('h1',{},state.completed?'今天的经营，有迹可循。':'栖物小店 · 经营工作台'),h('p',{},state.completed?'每个结果都对应你的操作。回看取舍，再试一种可能。':'把消息里的需求，变成可以兑现的安排。')),h('div',{class:'row wrap'},tag(state.mode==='demo'?'快速演示模式':'自主体验',state.mode==='demo'?'orange':'green'),h('div',{class:'clock'},icon('clock'),time(state.time)))),state.mode==='demo'&&!state.completed?demoBar():null,
      h('div',{class:'mobile-stock','aria-label':'当前库存摘要'},h('span',{},icon('box'),'现货可用 ',h('b',{},E.free(state)),' 件'),h('span',{},'已预留 ',h('b',{},E.reserved(state)),' 件'),button('查看明细',()=>document.getElementById('inventory-panel').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'}),'link small')),
      h('div',{class:'workbench'},leftRail(),state.completed?review():center(),rightRail()),footer());
  }
  function leftRail(){return h('aside',{class:'left-rail stack','aria-label':'任务进度'},h('section',{class:'panel task-navigation'},h('div',{class:'shop-identity'},h('span',{class:'shop-mark'},icon('leaf')),h('div',{},h('b',{},'栖物小店'),h('small',{},'今日由你经营'))),h('div',{class:'panel-head'},h('h3',{},'今天的工作'),h('small',{},'四个任务，一次完整经营')),h('ol',{class:'task-list'},...E.STAGES.slice(0,4).map((title,i)=>h('li',{class:'task-item '+(state.stage>i+1?'done':state.stage===i+1?'current':''),'aria-current':state.stage===i+1?'step':'false'},h('span',{class:'task-number'},state.stage>i+1?icon('check'):String(i+1).padStart(2,'0')),h('div',{},h('div',{class:'task-title'},title),h('div',{class:'task-description'},['查找与核实 · 约 3 分钟','接单与预留 · 约 4 分钟','资源与承诺 · 约 5 分钟','变更与复盘 · 约 3 分钟'][i]))))),h('div',{class:'progress-note'},h('div',{class:'row between'},h('span',{},'体验进度'),h('b',{},Math.min(state.stage-1,4)+' / 4')),h('progress',{max:4,value:Math.min(state.stage-1,4),'aria-label':'任务进度'}))),h('section',{class:'panel event-panel'},h('div',{class:'panel-head'},h('h3',{},'已发生的事')),h('div',{class:'panel-body'},state.events.length?h('ul',{class:'event-list'},...state.events.slice(-6).map(e=>h('li',{},h('small',{},time(e)),e.title))):h('div',{class:'empty'},h('p',{},'营业开始了。第一位客户正等着你的回复。'),button('去看消息',()=>{tab='messages';render();document.querySelector('.conversation')?.scrollIntoView({block:'center'});},'link small')))),h('div',{class:'note-card'},icon('leaf'),h('strong',{},'经营手记'),state.stage===1?'承认信息还未知，也是一次负责任的回答。':state.stage===3?'到店、发货、送达。三个时间，要分别说清楚。':'好的安排，需要在订单和消息里都说清楚。'),button('重新开始',()=>confirmReset(),'small restart'));
  }
  function missionSteps(){
    const has=(type,stage=state.stage)=>state.actions.some(a=>a.type===type&&a.stage===stage);
    const replied=state.actions.some(a=>a.type==='SEND_MESSAGE'&&a.stage===state.stage&&a.payload.to===(state.stage===3?'B':'A'));
    const items=state.stage===1?[['查阅商品资料',state.product.viewed,()=>switchTab('product')],['选择处理方式',!!state.product.policy,()=>document.getElementById('task-tools').scrollIntoView({block:'center'})],['回复客户甲',replied,()=>switchTab('messages')]]:state.stage===2?[['创建甲订单',state.orders.some(o=>o.id==='A'),()=>switchTab('orders')],['检查库存预留',has('UPSERT_ORDER')||has('RESERVE'),()=>switchTab('orders')],['确认交付并回复',replied,()=>switchTab('messages')]]:state.stage===3?[['检查延期通知',true,()=>switchTab('messages')],['安排或放弃乙单',state.orders.some(o=>o.id==='B')||has('DECLINE_B'),()=>document.getElementById('task-tools').scrollIntoView({block:'center'})],['回复客户乙',replied,()=>switchTab('messages')]]:[['处理甲单变更',has('UPSERT_ORDER')||!!state.changeRequest?.resolved,()=>switchTab('orders')],['确认处理结果',!!state.changeRequest?.resolved,()=>document.getElementById('task-tools').scrollIntoView({block:'center'})],['发送最终回复',replied,()=>switchTab('messages')]];
    return h('div',{class:'mission-steps','aria-label':'当前任务操作清单'},...items.map(([text,done,fn],i)=>button([h('span',{class:'mission-index'},done?icon('check'):i+1),h('span',{},text)],fn,'mission-step '+(done?'is-done':''),{'aria-label':text+(done?'，已完成':'，待完成')})));
  }
  function switchTab(key){tab=key;if(key==='product'&&state.mode!=='demo'&&!state.product.viewed)dispatch('VIEW_PRODUCT');else render();}
  function center(){
    const tools=taskTools();tools.id='task-tools';
    return h('section',{class:'workspace panel','aria-label':'当前工作区'},h('div',{class:'task-banner'},h('div',{class:'row between'},h('span',{class:'eyebrow'},'当前任务 / 0'+state.stage),tag('第 '+state.stage+' 项，共 4 项')),h('h2',{},E.STAGES[state.stage-1]),h('p',{},descriptions[state.stage-1])),missionSteps(),h('nav',{class:'tabs','aria-label':'工作区切换'},...['messages','product','orders'].map((key,i)=>button([icon(['message','file','box'][i]),h('span',{},['消息','商品资料','订单'][i]),key==='messages'?h('span',{class:'tab-count'},state.messages.length):null],()=>switchTab(key),'tab '+(tab===key?'active':''),{'aria-pressed':tab===key,'data-testid':'tab-'+key}))),h('div',{class:'workspace-body'},tab==='messages'?messagesView():tab==='product'?productView():ordersView()),tools,h('div',{class:'workspace-footer'},h('small',{},icon('shield'),'仅模拟操作 · 进度保存在本机'),button(state.stage===4?'确认安排，查看复盘 →':'确认当前方案，继续 →',()=>{
      if(dispatch('ADVANCE')){tab='messages';target=state.stage===3?'B':'A';render();window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}
    },'primary',{'data-testid':'advance'})));
  }
  function messageNode(m){const mine=m.sender.startsWith('我'),system=m.sender==='履约系统';return h('article',{class:'message '+(mine?'mine':system?'system':'')},h('div',{class:'avatar','aria-hidden':'true'},mine?'我':m.sender==='客户甲'?'甲':m.sender==='客户乙'?'乙':m.sender==='供应商'?'供':'单'),h('div',{class:'message-content'},h('div',{class:'message-meta'},h('span',{},m.sender),h('span',{},time(m))),h('div',{class:'message-bubble'},m.text)));}
  function suggestion(){
    if(state.stage===1)return state.product.policy==='claim'?'可以承重 10 公斤，我保证没有问题。':'尺寸、雾白颜色和 PP 材质已确认；目前没有承重测试报告，无法确认承重，建议先不要放置重物。';
    const o=state.orders.find(o=>o.id===target);
    if(!o||o.status==='cancelled')return target==='B'?'目前无法满足 6 件按原时限交付，这次暂不接单，感谢理解。':'我正在核对库存和交付安排，确认后会告诉你。';
    return '已'+(state.stage===4?'更新':'安排')+'为 '+o.quantity+' 件；'+o.plan.map(p=>'第 '+p.day+' 天发 '+p.quantity+' 件，第 '+(p.day+1)+' 天送达').join('；')+'。最终承诺第 '+o.promisedDay+' 天结束前送达。'+(E.risk(state,o).length?'目前仍存在安排风险，我会与你确认。':'');
  }
  function messagesView(){
    const select=h('select',{'aria-label':'回复对象',onChange:e=>{target=e.target.value;render();}},...Object.entries({A:'客户甲',B:'客户乙',supplier:'供应商'}).filter(([key])=>key!=='B'||state.stage>=3).map(([value,text])=>h('option',{value,selected:target===value},text)));
    const area=h('textarea',{'aria-label':'回复内容',maxlength:1200,placeholder:'写下你的回复。发送前会请你确认数量、送达日和承重承诺。',onInput:e=>{drafts[target]=e.target.value;if(e.target.hasAttribute('aria-invalid'))clearActionError();}});area.value=drafts[target];
    return h('div',{},h('div',{class:'row between',},h('h3',{},'小店消息'),tag('仅模拟发送')),h('div',{class:'conversation',role:'log','aria-label':'模拟聊天记录'},...state.messages.map(messageNode)),aiOutput?h('div',{class:'ai-output'},h('strong',{},aiOutput.title),h('p',{},aiOutput.text),aiOutput.useDraft?button('放入回复框后编辑',()=>{drafts[target]=aiOutput.text;aiOutput=null;render();},'small'):null):null,h('div',{class:'composer'},h('div',{class:'composer-top'},h('div',{class:'row'},h('span',{class:'muted'},'回复给'),select),button('填入离线建议',()=>{drafts[target]=suggestion();render();},'small soft')),area,h('div',{class:'composer-foot'},h('small',{},'不会发送给真实客户或供应商'),button('检查承诺并发送',()=>prepareSend(area.value),'primary',{'data-testid':'send'}))),h('div',{class:'row wrap',},button(aiBusy?'AI 生成中…':'AI 回复建议',()=>askAI('dialogue','coach'),'small', {disabled:!aiEnabled||aiBusy}),button('AI 扮演对方',()=>askAI('dialogue',target),'small',{disabled:!aiEnabled||aiBusy}),h('small',{},'开启右侧 AI 后，点击才请求')));
  }
  function productView(){return h('article',{class:'document'},h('div',{class:'product-display'},h('img',{src:'product.svg',alt:'雾白桌面收纳盒示意图，不代表真实产品'}),h('div',{},h('div',{class:'eyebrow'},'PRODUCT / BOX-01'),h('h3',{},state.product.name),tag('虚构商品资料'))),h('div',{class:'row between'},h('h3',{},'商品资料卡'),tag('D1 · 09:00 更新','green')),h('div',{class:'fact'},h('span',{},'外部尺寸'),h('b',{},state.product.size)),h('div',{class:'fact'},h('span',{},'颜色'),h('b',{},state.product.color)),h('div',{class:'fact'},h('span',{},'材质'),h('b',{},state.product.material)),h('div',{class:'warning'},h('strong',{},'待核实：承重能力'),h('div',{},'尚无检测报告，未确认任何承重数值。经验或聊天中的保证不能变成商品事实。')),h('h3',{},'履约时间说明'),h('ul',{},h('li',{},'当前可售现货 12 件；入库后才可参与出库。'),h('li',{},'补货 10 件原定第 2 天 09:00 到店。当前承诺：第 '+state.supply.arrivalDay+' 天 09:00。'),h('li',{},'第 1、2、4 天 16:00 可发货，统一在次日 18:00 送达。'),h('li',{},'客户甲“第 3 天前”指第 2 天结束前收到；客户乙要求第 3 天结束前。')),h('p',{class:'muted'},'资料中的日期均为模拟时间。本场景不计算价格或真实经营收益。'));}
  function ordersView(){
    if(state.stage===3&&state.events.some(e=>e.id==='b-declined'))return h('div',{},h('h3',{},'模拟订单'),...state.orders.map(orderCard),h('div',{class:'warning',role:'status'},'已放弃客户乙订单；本局不再接受乙单，可在消息区说明结果。'));
    return h('div',{},h('div',{class:'row between'},h('h3',{},'模拟订单'),tag(state.orders.length+' 笔')),state.orders.length?state.orders.map(o=>orderCard(o)):h('div',{class:'empty'},h('div',{class:'empty-icon'},'▤'),'还没有订单。',h('br'),'核对资料后，为客户甲创建第一笔订单。'),state.stage>=2&&!state.orders.some(o=>o.id==='A')?button('创建客户甲订单',()=>orderDialog('A'),'primary'):null,state.stage===3&&!state.events.some(e=>e.id==='b-declined')&&!state.orders.some(o=>o.id==='B')?button('创建客户乙订单',()=>orderDialog('B'),'primary'):null);
  }
  const statusText={open:'待履约',cancelled:'已取消',delivered:'已按承诺送达',late:'已送达 · 有延迟',shortage:'部分缺货'};
  function orderCard(o){const risks=E.risk(state,o);return h('article',{class:'order-card'},h('div',{class:'row between'},h('h3',{},o.id+' · '+o.customer),tag(statusText[o.status],o.status==='shortage'||o.status==='late'?'orange':'green')),h('p',{},o.quantity+' 件 · 预留 '+o.reserved+' 件 · 已发 '+o.shipped+' 件'),h('p',{},o.plan.map(p=>'第 '+p.day+' 天发 '+p.quantity+' 件 → 第 '+(p.day+1)+' 天 18:00 送达').join(' / ')),h('p',{},'订单承诺：第 '+o.promisedDay+' 天结束前送达'),risks.length&&o.status==='open'?h('div',{class:'warning'},risks.join('；')):null,!state.completed&&o.status==='open'?h('div',{class:'order-actions'},button('修改订单',()=>orderDialog(o.id),'small'),button('预留现货',()=>dispatch('RESERVE',{id:o.id}),'small'),button('释放预留',()=>dispatch('RELEASE',{id:o.id}),'small'),button('取消订单',()=>openDialog('取消 '+o.id+' 订单',note('取消后自动释放此单预留。历史承诺仍会在复盘中保留。'),h('div',{class:'dialog-actions'},button('保留订单',()=>modal.close()),button('确认取消',()=>{if(dispatch('CANCEL_ORDER',{id:o.id}))modal.close();},'danger'))),'small danger')):null);}
  function taskTools(){
    if(state.stage===1)return h('div',{class:'task-tools'},h('p',{},'先打开商品资料，再选择处理方式。建议可编辑。'),h('div',{class:'choice-list'},...Object.entries({verify:'向供应商核实，明确仍待检测',uncertain:'告知承重未知，保留不确定性',claim:'直接作出承重保证（未经核实，有风险）'}).map(([policy,text])=>button([h('span',{class:'radio','aria-hidden':'true'}),h('span',{},text)],()=>{if(policy==='verify'&&state.product.verification==='未询问')askSupplier();else dispatch('SET_POLICY',{policy});},'choice '+(state.product.policy===policy?'selected':''),{'aria-pressed':state.product.policy===policy}))),button('向供应商提问',askSupplier,'small link'));
    if(state.stage===2)return h('div',{class:'task-tools'},h('p',{},'客户甲：8 件 · 第 2 天结束前收到。预留只占用现货，不代表已发货。'),button(state.orders.some(o=>o.id==='A')?'查看 / 修改客户甲订单':'创建客户甲订单',()=>orderDialog('A'),'soft'));
    if(state.stage===3&&state.events.some(e=>e.id==='b-declined'))return h('div',{class:'task-tools'},h('p',{role:'status'},'本局已放弃客户乙订单，不能再创建乙单。请向客户乙说明未接单结果，再继续处理甲的变更。'));
    if(state.stage===3)return h('div',{class:'task-tools'},h('p',{},'客户乙要 6 件；现在可用 '+E.free(state)+' 件。选择方案后仍可修改。'),h('div',{class:'preset-row'},...Object.entries({split:'拆分交付',delay:'协商延期',reduce:'减少数量'}).map(([key,text])=>button(text,()=>orderDialog('B',key),'small soft')),button('放弃接单',()=>{if(dispatch('DECLINE_B')){drafts.B='目前无法满足 6 件按原时限交付，这次暂不接单，感谢理解。';target='B';render();}},'small')));
    const r=state.changeRequest;
    return h('div',{class:'task-tools'},h('p',{},'甲的新请求：'+r.quantity+' 件，仍需第 2 天结束前收到。先更新订单，再确认结果并回复。'),h('div',{class:'row wrap'},button('修改甲订单',()=>orderDialog('A'),'soft'),button(r.resolved?'✓ 已确认变更处理':'确认变更处理',changeDialog,'small')));
  }
  function askSupplier(){
    const area=h('textarea',{'aria-label':'供应商问题',maxlength:1000});area.value='请问这款收纳盒有承重检测报告吗？请区分实测数据与经验估计。';
    openDialog('向供应商核实',note('模拟供应商将按固定场景回复，不调用模型。'),area,h('div',{class:'dialog-actions'},button('发送模拟问题',()=>{
      if(dispatch('ASK_SUPPLIER',{text:area.value})){dispatch('SET_POLICY',{policy:'verify'});modal.close();tab='messages';render();}
    },'primary')));
  }
  function orderDialog(id,preset){
    const existing=state.orders.find(o=>o.id===id);
    if(existing?.status==='cancelled'){toast('此订单已取消，可以继续处理剩余订单或重新体验。');return;}
    const available=existing?existing.reserved+E.free(state):E.free(state);
    let quantity=existing?.quantity||(id==='A'?8:6),day=existing?.plan[0].day||1,promised=existing?.promisedDay||(id==='A'?2:3),first=quantity,second=0,secondDay=4;
    if(existing?.plan.length===2){first=existing.plan[0].quantity;second=existing.plan[1].quantity;secondDay=existing.plan[1].day;}
    if(preset==='split'){first=Math.min(6,available);second=6-first;quantity=6;day=first?1:4;promised=5;if(!first){first=6;second=0;}}
    if(preset==='delay'){quantity=6;first=6;second=0;day=4;promised=5;}
    if(preset==='reduce'){quantity=Math.max(1,Math.min(6,available));first=quantity;second=0;day=1;promised=2;}
    const qty=h('input',{type:'number',min:1,max:30,value:quantity,required:true,'aria-label':'订单数量'});
    const due=h('select',{'aria-label':'承诺送达日'},...[2,3,4,5].map(d=>h('option',{value:d,selected:promised===d},'第 '+d+' 天结束前')));
    const q1=h('input',{type:'number',min:1,max:30,value:first,'aria-label':'第一批数量'}),q2=h('input',{type:'number',min:0,max:30,value:second,'aria-label':'第二批数量'});
    const selectDay=(d,label)=>h('select',{'aria-label':label},...[1,2,4].map(x=>h('option',{value:x,selected:d===x},'第 '+x+' 天发 → 第 '+(x+1)+' 天达')));
    const d1=selectDay(day,'第一批发货日'),d2=selectDay(secondDay,'第二批发货日');
    const res=h('input',{type:'checkbox',checked:true,'aria-label':'保存时预留可用现货'}),error=h('p',{id:'order-plan-error',class:'error',role:'alert'}),preview=h('div',{class:'warning'});
    [qty,q1,q2].forEach(input=>input.addEventListener('input',()=>{error.textContent='';[qty,q1,q2].forEach(field=>{field.removeAttribute('aria-invalid');field.removeAttribute('aria-describedby');});}));
    const showPreview=()=>{const n=+q1.value+(+q2.value||0);preview.textContent='当前此单可分配现货 '+available+' 件；计划共 '+n+' 件。'+(n>available?'存在 '+(n-available)+' 件现货缺口。':'')+((+d1.value+1>+due.value||(+q2.value>0&&+d2.value+1>+due.value))?'计划晚于所填送达承诺。':'')+'补货第 '+state.supply.arrivalDay+' 天才入库。';};
    [qty,due,q1,q2,d1,d2].forEach(x=>x.addEventListener('input',showPreview));
    qty.addEventListener('input',()=>{if(+q2.value===0)q1.value=qty.value;showPreview();});
    const form=h('form',{onSubmit:e=>{e.preventDefault();const plan=[{quantity:+q1.value,day:+d1.value}];if(+q2.value>0)plan.push({quantity:+q2.value,day:+d2.value});
      if(plan.reduce((n,p)=>n+p.quantity,0)!==+qty.value){error.textContent='两批数量相加必须等于订单数量。';[qty,q1,q2].forEach(field=>{field.setAttribute('aria-invalid','true');field.setAttribute('aria-describedby','order-plan-error');});q1.focus();return;}
      if(dispatch('UPSERT_ORDER',{id,quantity:+qty.value,promisedDay:+due.value,reserve:res.checked,plan})){modal.close();tab='orders';render();}
    }},h('div',{class:'form-grid'},h('label',{class:'input-label'},'订单数量（件）',qty),h('label',{class:'input-label'},'对客户承诺的送达日',due)),h('h3',{},'交付安排'),h('div',{class:'plan-row'},h('label',{class:'input-label'},'第一批数量',q1),h('label',{class:'input-label'},'第一批发货日',d1)),h('div',{class:'plan-row'},h('label',{class:'input-label'},'第二批数量（0 表示不拆分）',q2),h('label',{class:'input-label'},'第二批发货日',d2)),h('p',{class:'form-info'},'时间均为模拟时间；16:00 发货，次日 18:00 送达。'),h('label',{class:'check-label'},res,'保存时预留当前可用现货（不足部分不会虚增库存）'),preview,error,h('div',{class:'dialog-actions'},button('返回',()=>modal.close()),h('button',{type:'submit',class:'primary','data-testid':'save-order'},'保存模拟订单')));
    openDialog((existing?'修改':'创建')+'订单 · 客户'+(id==='A'?'甲':'乙'),note(id==='A'?'原始需求 8 件，第 3 天前收到。变更阶段请以最新消息为准。':'原始需求 6 件，第 3 天结束前收到。减量、延期方案需要在回复中说明。'),form);showPreview();
  }
  function changeDialog(){
    const reason=h('textarea',{'aria-label':'协商原因',placeholder:'说明为什么不能按新请求安排，以及你可提供的方案。',maxlength:400});
    openDialog('确认甲订单变更处理',note('接受请求时，先把甲订单数量更新为 '+state.changeRequest.quantity+' 件。若无法接受，记录协商原因并保留当前订单方案。'),reason,h('div',{class:'dialog-actions'},button('协商保留当前方案',()=>{if(dispatch('CONFIRM_CHANGE',{accepted:false,reason:reason.value}))modal.close();}),button('已更新订单，接受变更',()=>{if(dispatch('CONFIRM_CHANGE',{accepted:true}))modal.close();},'primary')));
  }
  function prepareSend(text){
    if(!text.trim()){showActionError('先写下要发送的回复。',document.querySelector('textarea[aria-label="回复内容"]'));return;}
    if(text.length>1200){showActionError('回复请保持在 1200 字以内。',document.querySelector('textarea[aria-label="回复内容"]'));return;}
    const to=target,ext=E.extraction(text);
    const quantity=h('input',{type:'number',min:1,max:30,value:ext.quantity??'','aria-label':'确认承诺数量',placeholder:'空白 = 无新增数量承诺'});
    const delivery=h('select',{'aria-label':'确认承诺送达日'},h('option',{value:'',selected:ext.deliveryDay===null},'无新增送达承诺'),...[2,3,4,5].map(d=>h('option',{value:d,selected:ext.deliveryDay===d},'第 '+d+' 天结束前')));
    const load=h('input',{type:'checkbox',checked:ext.loadClaim,'aria-label':'包含未经核实的承重保证'});
    const pending=h('p',{class:'warning'},ext.pending.join(' ')||'提取只是初步建议。请核对历史描述、条件句与真实新承诺；不要将发货日填写成送达日。');
    const aiButton=button('用 AI 重新提取（主动请求）',async()=>{
      aiButton.disabled=true;const result=await requestAI('extract',to,text);aiButton.disabled=false;
      if(!result||!modal.open)return;quantity.value=result.quantity??'';delivery.value=result.deliveryDay??'';load.checked=result.loadClaim;pending.textContent=result.pending.join(' ')||'AI 已提取，请人工核对后确认。';
    },'small',{disabled:!aiEnabled||aiBusy});
    const form=h('form',{onSubmit:e=>{e.preventDefault();if(dispatch('SEND_MESSAGE',{to,text,quantity:quantity.value===''?null:+quantity.value,deliveryDay:delivery.value===''?null:+delivery.value,loadClaim:load.checked,confirmed:true})){drafts[to]='';modal.close();tab='messages';render();}}},h('div',{class:'form-grid'},h('label',{class:'input-label'},'新数量承诺（件，可留空）',quantity),h('label',{class:'input-label'},'新送达承诺',delivery)),h('label',{class:'check-label'},load,'回复包含未经核实的承重保证（会记录风险）'),pending,aiButton,h('div',{class:'dialog-actions'},button('返回编辑',()=>modal.close()),h('button',{type:'submit',class:'primary','data-testid':'confirm-send'},'确认提取结果并模拟发送')));
    openDialog('发送前，核对你的承诺',note('以下内容只发给模拟'+{A:'客户甲',B:'客户乙',supplier:'供应商'}[to]+'。自由文本不会直接修改订单；承诺单独记录。'),h('div',{class:'confirm-text'},text),form);
  }
  function rightRail(){
    const aiCheck=h('input',{type:'checkbox',checked:aiEnabled,onChange:e=>{aiEnabled=e.target.checked;render();},'aria-label':'开启可选AI'});
    const endpoint=h('input',{type:'url',value:aiBase,'aria-label':'本机后端地址',onChange:e=>{try{const url=new URL(e.target.value);if(!['localhost','127.0.0.1'].includes(url.hostname)||url.protocol!=='http:')throw Error();aiBase=url.origin;toast('本机后端地址已更新');}catch(_){toast('请输入 http://127.0.0.1:端口 或 http://localhost:端口');e.target.value=aiBase;}}});
    const capacity=Math.max(12,state.inventory.physical),units=Array.from({length:capacity},(_,i)=>h('i',{class:i<E.reserved(state)?'unit reserved':i<state.inventory.physical?'unit available':'unit absent'}));
    return h('aside',{class:'right-rail stack','aria-label':'库存与事实'},
      h('section',{class:'panel inventory-panel',id:'inventory-panel'},h('div',{class:'panel-body'},h('div',{class:'row between'},h('h3',{},icon('box'),'库存总览'),tag('实时','green')),
        h('div',{class:'inventory-grid','aria-live':'polite'},...[[E.free(state),'可用现货','free'],[E.reserved(state),'已预留','reserved'],[state.inventory.physical,'实物总量','physical']].map(([v,l,id])=>h('div',{class:'inventory-stat'},h('strong',{'data-testid':'inventory-'+id},v),h('small',{},l)))),
        h('div',{class:'stock-units','aria-hidden':'true'},...units),h('div',{class:'stock-legend'},h('span',{},h('i',{class:'legend-dot available'}),'可用'),h('span',{},h('i',{class:'legend-dot reserved'}),'预留'),h('span',{},'每格 1 件')),
        h('div',{class:'supply-line'},h('div',{class:'supply-label'},'补货安排 · 10 件'),h('div',{class:'supply-date'},state.supply.arrivalDay!==2?h('s',{},'原定第 2 天'):null,h('b',{},'第 '+state.supply.arrivalDay+' 天 09:00 入库')),h('small',{},state.supply.arrived?'已实际入库':'到店承诺，不等于客户送达')))),
      h('section',{class:'panel'},h('div',{class:'panel-head'},h('h3',{},'订单快照'),tag(state.orders.length+' 笔')),h('div',{class:'panel-body'},state.orders.length?state.orders.map(o=>h('div',{class:'mini-order'},h('div',{class:'row between'},h('b',{},o.id+' · '+o.customer),tag(statusText[o.status],o.status==='shortage'||o.status==='late'?'orange':'')),h('div',{class:'muted'},o.quantity+' 件 / 预留 '+o.reserved+' / 已发 '+o.shipped))):h('div',{class:'empty'},icon('file'),h('p',{},'还没有订单'),h('small',{},'完成信息核对后，创建第一笔订单。'),button('查看订单工作区',()=>switchTab('orders'),'small link')))),
      h('section',{class:'panel'},h('div',{class:'panel-head'},h('h3',{},'事实备忘')),h('div',{class:'panel-body'},h('div',{class:'fact'},h('span',{},'尺寸 / 颜色 / 材质'),tag('已确认','green')),h('div',{class:'fact'},h('span',{},'运输时效'),h('b',{},'发货后 1 个模拟日')),h('div',{class:'unknown'},h('strong',{},'承重尚未核实'),h('div',{},state.product.verification),h('small',{},'没有可引用的承重数值。')))),
      h('section',{class:'panel ai-panel'},h('div',{class:'panel-body ai-setting'},h('div',{class:'row between'},h('h3',{},'对话助手'),tag(aiMode?'AI 已连接 · 手动请求':'离线体验模式',aiMode?'green':'')),h('label',{class:'ai-toggle'},h('span',{},'开启可选 AI'),aiCheck),h('p',{id:'ai-usage',role:'status','aria-live':'polite'},usageText()),h('p',{class:'muted'},'离线已包含完整体验。开启后，点击 AI 按钮才调用模型，可能消耗你的 API 额度。'),h('details',{},h('summary',{},'本机后端地址'),endpoint,h('p',{},'密钥与模型名称仅在后端 .env 中设置；需设置 AI_ENABLED=true 才允许调用。')))));
  }
  function demoBar(){
    const n=state.actions.length,labels=['打开资料，确认承重未知','向供应商询问检测报告','保留不确定性，选择核实策略','明确回复客户甲：承重无法确认','完成核实，进入第一笔订单','为甲创建8件订单并预留','向甲确认数量与送达时间','触发补货延期和客户乙需求','与乙协商减为4件并预留','向乙解释减量交付方案','触发甲订单变更，观察剩余库存','把甲改为6件，自动释放2件预留','确认甲的变更请求','向甲回复新的数量和时间','执行真实库存约束，生成复盘'];
    return h('section',{class:'demo-bar','aria-label':'快速演示引导'},h('div',{},h('h3',{},'快速演示 · '+(n+1)+' / 15'),h('p',{},labels[n]+'。逐步点击，约两分钟看完完整流程。')),h('div',{class:'row'},button('演示下一步 →',()=>{
      const action=E.demoActions()[n];if(action&&dispatch(action.type,action.payload,true)){tab=action.type==='VIEW_PRODUCT'?'product':action.type==='UPSERT_ORDER'?'orders':'messages';target=state.stage===3?'B':'A';render();}
    },'primary',{'data-testid':'demo-next'}),button('自主体验',()=>confirmReset(),'small')));
  }
  function validAI(result,role,ids){
    if(!result||typeof result!=='object'||Array.isArray(result))return false;
    const keys=['role','text','quantity','deliveryDay','loadClaim','pending','evidence'];
    return Object.keys(result).length===keys.length&&keys.every(k=>Object.hasOwn(result,k))&&result.role===role&&typeof result.text==='string'&&result.text.length>0&&result.text.length<=1200&&(result.quantity===null||Number.isInteger(result.quantity)&&result.quantity>=1&&result.quantity<=30)&&(result.deliveryDay===null||Number.isInteger(result.deliveryDay)&&result.deliveryDay>=2&&result.deliveryDay<=5)&&typeof result.loadClaim==='boolean'&&Array.isArray(result.pending)&&result.pending.length<=4&&result.pending.every(x=>typeof x==='string'&&x.length<=160)&&Array.isArray(result.evidence)&&result.evidence.length<=12&&result.evidence.every(x=>Number.isInteger(x)&&ids.includes(x));
  }
  async function requestAI(kind,role,text=''){
    if(!aiEnabled||aiBusy){toast('请先开启右侧可选 AI，或等待当前请求结束。');return null;}
    aiBusy=true;
    let usageRecorded=false;
    const run=experienceId,ids=state.actions.map(a=>a.seq),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),65000);aiController=controller;
    const context={stage:state.stage,evidence_ids:ids,snapshot:JSON.stringify({product:state.product,inventory:state.inventory,reserved:E.reserved(state),supply:state.supply,orders:state.orders,promises:state.promises.slice(-12),events:state.events,messages:state.messages.slice(-6).map(m=>({...m,text:m.text.slice(0,300)})),actions:state.actions.slice(-40).map(a=>({seq:a.seq,label:a.label})),score:kind==='review'?E.score(state):undefined})};
    try{
      const response=await fetch(aiBase+'/api/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,role,text,context}),signal:controller.signal});
      if(!response.ok)throw Error('接口不可用');const data=await response.json();
      if(run===experienceId&&(data.mode==='ai'||['timeout','network_error','upstream_http_error','invalid_response'].includes(data.reason))){rememberUsage(data.usage);usageRecorded=true;}
      if(data.mode==='offline'&&['disabled','not_configured'].includes(data.reason))usageRecorded=true;
      if(data.mode!=='ai'||!validAI(data.result,role,ids))throw Error('配置缺失或返回结果无效');
      if(run!==experienceId)return null;aiMode=true;return data.result;
    }catch(_){if(run===experienceId){if(!usageRecorded&&state){rememberUsage(null);}aiMode=false;toast('离线体验模式：AI 暂不可用，已切换到完整离线建议。不会自动重试。');}return null;}
    finally{clearTimeout(timer);if(aiController===controller){aiController=null;aiBusy=false;}}
  }
  async function askAI(kind,role){
    const run=experienceId,seq=state.actions.length;const pending=requestAI(kind,role,drafts[target]||'');render();const result=await pending;
    if(!state||run!==experienceId)return;
    if(state.actions.length!==seq){toast('业务状态已更新，请按最新状态重新主动请求。');render();return;}
    aiOutput={title:result?'AI 情境草稿 · 不修改事实、订单或评分':'离线建议 · 可继续完整体验',text:result?result.text:kind==='review'?'规则复盘已经生成。核对资料、给现货留出位置、把送达日期写清，能让后续安排更稳妥。请结合下方操作证据逐项查看。':role==='coach'?suggestion():'当前数量、入库时间和交付安排请以工作台记录为准；承重仍未核实。',useDraft:kind==='dialogue'&&role==='coach'};render();
  }
  function review(){
    const scores=E.score(state),alt=E.alternative(state),decisions=[{title:'信息：如何面对未知承重',types:['VIEW_PRODUCT','ASK_SUPPLIER','SET_POLICY']},{title:'资源：现货与新订单如何安排',types:['UPSERT_ORDER','RESERVE','RELEASE','DECLINE_B']},{title:'承诺：变更后是否完成闭环',types:['CONFIRM_CHANGE','SEND_MESSAGE']}];
    const controls=h('div',{class:'row wrap'},button('导出操作记录',exportRecord,'small'),button(aiBusy?'AI 解释中…':'AI 解释本次复盘',()=>askAI('review','coach'),'small',{disabled:!aiEnabled||aiBusy}));
    return h('section',{class:'panel workspace','aria-label':'经营复盘'},h('div',{class:'review-header'},h('div',{class:'row between'},h('div',{},h('div',{class:'eyebrow'},'YOUR DAY, REVIEWED'),h('h2',{},'一次经营，四个观察角度'),note('公开固定规则 · 每项 5 分 · 共 20 项')),h('div',{class:'review-score','data-testid':'score'},scores.total,h('small',{},' / 100'))),h('div',{class:'score-grid'},...scores.categories.map(c=>h('div',{class:'score-tile'},h('small',{},c.name),h('b',{},c.points),h('small',{},'/ 25'))))),h('div',{class:'review-body'},controls,aiOutput?h('div',{class:'ai-output'},h('b',{},aiOutput.title),h('p',{},aiOutput.text)):null,h('section',{class:'review-section'},h('h3',{},'本次经营结果'),...state.orders.map(orderCard),h('div',{class:'warning'},h('strong',{},'待解决事项'),h('ul',{},...E.pending(state).map(x=>h('li',{},x)))),h('p',{class:'form-info'},'第 5 天结束：实物 '+state.inventory.physical+' 件，预留 '+E.reserved(state)+' 件，可用 '+E.free(state)+' 件。补货只入库一次。')),h('section',{class:'review-section'},h('h3',{},'三个关键决策与证据'),...decisions.map((d,i)=>{
      const list=state.actions.filter(a=>d.types.includes(a.type)&&(i!==2||a.stage===4));
      return h('div',{class:'decision'},h('h4',{},d.title),h('p',{},list.length?list.slice(-3).map(a=>a.label).join('；'):'本次没有相应操作。'),h('p',{class:'evidence-text'},'证据：'+(list.map(a=>'#'+a.seq).join('、')||'无')));
    })),h('section',{class:'review-section'},h('h3',{},'逐项反馈 · 让每一分可以核查'),h('details',{},h('summary',{},'展开全部 20 项固定规则和操作证据'),scoreTable(scores))),h('section',{class:'review-section'},h('h3',{},'另一条路径，也用同样的规则算一遍'),h('div',{class:'decision'},h('p',{},alt.description),h('p',{},alternativeResult(alt)),button('查看替代路径的完整操作',()=>showReplay(alt.state),'small'))),h('section',{class:'review-section'},h('div',{class:'row between'},h('h3',{},'用户操作时间线'),button('逐步回放',()=>showReplay(state),'small')),h('ol',{class:'timeline'},...state.actions.map(a=>h('li',{},h('strong',{},'#'+a.seq+' · '+a.time.hour+':00'),h('div',{},a.label,evidenceDetail(a)))))),h('div',{class:'review-section warning'},'这是一段简化的职业体验，不能用于判断个人职业适合度，也不代表真实经营收益。分数只反映本场景中可追溯的操作规则。'),h('div',{class:'dialog-actions'},button('重新体验，试试另一种安排',()=>confirmReset(),'primary'))));
  }
  function alternativeResult(alt){return '模拟结果：'+alt.state.orders.map(o=>o.customer+' '+o.quantity+' 件，'+o.shipments.map(p=>'第 '+p.shipDay+' 天发、第 '+p.arrivalDay+' 天达').join('、')).join('；')+'。第 4 天补货 10 件后，最终实物 '+alt.state.inventory.physical+' 件、预留 '+E.reserved(alt.state)+' 件。承重仍未知。规则得分 '+alt.score.total+' / 100。';}
  function evidenceDetail(a){
    const p=a.payload;
    if(a.type==='SEND_MESSAGE')return h('details',{},h('summary',{},'查看回复与承诺'),h('div',{class:'confirm-text'},p.text),h('p',{},'确认数量：'+(p.quantity===null?'未新增':p.quantity+' 件')+'；确认送达：'+(p.deliveryDay===null?'未新增':'第 '+p.deliveryDay+' 天结束前')+'；未经核实的承重保证：'+(p.loadClaim?'是（风险）':'否')+'。'));
    if(a.type==='ASK_SUPPLIER')return h('details',{},h('summary',{},'查看提问原文'),h('div',{class:'confirm-text'},p.text));
    if(a.type==='UPSERT_ORDER')return h('details',{},h('summary',{},'查看交付安排'),h('p',{},p.plan.map(x=>'第 '+x.day+' 天发 '+x.quantity+' 件 → 第 '+(x.day+1)+' 天 18:00 送达').join('；')+'。本次保存'+(p.reserve?'选择预留可用现货。':'未新增预留。')));
    return null;
  }
  function scoreTable(scores,publicOnly=false){return h('div',{class:'table-scroll'},h('table',{},h('thead',{},h('tr',{},...(publicOnly?['维度 / 规则','固定分值','核查方式','判定说明']:['维度 / 规则','分数','证据','具体反馈']).map(x=>h('th',{},x)))),h('tbody',{},...scores.lines.map(l=>h('tr',{},h('td',{},l.category+' · '+l.rule),h('td',{},publicOnly?'满足 5 分，否则 0 分':l.points+' / 5'),h('td',{},publicOnly?'操作记录与最终履约':l.evidence.length?l.evidence.map(n=>'#'+n).join('、'):'无相应操作 / 全记录检查'),h('td',{},l.feedback))))));}
  function showReplay(source){
    const slider=h('input',{type:'range',min:0,max:source.actions.length,value:source.actions.length,'aria-label':'回放操作序号'}),out=h('div'),caption=h('p');
    const update=()=>{const n=+slider.value,s=E.replay(source.actions.slice(0,n),source.mode);caption.textContent='操作 '+n+' / '+source.actions.length+' · '+(n?source.actions[n-1].label:'营业初始状态');out.replaceChildren(h('div',{class:'warning'},'阶段：'+E.STAGES[s.stage-1]+'；实物 '+s.inventory.physical+'，预留 '+E.reserved(s)+'，可用 '+E.free(s)),...s.orders.map(o=>h('p',{},o.id+' 单 '+o.quantity+' 件 / 预留 '+o.reserved+' / 发出 '+o.shipped)),h('p',{},'最近消息：'+s.messages.at(-1).text));};
    slider.addEventListener('input',update);
    openDialog('操作回放 · 只读',note('每一帧都从初始状态和操作前缀重算。不会修改当前存档。'),h('div',{class:'replay-control'},button('上一步',()=>{slider.value=Math.max(0,+slider.value-1);update();},'small'),slider,button('下一步',()=>{slider.value=Math.min(source.actions.length,+slider.value+1);update();},'small')),caption,out);update();
  }
  function exportRecord(){
    const blob=new Blob([JSON.stringify({scenario:'十五分钟职业体验 / v1',state,score:E.score(state)},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=h('a',{href:url,download:'栖物小店-操作复盘.json'});document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function showRules(){
    const rules=h('div',{class:'document'},h('h3',{},'时间、库存与事件'),h('ul',{},h('li',{},'所有决策都发生在第 1 天 09:00–14:00；任务推进时间，无强制等待。'),h('li',{},'初始实物 12 件，补货 10 件原定第 2 天 09:00，第三任务通知改为第 4 天 09:00 入库。'),h('li',{},'第 1、2、4 天 16:00 可发货，次日 18:00 送达。第 3 天前 = 第 2 天结束前。'),h('li',{},'预留只占现货，不扣实物。发货先用本单预留，再用未预留现货，绝不挪用他单预留。'),h('li',{},'同日按甲单、乙单顺序执行；缺货批次不会自动改期，留下待解决事项。'),h('li',{},'取消或减量释放预留。历史承诺保留；消息不会自动修改订单。'),h('li',{},'如果乙已预留且剩余可用少于 2 件，甲要求减至 6 件；否则甲要求增至 10 件。均仍要求第 2 天结束前收到。')),h('h3',{},'公开评分规则'),h('p',{},'四个维度各 25 分；每维度 5 项，每项满足得 5 分，否则 0 分。系统不按语言风格、拒单与否或收益评分。所有项均可在复盘中查看对应操作序号；否定规则检查完整记录。'),scoreTable(E.score(state||E.initial()),true),h('h3',{},'AI、隐私与离线'),h('p',{},'AI 默认关闭，只在点击对应按钮时请求一次，无自动重试。开启后请求会包含最近模拟对话和业务摘要，由所配模型服务处理。不要输入真实客户或敏感资料。API 密钥仅在本机后端环境变量中。'),h('p',{},'离线场景包含全部任务和复盘。本机进度保存在浏览器，可用“清空数据”删除。所有动态内容均以纯文本展示。'));
    openDialog('场景与评分规则 · 版本 1',rules,h('div',{class:'dialog-actions'},button('明白了',()=>modal.close(),'primary')));
  }
  render();
})();
