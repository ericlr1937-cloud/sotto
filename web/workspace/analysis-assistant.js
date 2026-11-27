import {language, t} from './locale.js';
import {modelFetch} from '../pairing.js';
import {rememberModelProviders, remoteModelProvider, remoteModelErrors, showTextModels, textModelLabel} from './text-models.js';

const errorMessages = {
  pairing_required:t('请先在「语音设备 → 我的」配对此 Mac。','Pair with the Mac in Devices → Me first.'),
  empty_source:t('选中的资料没有内容。','The selected source is empty.'),
  invalid_source:t('请选择一份表格或笔记。','Select a table or note.'),
  invalid_rows:t('请填完整每行的名称和数值。','Complete each row’s name and value.'),
  source_too_large:t('每次可分析 120 行表格数据或 4,000 字以内的笔记。','Choose up to 120 table rows or a note of up to 4,000 characters.'),
  invalid_instruction:t('问题最多可输入 240 个字。','Use at most 240 characters for your question.'),
  model_unavailable:t('所选模型不可用，请切换模型。','The selected model is unavailable. Switch models.'),
  ollama_unavailable:t('无法连接本机 Ollama。','Couldn’t connect to local Ollama.'),
  analysis_busy:t('本机模型正在处理另一项任务，请稍后重试。','The local model is running another task. Try again shortly.'),
  analysis_timeout:t('本机模型响应超时，请重试或切换模型。','The local model timed out. Retry or switch models.'),
  analysis_failed:t('分析未完成，请重试。','Analysis didn’t finish. Try again.'),
  unauthorized:t('请先与 Mac 配对，再使用模型。','Pair with the Mac first to use AI models.'),
  ...remoteModelErrors,
};

async function responseData(response) {
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data) {
    const code=Object.hasOwn(errorMessages,data?.error)?data.error:response.status===403?'unauthorized':'analysis_failed';
    throw new Error(errorMessages[code]);
  }
  return data;
}

