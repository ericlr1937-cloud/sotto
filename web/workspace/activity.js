import {locale, t} from './locale.js';

export const historyKey = 'nearvoice.history';
export const activityStyleKey = 'sotto.activity.chart-type';

// Compare local calendar days, including on daylight-saving time changes.
function dayKey(day) {
  return day.getFullYear()+'-'+(day.getMonth()+1)+'-'+day.getDate();
}

function activityChart(id, title, times, today) {
  const days = new Map();
  for (let offset = 6; offset >= 0; offset--) {
    const day = new Date(today);
    day.setDate(day.getDate() - offset);
    days.set(dayKey(day), {label:day.toLocaleDateString(locale,{month:'numeric',day:'numeric'}), value:0});
  }
  for (const time of times) {
    const day = new Date(time);
    const row = days.get(dayKey(day));
    if (row && day <= today) row.value++;
  }
  return {id, title, type:'area', activity:true, rows:[...days.values()],
    source:{kind:'table',id,title,example:false}};
}

export function workspaceActivity(model, today = new Date()) {
  const times = model.conversations.flatMap(thread => thread.messages
    .filter(message => message.sentByMe && !message.sample).map(message => message.time));
  const charts = [activityChart('activity-messages', t('近七天消息','Messages · Last 7 days'),times,today)];
  try {
    const records = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
    if (Array.isArray(records)) charts.push(activityChart('activity-dictations',
      t('近七天保存的口述','Dictations saved in the last 7 days'),
      records.filter(item => item?.type === 'dictation' && typeof item.time === 'string').map(item => item.time), today));
  } catch { /* Unreadable history cannot provide a dictation series. */ }
  return charts;
}
