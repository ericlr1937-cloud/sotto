import {closePanel, openPanel} from '../pulse/motion.js';
import {isEnglish, locale, t} from './locale.js';
import {mountAnalysisAssistant} from './analysis-assistant.js';

export const chartTypes = {
  line:t('折线图','Line chart'),
  smooth:t('曲线图','Smooth line'),
  area:t('面积图','Area chart'),
  bar:t('柱状图','Bar chart'),
  donut:t('环形图','Donut chart'),
  dots:t('点阵柱图','Dot bar chart'),
};
const chartOptions = t(chartTypes,{line:'Line',smooth:'Curve',area:'Area',bar:'Bar',donut:'Donut',dots:'Dot bar'});
const chartSamples = {
  'sample-feedback':{
    title:['访谈反馈分布','Interview feedback'],
    labels:{收音:'Audio',佩戴:'Fit',连接:'Pairing',隐私:'Privacy',续航:'Battery'},
  },
  'sample-week':{
    title:['口述练习时长（分钟）','Speaking practice (minutes)'],
    labels:{周一:'Mon',周二:'Tue',周三:'Wed',周四:'Thu',周五:'Fri'},
  },
};
const chartPalettes = {
  theme:t('随主题','Theme'),
  coral:t('珊瑚','Coral'),
  coast:t('海岸','Coast'),
};
const chartPalette = id => typeof id==='string'&&Object.hasOwn(chartPalettes,id) ? id : 'theme';
export function chartPaletteChoices(preference) {
  const selected=chartPalette(preference);
  return `<fieldset class="ae-palettes"><legend>${t('图表配色','Chart palette')}</legend><div class="ae-palette-options">${Object.entries(chartPalettes).map(([id,name])=>`<label class="ae-palette" data-chart-palette="${id}"><input type="radio" name="chart-palette" value="${id}" ${id===selected?'checked':''}><span class="ae-palette-choice"><span class="ae-palette-swatch" aria-hidden="true"></span>${name}</span></label>`).join('')}</div></fieldset>`;
}
const primaryColor = 'var(--ae-series-primary,var(--s-chart,#a14914))';
const secondaryColor = 'var(--ae-series-secondary,var(--s-line,#eaa13b))';
const negativeColor = 'var(--ae-series-negative,#9d829b)';
const donutColors = [
  primaryColor,secondaryColor,'var(--ae-series-third,#ed99b3)','var(--ae-series-fourth,#a591d7)',
  'var(--ae-series-fifth,#70afc4)','var(--ae-series-sixth,#e7aa85)',
];
const themeRingColors = ['#7768c8','#91abe9','#ed99b3','#a591d7','#70afc4','#e7aa85'];
const compactNumber = new Intl.NumberFormat(locale, {notation:'compact',maximumFractionDigits:1});
const fullNumber = new Intl.NumberFormat(locale, {maximumSignificantDigits:12});
const glyphs = {
  line:'<path d="m2 16 6-7 4 4 7-10"/>',
  smooth:'<path d="M2 16C6 16 6 8 10 8s5 5 9-4"/>',
  area:'<path d="M2 16C6 16 6 8 10 8s5 5 9-4v13H2Z" fill="currentColor" fill-opacity=".22"/>',
  bar:'<path d="M4 17v-6m6 6V4m6 13v-9" stroke-width="3.2"/>',
  donut:'<circle cx="10.5" cy="10.5" r="6.5" stroke-dasharray="28 4 5 4" stroke-width="3"/>',
  dots:'<path d="M4 17V9m4 8V4m4 13V6m4 11v-6" stroke-width="2.2" stroke-dasharray=".05 3.15"/>',
  plus:'<path d="M4 10h12m-6-6v12"/>',
  close:'<path d="m5 5 10 10m0-10L5 15"/>',
  remove:'<path d="M4 6h12M8 6V4h4v2M6 7l1 10h6l1-10"/>',
};
let currentEditor = null;
let renderSequence = 0;

export function chartDataCount(count) {
  const amount=fullNumber.format(count);
  return t(`${amount} 项数据`,`${amount} data ${count===1?'point':'points'}`);
}
function seededFields(chart) {
  if(!Object.hasOwn(chartSamples,chart?.id))return {rows:[]};
  const source=chartSamples[chart.id];
  return {
    title:Boolean((chart.sample||chart.seeded?.title===true)&&chart.title===source.title[0]),
    rows:Array.isArray(chart.rows)?chart.rows.map((row,i)=>(chart.sample||chart.seeded?.rows?.[i]===true)&&Object.hasOwn(source.labels,row?.label)):[],
  };
}
export function presentChart(chart) {
  if(!isEnglish||!Object.hasOwn(chartSamples,chart?.id))return chart;
  const source=chartSamples[chart.id];
  const seeded=seededFields(chart);
  return {
    ...chart,
    title:seeded.title?source.title[1]:chart.title,
    rows:Array.isArray(chart.rows)?chart.rows.map((row,i)=>seeded.rows[i]?{...row,label:source.labels[row.label]}:row):chart.rows,
  };
}