export function mountAnalysisAssistant(host, {getDraft, notes, charts, onApply, renderPreview, startWithAI}) {
  host.innerHTML=`<summary class="ae-ai-summary"><span class="ae-ai-icon" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 2c.6 4.6 3.4 7.4 8 8-4.6.6-7.4 3.4-8 8-.6-4.6-3.4-7.4-8-8 4.6-.6 7.4-3.4 8-8Z"/></svg></span><strong>${t('AI 辅助分析','Analyze with AI')}</strong><svg class="ae-ai-chevron" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></summary>
    <div class="ae-ai-panel">
      <div class="ae-ai-fields"><label><span id="ae-ai-source-label">${t('资料来源','Source')}</span><select data-ai-source aria-labelledby="ae-ai-source-label"></select></label><label><span id="ae-ai-model-label">${t('分析模型','Analysis model')}</span><select data-ai-model aria-labelledby="ae-ai-model-label" aria-describedby="ae-ai-status" disabled></select></label></div>
      <label class="ae-ai-question"><span>${t('想了解什么？','What would you like to know?')}</span><input data-ai-question data-orb-input maxlength="240" autocomplete="off" placeholder="${t('例如：主要的变化是什么？（选填）','Example: What changed most? (optional)')}"></label>
      <p class="ae-ai-hint" id="ae-ai-cloud-source" hidden></p>
      <div class="ae-ai-actions"><button type="button" data-ai-run disabled>${t('分析所选资料','Analyze source')}</button><button type="button" data-ai-stop hidden>${t('停止等待','Stop waiting')}</button><button type="button" data-ai-refresh hidden>${t('重试读取模型','Retry loading models')}</button></div>
      <p class="ae-ai-status" id="ae-ai-status" role="status" aria-live="polite"></p>
      <div class="ae-ai-result" hidden></div>
    </div>`;
  const source=host.querySelector('[data-ai-source]'),model=host.querySelector('[data-ai-model]');
  const question=host.querySelector('[data-ai-question]'), status=host.querySelector('.ae-ai-status');
  const cloudNotice=host.querySelector('#ae-ai-cloud-source');
  const run=host.querySelector('[data-ai-run]'),stop=host.querySelector('[data-ai-stop]');
  const refresh=host.querySelector('[data-ai-refresh]');
  const result=host.querySelector('.ae-ai-result');
  const remote=new AbortController();
  let request=null,loadingModels=false,modelsAvailable=false;
  const sources=new Map();
  source.add(new Option(t('当前编辑中的表格','Table in this editor'),'draft'));
  function addSources(label, kind, records, convert) {
    if(!records.length)return;
    const group=document.createElement('optgroup');
    group.label=label;
    records.forEach((record,i)=>{
      const id=kind+':'+i;
      const example=Boolean(record.sample||record.source?.example);
      sources.set(id,{kind,id:record.id,title:record.title,example,...convert(record)});
      group.append(new Option((example?t('示例 · ','Sample · '):'')+record.title,id));
    });
    source.append(group);
  }
  addSources(t('数据表','Data tables'),'table',charts,chart=>({rows:chart.rows}));
  addSources(t('工作笔记','Workspace notes'),'note',notes,note=>({text:note.body}));
  model.add(new Option(t('正在读取…','Loading…'),''));

  function announce(message='',isError=false) {
    status.textContent=message;
    status.classList.toggle('is-error',isError);
  }
  function controls() {
    const provider=remoteModelProvider(model.value);
    run.disabled=!model.value||!!request;
    stop.hidden=!request;
    model.disabled=loadingModels||!modelsAvailable;
    cloudNotice.hidden=!provider;
    if(provider){
      cloudNotice.textContent=sources.get(source.value)?.kind==='note'
        ?t(`使用 ${provider} 在云端分析笔记标题、正文和问题，以及从笔记提取的数据和本机计算的统计结果。`,`${provider} processes the note’s title and text, your question, any extracted values, and locally calculated statistics in the cloud.`)
        :t(`使用 ${provider} 在云端分析表格标题、数据、本机计算的统计结果和问题。`,`${provider} processes the table’s title and data, your question, and locally calculated statistics in the cloud.`);
      model.setAttribute('aria-describedby','ae-ai-status ae-ai-cloud-source');
      run.setAttribute('aria-describedby','ae-ai-cloud-source');
    }else{
      model.setAttribute('aria-describedby','ae-ai-status');
      run.removeAttribute('aria-describedby');
    }
  }
  function cancel(message='') {
    request?.abort();
    request=null;
    announce(message);
    controls();
  }
  function clearResult() {
    cancel();
    result.hidden=true;
    result.replaceChildren();
  }
  async function loadModels() {
    if(loadingModels||modelsAvailable||remote.signal.aborted)return;
    loadingModels=true;
    refresh.hidden=true;
    announce(t('正在读取分析模型…','Checking analysis models…'));
    try {
      const data=await responseData(await modelFetch('/api/analysis/models',{signal:remote.signal}));
      rememberModelProviders(data);
      const models=data.models?.filter(item=>typeof item==='string')??[];
      if(!models.length) {
        model.replaceChildren(new Option(t('无可用模型','No models available'),''));
        announce(errorMessages[data.available===false?'ollama_unavailable':'model_unavailable'],true);
        return;
      }
      showTextModels(model,models);
      modelsAvailable=true;
      announce();
    } catch(error) {
      if(remote.signal.aborted)return;
      model.replaceChildren(new Option(t('无可用模型','No models available'),''));
      announce(error instanceof TypeError?errorMessages.analysis_failed:error.message,true);
    } finally {
      loadingModels=false;
      refresh.hidden=modelsAvailable;
      controls();
    }
  }
  function append(parent, tag, text, className) {
    const node=document.createElement(tag);
    if(className)node.className=className;
    node.textContent=text;
    parent.append(node);
    return node;
  }
  function showResult(data) {
    const selected=data.source;
    if(!selected||!Array.isArray(selected.rows)||typeof data.summary!=='string'||!Array.isArray(data.suggestions)){
      throw new Error(errorMessages.invalid_model_output);
    }
    result.replaceChildren();
    const sourceLabel=selected.kind==='note'?t('笔记','Note'):selected.example?t('示例表格','Sample table'):t('表格','Table');
    append(result,'p',sourceLabel+' · '+selected.title,'ae-ai-origin');
    append(result,'p',t('模型分析','Model analysis')+' · '+textModelLabel(data.model),'ae-ai-model-label');
    append(result,'p',data.summary,'ae-ai-copy');
    if(data.suggestions.length) {
      const list=append(result,'ul','','ae-ai-suggestions');
      data.suggestions.forEach(item=>append(list,'li',item));
    }
    if(selected.rows.length) {
      const details=append(result,'details','','ae-ai-values');
      const statistics=data.statistics;
      const rowCount=selected.rows.length;
      append(details,'summary',statistics
        ?t(`查看来源数据与本地统计（${rowCount} 行）`,`View source data and local statistics (${rowCount} rows)`)
        :t(`查看来源数据（${rowCount} 行）`,`View source data (${rowCount} rows)`));
      if(statistics) {
        const {minimum,maximum,mean}=statistics;
        const roundedMean=Number(mean.toPrecision(12));
        append(details,'p',t('本机计算的统计结果','Locally calculated statistics'),'ae-ai-hint');
        const metrics=append(details,'dl','','ae-ai-statistics');
        const entries=[
          [t('最小值','Minimum'),`${minimum.label} · ${minimum.value}`],
          [t('最大值','Maximum'),`${maximum.label} · ${maximum.value}`],
          [t('平均值','Mean'),roundedMean===mean?roundedMean:`≈ ${roundedMean}`],
        ];
        for(const [label,value] of entries) {
          append(metrics,'dt',label);
          append(metrics,'dd',value);
        }
      }
      const table=append(details,'table','');
      const header=append(append(table,'thead',''),'tr','');
      append(header,'th',t('名称','Name')).scope='col';
      append(header,'th',t('数值','Value')).scope='col';
      const tbody=append(table,'tbody','');
      selected.rows.forEach(row=>{
        const entry=append(tbody,'tr','');
        append(entry,'td',row.label);append(entry,'td',row.value);
      });
    }
    if(data.chart&&selected.rows.length) {
      const chart={...data.chart,rows:selected.rows};
      append(result,'h3',chart.title,'ae-ai-chart-title');
      const preview=append(result,'div','','ae-ai-chart');
      preview.innerHTML=renderPreview(chart);
      const apply=append(result,'button',t('采用此图表','Use this chart'),'ae-ai-apply');
      apply.type='button';
      apply.addEventListener('click',()=>{
        onApply(chart,{kind:selected.kind,title:selected.title,id:selected.id,model:data.model,example:Boolean(selected.example)});
        announce(t('已填入编辑器。确认后可以保存分析。','Chart added to the editor. Review it, then save.'));
        apply.disabled=true;
      });
    } else if(!selected.rows.length) {
      append(result,'p',t('这份笔记没有可直接绘图的两列数值。可使用「名称：数值」或两列表格记录数据。','This note has no chart-ready pairs. Write data as “name: value” lines or a two-column table.'),'ae-ai-hint');
    }
    result.hidden=false;
  }
  async function analyze() {
    if(run.disabled)return;
    clearResult();
    let selected;
    try {selected=source.value==='draft'?getDraft():sources.get(source.value);}
    catch(error) {announce(error.message,true);return;}
    if(!selected){announce(errorMessages.invalid_source,true);return;}
    if((selected.kind==='table'&&!selected.rows?.length)||(selected.kind==='note'&&!selected.text?.trim())){
      announce(errorMessages.empty_source,true);return;
    }
    const payload={model:model.value,language,source:selected,instruction:question.value};
    const provider=remoteModelProvider(payload.model);
    if(provider)payload.cloudConsent=true;
    const current=new AbortController();
    request=current;
    controls();
    announce(provider?t('正在使用 '+provider+' 分析所选资料…','Analyzing the selected source via '+provider+'…'):
      t('本机模型正在分析所选资料…','The local model is analyzing the selected source…'));
    try {
      const data=await responseData(await modelFetch('/api/analysis',{
        method:'POST', headers:{'Content-Type':'application/json'}, signal:current.signal,
        body:JSON.stringify(payload),
      }));
      if(current.signal.aborted)return;
      showResult(data);
      announce(t('分析已完成。','Analysis complete.'));
    } catch(error) {
      if(!current.signal.aborted)announce(error instanceof TypeError?errorMessages.analysis_failed:error.message,true);
    } finally {
      if(request===current){request=null;controls();}
    }
  }
  host.addEventListener('toggle',()=>{if(host.open)loadModels();});
  source.addEventListener('change',clearResult);
  model.addEventListener('change',clearResult);
  question.addEventListener('input',clearResult);
  run.addEventListener('click',analyze);
  stop.addEventListener('click',()=>cancel(t('已停止等待结果。','Stopped waiting for the result.')));
  refresh.addEventListener('click',loadModels);
  if(startWithAI) {
    const tables=[...sources.entries()].filter(([,item])=>item.kind==='table'&&item.rows?.length);
    const preferred=tables.find(([,item])=>!item.example)??tables[0];
    if(preferred)source.value=preferred[0];
    host.open=true;
  }
  return {
    focus(){source.focus({preventScroll:true});},
    draftChanged(){if(source.value==='draft'&&(request||!result.hidden))clearResult();},
    dispose(){remote.abort();request?.abort();},
  };
}
