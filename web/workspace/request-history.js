import {locale, t} from './locale.js';

const endpoint='/api/ai/requests';
const pageSize=10;
const openKey='sotto.workspace.requests-open.v1';
const countFormat=new Intl.NumberFormat(locale);
const shortDate=new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const fullDate=new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'medium'});
const durationFormat=new Intl.NumberFormat(locale,{maximumFractionDigits:1});
const actionNames={
  assistant:t('对话','Chat'),agent:t('Agent','Agent'),analysis:t('图表分析','Chart analysis'),
  rewrite:t('文字整理','Text refinement'),capture:t('快照','Snapshot'),schedule:t('定时任务','Scheduled task'),
  image:t('生图','Image generation'),transcription:t('语音转写','Transcription'),
  model_test:t('测试模型','Model test'),model_discovery:t('刷新模型','Model discovery'),
};
const providerNames={
  openai:'OpenAI',ollama:'Ollama',bridge:t('兼容接口','Model gateway'),deepseek:'DeepSeek',
  anthropic:'Anthropic',gemini:'Gemini','claude-code':'Claude Code',codex:'Codex',
  'gemini-cli':'Gemini CLI',hermes:'Hermes',pi:'Pi',whisper:'Whisper',handy:'Handy',local:t('本机','Local'),
  'openai-compatible':t('OpenAI 兼容','OpenAI-compatible'),
};
const statuses={
  running:t('进行中','Running'),ok:t('成功','Succeeded'),error:t('失败','Failed'),
  cancelled:t('已中断','Interrupted'),
};
const reasons={
  timeout:t('请求超时','Timed out'),access:t('权限或凭据校验失败','Access denied'),
  quota:t('余额或额度不足','Quota exceeded'),rate_limit:t('请求频率受限或服务正忙','Rate limited or busy'),
  rejected:t('请求被拒绝','Request rejected'),unavailable:t('模型或服务不可用','Model or service unavailable'),
  failed:t('请求未完成','Request failed'),
};
const title=t('AI 请求记录','AI request log');
const unavailable=t('暂时无法读取请求记录。','Request history is temporarily unavailable.');
const loading=t('正在读取请求记录…','Loading request history…');
const undetermined='—';
const chevron='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const lookup=(dict,key,fallback=undetermined)=>Object.hasOwn(dict,key)?dict[key]:fallback;
const count=value=>Number.isSafeInteger(value)?countFormat.format(value):undetermined;

export function requestHistory() {
  const filters=Object.entries(statuses).map(([key,label])=>`<option value="${key}">${label}</option>`).join('');
  let opened=false;
  try { opened=sessionStorage.getItem(openKey)==='1'; } catch {}
  return `<details class="ws-requests" ${opened?'open':''}>
    <summary><strong>${title}</strong>${chevron}</summary>
    <div class="ws-requests-body">
      <p class="ws-requests-caption">${t('本机 Sotto · 最近 7 天，最多显示 100 条','Local Sotto · Last 7 days, up to 100 requests')}</p>
      <div class="ws-requests-controls">
        <label class="ws-requests-search"><span class="ws-requests-sr">${t('筛选提供商或模型','Filter by provider or model')}</span><input type="search" placeholder="${t('筛选提供商或模型','Filter by provider or model')}" maxlength="160"></label>
        <label class="ws-requests-filter"><span class="ws-requests-sr">${t('请求状态','Request status')}</span><select><option value="">${t('全部状态','All statuses')}</option>${filters}</select>${chevron}</label>
        <button type="button" data-request-refresh>${t('刷新','Refresh')}</button>
      </div>
      <p class="ws-requests-note" role="status">${loading}</p>
      <ol class="ws-requests-list"></ol>
      <button type="button" data-request-more hidden>${t('显示更多','Show more')}</button>
    </div>
  </details>`;
}

function displayTime(value, formatter) {
  const date=new Date(value);
  return Number.isNaN(date.getTime())?undetermined:formatter.format(date);
}

function displayDuration(ms) {
  if (!Number.isSafeInteger(ms)||ms<0) return undetermined;
  if (ms<1000) return `${countFormat.format(ms)} ms`;
  return `${durationFormat.format(ms/1000)} ${t('秒','s')}`;
}

function provider(row) {
  return lookup(providerNames,row.provider);
}

