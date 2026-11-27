import {chartPaletteChoices,renderChart} from './analysis.js';
import {locale, t} from './locale.js';
import {mountRequestHistory,requestHistory} from './request-history.js';
import {tokenUsageChangeEvent, totalUsage} from './token-usage.js';

const number = new Intl.NumberFormat(locale);
const dateLabel = new Intl.DateTimeFormat(locale,{month:'numeric',day:'numeric',timeZone:'UTC'});
const heading = t('最近 7 天','Last 7 days');
const codexTitle = t('Codex 用量','Codex usage');
const handyTitle = t('Handy 转写','Handy transcription');
const tokenTitle = t('Sotto AI Token','Sotto AI tokens');
const usagePaletteKey = 'sotto.workspace.usage-palette.v1';
const sourceTitles = {
  assistant:t('对话','Chats'),
  capture:t('快照','Snapshots'),
  schedule:t('定时任务','Scheduled tasks'),
};

function total(rows, key) {
  return rows.reduce((sum,row)=>sum+(Number.isSafeInteger(row[key])?row[key]:0),0);
}

function series(title, rows, key, palette) {
  return renderChart({title,type:'bar',palette,rows:rows.map(row=>({
    label:dateLabel.format(new Date(row.date+'T00:00:00Z')),
    value:row[key],
  }))},{animate:false});
}

function card(title, value, unit, chart, details) {
  return '<article class="ws-lib-card ws-usage-card"><div class="ws-card-head"><h2>'+title+'</h2></div>'+
    (value===null?'':'<div class="ws-metric"><strong>'+number.format(value)+'</strong><span>'+unit+'</span></div>')+
    chart+details+'</article>';
}

const cell = (label, value) => '<div><dt>'+label+'</dt><dd>'+number.format(value)+'</dd></div>';
const detail = items => '<dl class="ws-usage-detail">'+items.join('')+'</dl>';
const hint = text => '<p class="ws-usage-hint">'+text+'</p>';

function codexUsage(codex,palette) {
  const loading = t('正在读取本机 Codex 日志…','Reading local Codex logs…');
  if (codex?.loading && !codex.days?.length) {
    return card(codexTitle,null,'','',hint(loading));
  }
  if (!codex?.available) {
    return card(codexTitle,null,'','',hint(t('暂时无法读取本机 Codex 用量。','Local Codex usage is unavailable.')));
  }
  const rows = codex.days;
  const value = total(rows,'totalTokens');
  const source = codex.loading ? loading : codex.partial
    ? t('仅包含已读取的本机日志。','Only includes the local logs that could be read.')
    : t('来自本机 Codex 日志。','From Codex logs on this device.');
  if (!value) {
    const empty = codex.partial
      ? t('已读取的日志中没有用量记录。','No usage found in the logs read so far.')
      : t('最近 7 天暂无用量记录。','No usage recorded in the last 7 days.');
    return card(codexTitle,0,'Token','',hint(empty+' '+source));
  }
  const counts = detail([
    cell(t('输入','Input'),total(rows,'inputTokens')),
    cell(t('输出','Output'),total(rows,'outputTokens')),
    cell(t('其中缓存输入','Cached input'),total(rows,'cachedInputTokens')),
  ]);
  return card(codexTitle,value,'Token',series(codexTitle,rows,'totalTokens',palette),counts+hint(source));
}

function showMetrics(host,data,palette) {
  const handy = data.handy;
  const tokens = data.tokens;
  const previous = totalUsage().totalTokens;
  const handyCard = handy.available
    ? card(handyTitle,total(handy.days,'count'),t('段','recordings'),series(handyTitle,handy.days,'count',palette),
      detail([cell(t('转写字符','Characters'),total(handy.days,'characters')),cell(t('已收藏','Saved'),total(handy.days,'saved'))]))
    : card(handyTitle,null,'','',hint(t('暂时无法读取本机转写历史。','Local transcription history is unavailable.')));
  const history = previous ? hint(t('浏览器累计 '+number.format(previous)+' Token（跨日期）',
    'Browser lifetime total: '+number.format(previous)+' tokens')) : '';
  const dailyTotal = tokens.available ? total(tokens.days,'totalTokens') : 0;
  const countedDays = tokens.days.filter(row=>!tokens.trackingSince||row.date>=tokens.trackingSince);
  const breakdown = Object.entries(tokens.sources).filter(([id])=>Object.hasOwn(sourceTitles,id))
    .map(([id, usage])=>cell(sourceTitles[id],usage.totalTokens));
  const tokenCard = dailyTotal
    ? card(tokenTitle,dailyTotal,'Token',series(tokenTitle,countedDays,'totalTokens',palette),
      detail([cell(t('输入','Input'),total(tokens.days,'inputTokens')),cell(t('输出','Output'),total(tokens.days,'outputTokens'))])+
      (breakdown.length>1?detail(breakdown):'')+history)
    : card(tokenTitle,null,'','',hint(tokens.available
      ? t('按日用量会在模型返回 Token 后显示。','Daily usage appears after a model reports tokens.')
      : t('暂时无法读取按日用量。','Daily usage is unavailable.'))+history);
  host.querySelector('.ws-usage-grid').innerHTML = codexUsage(data.codex,palette)+handyCard+tokenCard;
}

export function usageMetrics() {
  let palette;
  try { palette=localStorage.getItem(usagePaletteKey); } catch {}
  return '<section class="ws-usage" data-usage-metrics aria-label="'+heading+'">'+
    requestHistory()+
    '<div class="ws-usage-head"><h2>'+heading+'</h2>'+chartPaletteChoices(palette)+'</div>'+
    '<div class="ws-usage-grid"><p class="ws-usage-hint" role="status">'+
    t('正在读取本机数据…','Loading local usage…')+'</p></div></section>';
}

export function mountUsageMetrics(host) {
  const controller = new AbortController();
  const closeRequestHistory=mountRequestHistory(host.querySelector('.ws-requests'));
  let data;
  let palette=host.querySelector('[name="chart-palette"]:checked').value;
  let reading = false;
  let poll;
  async function refresh() {
    if (reading || controller.signal.aborted) return;
    reading = true;
    clearTimeout(poll);
    try {
      const response=await fetch('/api/usage/recent',{signal:controller.signal});
      if(!response.ok) throw Error();
      const next=await response.json();
      if (controller.signal.aborted) return;
      showMetrics(host,next,palette);
      data=next;
      if (data.codex?.loading && !document.hidden) poll = setTimeout(refresh,1800);
    } catch {
      if (!data && !controller.signal.aborted) host.querySelector('.ws-usage-grid').innerHTML=hint(
        t('请在本机 Sotto 中打开以查看用量。','Open Sotto on this Mac to view usage.'));
    } finally {
      reading = false;
    }
  }
  host.addEventListener('change',event=>{
    if (event.target.name!=='chart-palette') return;
    palette=event.target.value;
    try { localStorage.setItem(usagePaletteKey,palette); } catch {}
    if (data) showMetrics(host,data,palette);
  },{signal:controller.signal});
  window.addEventListener(tokenUsageChangeEvent,refresh,{signal:controller.signal});
  window.addEventListener('focus',refresh,{signal:controller.signal});
  const timer = setInterval(()=>{ if (!document.hidden) refresh(); },15000);
  refresh();
  return () => {
    closeRequestHistory();
    controller.abort();
    clearTimeout(poll);
    clearInterval(timer);
  };
}