export function chartGlyph(name,size=18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 21 21" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name]}</svg>`;
}
function escapeHTML(value) {
  return String(value??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function numberOf(value) {
  if(typeof value==='number')return Number.isFinite(value)?value:NaN;
  if(typeof value!=='string')return NaN;
  const text=value.trim().replace(/^−/,'-');
  if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text))return NaN;
  const numeric=Number(text);
  return Number.isFinite(numeric) ? numeric : NaN;
}
export function canUseChart(type,rows) {
  if(type!=='donut')return true;
  const data=validRows(rows);
  return !data.length||(!data.some(row=>row.value<0)&&data.some(row=>row.value>0));
}
function validRows(rows) {
  if(!Array.isArray(rows))return [];
  return rows.map(row=>({label:String(row?.label??'').trim(),value:numberOf(row?.value)}))
    .filter(row=>row.label && Number.isFinite(row.value));
}
function pastedRows(input) {
  const text=input.trim().replace(/\r\n?/g,'\n');
  if(!text)throw new Error(t('请先粘贴两列数据。','Paste two columns of data first.'));
  let quoted=false,field='',columns=[],records=[];
  const separator=text.includes('\t')?'\t':text.includes(',')?',':'，';
  for(let i=0;i<=text.length;i++){
    const c=text[i];
    if(c==='"'){
      if(quoted&&text[i+1]==='"'){field+='"';i++;}
      else if(quoted||!field.trim())quoted=!quoted;
      else field+=c;
    } else if(!quoted&&(c===separator||c==='\n'||c===undefined)){
      columns.push(field.trim());field='';
      if(c!==separator){if(columns.some(s=>s))records.push(columns);columns=[];}
    } else if(c!==undefined)field+=c;
  }
  if(quoted)throw new Error(t('粘贴内容中有未闭合的引号，请检查后重试。','Close the unmatched quotation mark in the pasted text and try again.'));
  const result=[];
  for(const [i,record] of records.entries()){
    if(record.length!==2)throw new Error(t(`粘贴内容第 ${i+1} 行应有两列，请用制表符或逗号分隔。`,`Pasted row ${i+1} needs two columns separated by a tab or comma.`));
    let [name,value]=record;
    if(!i&&/^(数值|值|数量|总数|金额|时长|value|count|amount|number|duration|minutes)$/i.test(value))continue;
    value=value.replace(/^−/,'-');
    if(/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(value))value=value.replaceAll(',','');
    if(!name||!Number.isFinite(numberOf(value)))throw new Error(t(`请检查粘贴内容的第 ${i+1} 行，名称不能为空，数值须是有限数字。`,`Pasted row ${i+1} needs a name and a finite number.`));
    result.push({label:name,value:String(numberOf(value))});
  }
  if(!result.length)throw new Error(t('请粘贴至少一行数据，可以包含表头。','Paste at least one data row. Column headers are optional.'));
  return result;
}
function label(value,width,fontSize) {
  const chars=Array.from(String(value));
  let used=0;
  let fit=0;
  for(const char of chars){
    used+=(/^[iIl1 .]$/.test(char)?.34:/^[a-z\d]$/i.test(char)?.66:1)*fontSize;
    if(used>width)return escapeHTML(chars.slice(0,fit).join('')+'…');
    if(used+fontSize<=width)fit++;
  }
  return escapeHTML(value);
}
function displayNumber(value) {
  const magnitude=Math.abs(value);
  if(magnitude!==0 && (magnitude<.001||magnitude>=1e15))return value.toExponential(1);
  if(magnitude>=10000)return compactNumber.format(value);
  return fullNumber.format(value);
}
const exactNumber=new Intl.NumberFormat(locale,{maximumSignificantDigits:17});
function pointNumber(value) {
  return Math.abs(value)>=1e15||(value!==0&&Math.abs(value)<.001) ? String(value) : exactNumber.format(value);
}
function pointTitle(row) {
  return `<title>${escapeHTML(row.label)} · ${escapeHTML(pointNumber(row.value))}</title>`;
}
function chartSVG(type,rows,compact,viewBox,content,palette) {
  const separator=t('，',', ');
  const description=rows.map(row=>row.label+' '+pointNumber(row.value)).join(separator);
  return `<svg class="ae-chart ae-chart-${type}${compact?' ae-chart-compact':''}" data-chart-palette="${palette}" viewBox="${viewBox}" role="img" aria-label="${escapeHTML([chartTypes[type],description].join(separator))}" xmlns="http://www.w3.org/2000/svg">${content}</svg>`;
}
function dotColumns(rows,points,step,top,bottom,baseline,largest) {
  const pitch=(bottom-top)/24;
  const groupWidth=Math.min(34,step*.74);
  const columns=Math.max(1,Math.round(groupWidth/pitch));
  const spacing=Math.min(pitch,groupWidth/columns);
  const diameter=Math.min(spacing*.63,pitch*.63);
  return rows.map((row,i)=>{
    const {x,y}=points[i];
    const direction=Math.sign(y-baseline);
    const count=Math.floor(Math.abs(y-baseline)/pitch+.001);
    if(!count)return `<circle cx="${x}" cy="${y}" r="${diameter/2}" fill="${row.value===0?'#9e96a5':primaryColor}">${pointTitle(row)}</circle>`;
    const strokes=Array.from({length:columns},(_,j)=>{
      const col=x+(j-(columns-1)/2)*spacing;
      return `M${col} ${baseline+direction*pitch/2}v${direction*((count-1)*pitch+.02)}`;
    }).join('');
    const fill=Math.abs(row.value)===largest?primaryColor:row.value<0?negativeColor:secondaryColor;
    return `<path d="${strokes}" fill="none" stroke="${fill}" stroke-width="${diameter}" stroke-linecap="round" stroke-dasharray=".02 ${pitch-.02}">${pointTitle(row)}</path>`;
  }).join('');
}
function linePath(points,smooth) {
  if(!smooth||points.length<3)return points.map(({x,y},i)=>`${i?'L':'M'}${x} ${y}`).join(' ');
  const slopes=points.slice(1).map((point,i)=>(point.y-points[i].y)/(point.x-points[i].x));
  // The harmonic mean keeps each cubic monotone between two consecutive observations.
  const tangents=points.map((_,i)=>{
    const a=slopes[i-1]??slopes[0],b=slopes[i]??slopes.at(-1);
    return a*b>0?2*a*b/(a+b):0;
  });
  return points.slice(1).reduce((path,next,i)=>{
    const current=points[i],dx=(next.x-current.x)/3;
    const low=Math.min(current.y,next.y),high=Math.max(current.y,next.y);
    const cap=y=>Math.max(low,Math.min(high,y));
    return path+` C${current.x+dx} ${cap(current.y+dx*tangents[i])} ${next.x-dx} ${cap(next.y-dx*tangents[i+1])} ${next.x} ${next.y}`;
  },`M${points[0].x} ${points[0].y}`);
}
function cartesian(type,rows,{compact,animate,viewport,countsOnly,palette}) {
  const width=viewport?.width||360, height=viewport?.height||(compact?134:182), axes=!compact;
  const left=axes?46:11,right=width-(axes?16:11),top=compact?10:viewport?16:21,bottom=height-(compact?11:viewport?25:29);
  const bounds=rows.reduce(({low,high},row)=>({low:Math.min(low,row.value),high:Math.max(high,row.value)}),{low:0,high:0});
  const largest=Math.max(Math.abs(bounds.low),bounds.high)||1;
  const low=bounds.low/largest,high=bounds.high/largest||Number(bounds.low===0);
  const yAt=value=>bottom-(value-low)/(high-low)*(bottom-top);
  const baseline=yAt(0);
  const step=(right-left)/rows.length;
  const xFor=i=>type==='bar'||type==='dots'||rows.length===1 ? left+step*(i+.5) : left+9+i*(right-left-18)/(rows.length-1);
  const points=rows.map((row,i)=>({x:xFor(i),y:yAt(row.value/largest)}));
  const ticks=[...new Set([low,low/2,0,high/2,high])].filter(value=>!countsOnly||Number.isInteger(value*largest));
  const grid=ticks.map(value=>{
    const y=yAt(value);
    const rule=`<path d="M${left} ${y}H${right}" class="${value===0?'ae-zero-line':'ae-grid-line'}"/>`;
    const labelVisible=value===0||Math.abs(y-baseline)>=14&&!ticks.some(other=>other!==value&&Math.abs(other)>Math.abs(value)&&Math.abs(y-yAt(other))<14);
    return rule+(axes&&labelVisible?`<text x="${left-7}" y="${y+3}" text-anchor="end" fill="#6b6876" font-size="9.8">${displayNumber(largest*value)}</text>`:'');
  }).join('');
  const id='ae-shape-'+(++renderSequence);
  const warm=type==='smooth'||type==='area';
  const defs=`<defs><linearGradient id="${id}-stroke" x1="${left}" x2="${right}" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="${primaryColor}"/><stop offset="1" stop-color="color-mix(in srgb,${primaryColor} 48%,${secondaryColor})"/></linearGradient><linearGradient id="${id}-fill" x2="0" y2="1"><stop stop-color="var(--ae-series-highlight,var(--s-highlight,#f7d785))" stop-opacity=".55"/><stop offset="1" stop-color="${secondaryColor}" stop-opacity=".12"/></linearGradient><clipPath id="${id}-reveal"><rect class="${animate&&!compact?'ae-reveal':''}" x="0" y="0" width="${width}" height="${height}"/></clipPath></defs>`;
  let marks;
  if(type==='dots'){
    marks=dotColumns(rows,points,step,top,bottom,baseline,largest);
  } else if(type==='bar'){
    const barWidth=Math.min(compact?27:34,step*.62);
    marks=points.map(({x,y},i)=>{
      const size=Math.abs(baseline-y);
      if(!size)return `<circle cx="${x}" cy="${baseline}" r="2" fill="#817995">${pointTitle(rows[i])}</circle>`;
      return `<rect x="${x-barWidth/2}" y="${Math.min(y,baseline)}" width="${barWidth}" height="${size}" rx="${Math.min(4,barWidth/3,size/3)}" fill="${rows[i].value<0?negativeColor:secondaryColor}">${pointTitle(rows[i])}</rect>`;
    }).join('');
  } else {
    const line=linePath(points,warm);
    const fill=type==='area'&&points.length>1?`<path d="${line} L${points.at(-1).x} ${baseline}H${points[0].x}Z" fill="url(#${id}-fill)"/>`:'';
    const circles=points.map(({x,y},i)=>`<circle cx="${x}" cy="${y}" r="${Math.min(compact?3:3.9,Math.max(.8,step*.14))}" stroke="white" stroke-width="1.15" fill="${primaryColor}">${pointTitle(rows[i])}</circle>`).join('');
    const stroke=points.length>1?`<path d="${line}" fill="none" stroke="${warm?`url(#${id}-stroke)`:primaryColor}" stroke-width="${compact?2.8:2.45}" stroke-linecap="round" stroke-linejoin="round"/>`:'';
    marks=fill+stroke+circles;
  }
  const pointGap=points.length>1?points[1].x-points[0].x:Infinity;
  const dateStep=Math.max(1,Math.ceil(36/pointGap));
  const count=countsOnly?Math.max(Math.min(2,rows.length),Math.floor((rows.length-1)/dateStep)+1):Math.min(rows.length,6);
  const labelIndices=Array.from({length:count},(_,i)=>Math.round(i*(rows.length-1)/Math.max(1,count-1)));
  const captions=axes?labelIndices.map((i,j)=>{
    const {x}=points[i];
    const previous=points[labelIndices[j-1]]?.x??(x-96);
    const next=points[labelIndices[j+1]]?.x??(x+96);
    const labelWidth=Math.min(90,(x-previous)*.88,(next-x)*.88,2*(width-x-3),2*(x-3));
    return `<text x="${x}" y="${height-9}" text-anchor="middle" font-size="10.3" fill="#676473">${label(rows[i].label,labelWidth,10.3)}</text>`;
  }).join(''):'';
  const hover=compact?'':points.map(({x,y},i)=>{
    const leftEdge=i===0?left:(x+points[i-1].x)/2;
    const rightEdge=i===points.length-1?right:(x+points[i+1].x)/2;
    const tooltipWidth=110,tooltipX=Math.max(left,Math.min(right-tooltipWidth,x-tooltipWidth/2));
    const tooltipY=y<56?y+8:y-45;
    return `<g class="ae-point-target"${points.length<=12?' tabindex="0"':''} aria-label="${escapeHTML(rows[i].label+' · '+pointNumber(rows[i].value))}">${pointTitle(rows[i])}<rect x="${leftEdge}" y="${top}" width="${rightEdge-leftEdge}" height="${bottom-top}" fill="transparent"/><g class="ae-point-tip" aria-hidden="true"><path d="M${x} ${top}V${bottom}" class="ae-point-guide"/><circle cx="${x}" cy="${y}" r="5" fill="#fff" stroke="var(--ae-series-primary,#8c5d51)" stroke-width="1.5"/><rect x="${tooltipX}" y="${tooltipY}" width="${tooltipWidth}" height="35" rx="7" fill="#31303b"/><text x="${tooltipX+9}" y="${tooltipY+13}" font-size="9" fill="#e8e2ed">${label(rows[i].label,92,9)}</text><text x="${tooltipX+9}" y="${tooltipY+27}" font-size="10.5" fill="#fff">${label(pointNumber(rows[i].value),92,10.5)}</text></g></g>`;
  }).join('');
  return chartSVG(type,rows,compact,`0 0 ${width} ${height}`,`${defs}${grid}<g clip-path="url(#${id}-reveal)">${marks}</g>${captions}${hover}`,palette);
}
function donut(rows,{compact,animate,palette}) {
  const largest=rows.reduce((v,row)=>Math.max(v,row.value),0);
  const scaledSum=largest ? rows.reduce((v,row)=>v+row.value/largest,0) : 0;
  const width=compact?184:360,height=compact?134:182,cx=compact?92:86,cy=height/2,r=compact?45:57;
  const strokeWidth=compact?17:22;
  let offset=0;
  const ringColor=i=>palette==='theme'&&i>=2?themeRingColors[i%themeRingColors.length]:donutColors[i%donutColors.length];
  const segments=rows.map((row,i)=>{
    if(!row.value)return '';
    const pct=(row.value/largest)/scaledSum*100, gap=Math.min(.65,pct*.12,100-pct);
    const arc=`<circle cx="${cx}" cy="${cy}" r="${r}" pathLength="100" fill="none" stroke="${ringColor(i)}" stroke-width="${strokeWidth}" stroke-dasharray="${pct-gap} ${100-pct+gap}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})">${pointTitle(row)}</circle>`;
    offset+=pct;
    return arc;
  }).join('');
  const track=`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#ecebf1" stroke-width="${strokeWidth}"/>`;
  if(compact)return chartSVG('donut',rows,true,`0 0 ${width} ${height}`,track+segments,palette);
  const total=largest*scaledSum;
  const totalLabel=Number.isFinite(total)?displayNumber(total):t('超出范围','Out of range');
  const center=`<text x="${cx}" y="${cy+1}" text-anchor="middle" fill="#24242a" font-size="${totalLabel.length>7?13:19}" font-weight="550">${totalLabel}</text><text x="${cx}" y="${cy+19}" text-anchor="middle" fill="#7b7d89" font-size="10">${t('总计','Total')}</text>`;
  const visible=rows.slice(0,5), extra=rows.length-visible.length;
  const count=visible.length+Number(extra>0),start=cy-(count-1)*11;
  const legend=visible.map((row,i)=>`<g><circle cx="178" cy="${start+i*22-3}" r="3.6" fill="${ringColor(i)}"/><text x="188" y="${start+i*22}" fill="#555764" font-size="11">${label(row.label,101,11)}</text><text x="351" y="${start+i*22}" text-anchor="end" fill="#41424d" font-size="11">${displayNumber(row.value)}</text>${pointTitle(row)}</g>`).join('');
  const more=extra?`<text x="188" y="${start+visible.length*22}" fill="#7b7d89" font-size="10">${t(`另有 ${extra} 项`,`${extra} more`)}</text>`:'';
  return chartSVG('donut',rows,false,`0 0 ${width} ${height}`,track+`<g${animate?' class="ae-ring-reveal"':''}>${segments}</g>`+center+legend+more,palette);
}

export function renderChart(chart={}, {compact=false,animate=true,viewport}={}) {
  const {type='line',rows=[]}=presentChart(chart);
  const kind=Object.hasOwn(chartTypes,type)?type:'line';
  const data=validRows(rows);
  const noData=t('暂无数据','No data yet');
  if(!data.length||!canUseChart(kind,data)){
    const status=data.length?t('环形图需要非负数据，且至少一项大于 0。','A donut needs non-negative values and at least one value above zero.'):noData;
    return `<div class="ae-chart-empty${compact?' ae-chart-compact':''}" role="img" aria-label="${chartTypes[kind]}${t('，',', ')}${status}">${chartGlyph(kind,compact?22:32)}${compact?'':`<span>${status}</span>`}</div>`;
  }
  const options={compact,animate,viewport,countsOnly:chart.activity,palette:chartPalette(chart.palette)};
  return kind==='donut'?donut(data,options):cartesian(kind,data,options);
}

export function editAnalysis(initial,onSave,trigger=document.activeElement,{notes=[],charts=[],startWithAI=false}={}) {
  if(currentEditor?.open){currentEditor.focus();return currentEditor;}
  const visible=presentChart(initial);
  const seeded=seededFields(initial);
  const heading=initial?.activity?t('从工作台记录创建分析','Create chart from activity'):initial?t('编辑分析','Edit chart'):t('新建分析','New chart');
  const draft={
    title:String(visible?.title??''),
    type:Object.hasOwn(chartTypes,initial?.type)?initial.type:'line',
    palette:chartPalette(initial?.palette),
    rows:Array.isArray(visible?.rows)?visible.rows.map((row,i)=>({
      label:String(row?.label??''),
      value:String(row?.value??''),
      original:seeded.rows[i]?{raw:initial.rows[i].label,visible:row.label}:null,
    })):[{label:'',value:''}],
    source:initial?.source,
  };
  const originalRows=validRows(draft.rows);
  let sourceRows=originalRows;
  function matchesSource(rows,source=sourceRows) {
    return rows.length===source.length&&rows.every((row,i)=>row.label===source[i].label&&row.value===source[i].value);
  }
  const dialog=document.createElement('dialog');
  dialog.className='ae-dialog';
  dialog.setAttribute('aria-label',heading);
  dialog.innerHTML=`<form class="ae-form" novalidate>
    <header class="ae-head"><h2>${heading}</h2><button class="ae-icon-btn" type="button" data-ae="cancel" aria-label="${t('关闭','Close')}">${chartGlyph('close')}</button></header>
    <div class="ae-body">
      <div class="ae-config">
        <label class="ae-field"><span>${t('分析名称','Chart name')}</span><input name="title" autocomplete="off" placeholder="${t('给分析取个名字','Name your chart')}" required></label>
        <fieldset class="ae-kinds"><legend>${t('图表类型','Chart type')}</legend><div class="ae-options">${Object.entries(chartOptions).map(([key,title])=>`<label class="ae-kind ae-kind-${key}"><input type="radio" name="chart-kind" value="${key}" aria-label="${chartTypes[key]}" ${key===draft.type?'checked':''}><span class="ae-thumbnail" data-thumb="${key}" aria-hidden="true"></span><span class="ae-kind-label">${title}<i aria-hidden="true"></i></span></label>`).join('')}</div></fieldset>
        <section class="ae-preview"><div class="ae-preview-head"><h3>${t('图表预览','Chart preview')}</h3><span data-count></span></div><div class="ae-live"></div><p class="ae-source-label" hidden></p>
          ${chartPaletteChoices(draft.palette)}
        </section>
        <details class="ae-ai"></details>
      </div>
      <section class="ae-data"><div class="ae-data-head"><h3>${t('数据','Data')}</h3><button type="button" class="ae-paste-toggle" data-ae="paste" aria-expanded="false">${t('粘贴表格','Paste table')}</button></div>
        <div class="ae-import" hidden><label><span>${t('粘贴名称和数值两列','Paste two columns, name and value')}</span><textarea placeholder="${t('从 Excel 或 Numbers 复制，或输入逗号分隔的数据','Copy from Excel or Numbers, or enter comma-separated values')}"></textarea></label><div><button type="button" data-ae="unpaste">${t('取消粘贴','Cancel paste')}</button><button type="button" data-ae="apply-paste">${t('添加到数据','Add rows')}</button></div></div>
        <p class="ae-import-status" aria-live="polite"></p><div class="ae-columns" aria-hidden="true"><span>${t('名称','Name')}</span><span>${t('数值','Value')}</span></div><div class="ae-rows"></div>
        <button type="button" class="ae-add" data-ae="add">${chartGlyph('plus',15)}${t('添加一行','Add row')}</button>
      </section>
    </div>
    <footer class="ae-foot"><p class="ae-error" role="alert" hidden></p><div><button type="button" class="ae-secondary" data-ae="cancel">${t('取消','Cancel')}</button><button type="submit" class="ae-primary">${t('保存分析','Save chart')}</button></div></footer>
  </form>`;
  const form=dialog.querySelector('form'),titleInput=form.elements.title;
  const rowsEl=form.querySelector('.ae-rows'),error=form.querySelector('.ae-error'),submit=form.querySelector('[type=submit]');
  const sourceLabel=form.querySelector('.ae-source-label');
  const pasteBox=form.querySelector('.ae-import'),pasteInput=pasteBox.querySelector('textarea'),pasteToggle=form.querySelector('[data-ae=paste]'),pasteStatus=form.querySelector('.ae-import-status');
  let saving=false,closing=false,frame=0;
  titleInput.value=draft.title;
  const assistantHost=form.querySelector('.ae-ai');
  if(startWithAI){
    assistantHost.classList.add('ae-ai-first');
    form.querySelector('.ae-config').prepend(assistantHost);
  }
  const assistant=mountAnalysisAssistant(assistantHost,{
    notes,
    charts:charts.map(presentChart),
    startWithAI,
    getDraft(){
      const entered=draft.rows.filter(row=>row.label.trim()||row.value.trim());
      const rows=validRows(entered);
      if(rows.length!==entered.length)throw new Error(t('请填完整每行的名称和数值。','Complete each row’s name and value.'));
      return {
        kind:'table',id:matchesSource(rows,originalRows)?initial?.id:undefined,
        title:draft.title.trim()||t('当前表格','Current table'),rows,
        example:matchesSource(rows)&&Boolean(draft.source?draft.source.example:initial?.sample),
      };
    },
    onApply(chart,source){
      if(saving||closing)return;
      draft.title=chart.title;
      titleInput.value=chart.title;
      draft.type=chart.type;
      form.querySelector(`[name="chart-kind"][value="${chart.type}"]`).checked=true;
      draft.rows=chart.rows.map(row=>({label:row.label,value:String(row.value)}));
      draft.source=source;
      sourceRows=validRows(draft.rows);
      rowFields();
      clearError();
      updatePreview();
    },
    renderPreview:chart=>renderChart(chart,{animate:false}),
  });
  function updatePreview() {
    if(frame)cancelAnimationFrame(frame);
    frame=0;
    const valid=validRows(draft.rows),count=valid.length;
    form.querySelector('[data-count]').textContent=chartDataCount(count);
    form.querySelector('.ae-live').innerHTML=renderChart({type:draft.type,rows:valid,palette:draft.palette},{animate:false});
    const hasSource=Boolean(draft.source?.title)&&matchesSource(valid);
    sourceLabel.hidden=!hasSource;
    if(hasSource) {
      const kind=draft.source.kind==='note'?t('笔记','Note'):draft.source.example?t('示例表格','Sample table'):t('表格','Table');
      sourceLabel.textContent=kind+' · '+draft.source.title;
    }
    const donutOption=form.querySelector('[value=donut]');
    const incompatible=!canUseChart('donut',valid);
    donutOption.disabled=incompatible&&!donutOption.checked;
    donutOption.closest('label').title=incompatible?t('环形图需要非负数据，且至少一项大于 0。','A donut needs non-negative values and at least one value above zero.'):'';
    for(const thumb of form.querySelectorAll('[data-thumb]')){
      thumb.innerHTML=renderChart({type:thumb.dataset.thumb,rows:valid,palette:draft.palette},{compact:true,animate:false});
    }
  }
  function previewSoon(){if(!frame)frame=requestAnimationFrame(updatePreview);}
  function rowFields(){
    if(!draft.rows.length){rowsEl.innerHTML=`<p class="ae-no-rows">${t('暂无数据行','No rows yet')}</p>`;return;}
    rowsEl.innerHTML=draft.rows.map((_,i)=>`<div class="ae-row" data-idx="${i}"><input data-field="label" autocomplete="off" aria-label="${t(`第 ${i+1} 行名称`,`Row ${i+1} name`)}" placeholder="${t('项目名称','Item name')}" required><input data-field="value" autocomplete="off" aria-label="${t(`第 ${i+1} 行数值`,`Row ${i+1} value`)}" placeholder="0" required><button type="button" class="ae-delete" data-ae="delete" aria-label="${t(`删除第 ${i+1} 行`,`Remove row ${i+1}`)}">${chartGlyph('remove',16)}</button></div>`).join('');
    for(const row of rowsEl.children) {
      const item=draft.rows[Number(row.dataset.idx)];
      row.querySelector('[data-field=label]').value=item.label;
      row.querySelector('[data-field=value]').value=item.value;
    }
  }
  function clearError(){
    error.hidden=true;error.textContent='';
    form.querySelector('[aria-invalid=true]')?.removeAttribute('aria-invalid');
  }
  function setPaste(open) {
    pasteBox.hidden=!open;pasteToggle.setAttribute('aria-expanded',String(open));pasteStatus.textContent='';
    if(open)pasteInput.focus();
    else {pasteInput.value='';pasteToggle.focus();}
  }
  function showError(message,field){
    error.textContent=message;error.hidden=false;
    if(field){field.setAttribute('aria-invalid','true');field.focus();}
  }
  function close() {if(!closing){closing=true;closePanel(dialog);}}
  form.addEventListener('input',e=>{
    const field=e.target;
    clearError();
    if(field===titleInput){draft.title=field.value;assistant.draftChanged();return;}
    if(field.name==='chart-kind'){
      draft.type=field.value;
      previewSoon();
    }
    if(field.name==='chart-palette'){
      draft.palette=chartPalette(field.value);
      previewSoon();
    }
    if(field.dataset.field){
      const row=draft.rows[Number(field.closest('.ae-row').dataset.idx)];
      row[field.dataset.field]=field.value;
      assistant.draftChanged();
      previewSoon();
    }
  });
  form.addEventListener('click',e=>{
    const btn=e.target.closest('[data-ae]');if(!btn||saving||closing)return;
    if(btn.dataset.ae==='cancel'){close();return;}
    clearError();
    if(btn.dataset.ae==='paste'){setPaste(pasteBox.hidden);return;}
    if(btn.dataset.ae==='unpaste'){setPaste(false);return;}
    if(btn.dataset.ae==='apply-paste'){
      try {
        const imported=pastedRows(pasteInput.value);
        draft.rows=draft.rows.filter(row=>row.label.trim()||row.value.trim()).concat(imported);
        assistant.draftChanged();
        rowFields();setPaste(false);pasteStatus.textContent=t(`已添加 ${imported.length} 行。`,`Added ${imported.length} ${imported.length===1?'row':'rows'}.`);
      } catch(err){showError(err.message,pasteInput);return;}
    }
    if(btn.dataset.ae==='add'){
      draft.rows.push({label:'',value:''});rowFields();
      rowsEl.lastElementChild.querySelector('input').focus();
    }
    if(btn.dataset.ae==='delete'){
      const idx=Number(btn.closest('.ae-row').dataset.idx);
      draft.rows.splice(idx,1);rowFields();
      assistant.draftChanged();
      (rowsEl.querySelectorAll('[data-field=label]')[Math.min(idx,draft.rows.length-1)]||form.querySelector('[data-ae=add]')).focus();
    }
    previewSoon();
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(saving||closing)return;
    clearError();
    if(!pasteBox.hidden&&pasteInput.value.trim()){showError(t('请先添加粘贴的数据，或取消粘贴。','Add the pasted rows or cancel the paste.'),pasteInput);return;}
    const title=draft.title.trim();
    if(!title){showError(t('请填写分析名称。','Enter a chart name.'),titleInput);return;}
    if(!draft.rows.length){showError(t('至少添加一行数据。','Add at least one data row.'),form.querySelector('[data-ae=add]'));return;}
    for(let i=0;i<draft.rows.length;i++){
      const row=draft.rows[i],el=rowsEl.children[i];
      if(!row.label.trim()){showError(t(`请填写第 ${i+1} 行名称。`,`Enter a name for row ${i+1}.`),el.querySelector('[data-field=label]'));return;}
      if(!Number.isFinite(numberOf(row.value))){showError(t(`第 ${i+1} 行需要填写有限数字。`,`Enter a finite number for row ${i+1}.`),el.querySelector('[data-field=value]'));return;}
    }
    if(!canUseChart(draft.type,draft.rows)){showError(t('环形图需要非负数据，且至少一项大于 0。','A donut needs non-negative values and at least one value above zero.'));return;}
    // Keep the source text for unchanged sample fields so they can follow the display language.
    const retained={title:Boolean(seeded.title&&title===visible.title),rows:draft.rows.map(row=>row.label.trim()===row.original?.visible)};
    const rows=draft.rows.map((row,i)=>({label:retained.rows[i]?row.original.raw:row.label.trim(),value:numberOf(row.value)}));
    const data={title:retained.title?initial.title:title,type:draft.type,palette:draft.palette,rows};
    if(retained.title||retained.rows.some(Boolean))data.seeded=retained;
    const displayedRows=validRows(draft.rows);
    if(draft.source&&matchesSource(displayedRows))data.source=draft.source;
    saving=true;submit.disabled=true;
    try {await onSave(data);close();}
    catch {showError(t('保存失败，数据仍保留在编辑器中，请重试。','Saving failed. Your data is still in the editor. Try again.'));}
    finally {saving=false;submit.disabled=false;}
  });
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!saving)close();});
  dialog.addEventListener('click',e=>{if(e.target===dialog&&!saving)close();});
  dialog.addEventListener('close',()=>{
    assistant.dispose();
    cancelAnimationFrame(frame);
    if(currentEditor===dialog)currentEditor=null;
    dialog.remove();
    if(trigger?.isConnected)trigger.focus({preventScroll:true});
  },{once:true});
  rowFields();updatePreview();
  document.body.append(dialog);currentEditor=dialog;
  dialog.showModal();openPanel(dialog,trigger);
  if(startWithAI)assistant.focus();
  else if(window.matchMedia('(min-width:661px)').matches)titleInput.focus({preventScroll:true});
  return dialog;
}