function rowDetails(row, expanded) {
  const status=Object.hasOwn(statuses,row.status)?row.status:'error';
  const operation=lookup(actionNames,row.operation);
  const model=escapeHTML(row.model||undetermined);
  const duration=displayDuration(row.durationMs);
  const detail=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const code=Number.isInteger(row.httpStatus)?row.httpStatus:undetermined;
  const reason=lookup(reasons,row.reason,'');
  return `<li><details class="ws-request-row" data-request-id="${escapeHTML(row.id)}" ${expanded?'open':''}>
    <summary>
      <span class="ws-request-op"><b>${operation}</b><time datetime="${escapeHTML(row.startedAt)}">${displayTime(row.startedAt,shortDate)}</time></span>
      <span class="ws-request-model"><b>${model}</b><span>${provider(row)}</span></span>
      <span class="ws-request-outcome"><span class="ws-request-badge" data-status="${status}">${statuses[status]}</span><span>${duration}</span></span>
      ${chevron}
    </summary>
    <dl class="ws-request-details">
      ${detail(t('开始时间','Started'),displayTime(row.startedAt,fullDate))}
      ${detail(t('Sotto 状态码','Sotto status code'),code)}
      ${detail(t('输入 Token','Input tokens'),count(row.usage?.inputTokens))}
      ${detail(t('输出 Token','Output tokens'),count(row.usage?.outputTokens))}
      ${detail(t('总 Token','Total tokens'),count(row.usage?.totalTokens))}
      ${reason?detail(t('失败原因','Failure reason'),reason):''}
    </dl>
  </details></li>`;
}

export function mountRequestHistory(host) {
  const controller=new AbortController();
  const {signal}=controller;
  const filter=host.querySelector('select');
  const search=host.querySelector('input');
  const list=host.querySelector('.ws-requests-list');
  const note=host.querySelector('.ws-requests-note');
  const more=host.querySelector('[data-request-more]');
  const refreshButton=host.querySelector('[data-request-refresh]');
  let rows=[],shown=pageSize,poll,reading=false,snapshot,readError='';

  function render() {
    const query=search.value.trim().toLocaleLowerCase(locale);
    const items=rows.filter(row=>(!filter.value||filter.value===row.status)&&
      (!query||`${row.model||''} ${provider(row)}`.toLocaleLowerCase(locale).includes(query)));
    const expanded=new Set([...list.querySelectorAll('details[open]')].map(item=>item.dataset.requestId));
    const active=document.activeElement?.closest('.ws-request-row')?.dataset.requestId;
    list.innerHTML=items.slice(0,shown).map(row=>rowDetails(row,expanded.has(row.id))).join('');
    if (active) [...list.querySelectorAll('details')].find(item=>item.dataset.requestId===active)?.querySelector('summary').focus({preventScroll:true});
    note.textContent=readError||(!rows.length?t('发出第一条 AI 请求后会在这里显示记录。','Your first AI request will appear here.'):
      !items.length?t('没有符合筛选的请求。','No matching requests.'):'');
    more.hidden=items.length<=shown;
  }

  async function refresh() {
    if (!host.open||reading||signal.aborted) return;
    clearTimeout(poll);
    reading=true;
    refreshButton.setAttribute('aria-busy','true');
    try {
      const response=await fetch(endpoint,{signal});
      if (!response.ok) {
        readError=response.status===403?t('请在本机 Sotto 中查看请求记录。','Open Sotto on this Mac to see request history.'):unavailable;
        snapshot=undefined;
        render();
        return;
      }
      const data=await response.json();
      if (!Array.isArray(data.requests)) throw new Error();
      const next=JSON.stringify(data);
      if (next!==snapshot) {
        snapshot=next;
        rows=data.requests;
        readError=data.available?'':unavailable;
        render();
      }
    } catch {
      if (!signal.aborted) {
        readError=unavailable;
        snapshot=undefined;
        render();
      }
    } finally {
      reading=false;
      refreshButton.removeAttribute('aria-busy');
      if (host.open&&!signal.aborted) poll=setTimeout(refreshWhileVisible,rows.some(row=>row.status==='running')?2500:9000);
    }
  }

  function refreshWhileVisible() {
    if (!document.hidden) refresh();
  }

  function togglePanel() {
    try { sessionStorage.setItem(openKey,host.open?'1':'0'); } catch {}
    if (host.open) refresh();
    else clearTimeout(poll);
  }

  refreshButton.addEventListener('click',refresh,{signal});
  more.addEventListener('click',()=>{shown+=pageSize;render();},{signal});
  host.addEventListener('toggle',togglePanel,{signal});
  host.addEventListener('input',event=>{
    if (event.target!==filter&&event.target!==search) return;
    shown=pageSize;
    render();
  },{signal});
  document.addEventListener('visibilitychange',refreshWhileVisible,{signal});
  window.addEventListener('focus',refresh,{signal});
  refresh();
  return ()=>{controller.abort();clearTimeout(poll);};
}
