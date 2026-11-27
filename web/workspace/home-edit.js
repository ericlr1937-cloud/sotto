import {icon} from '../icons.js';
import {t} from './locale.js';
import {animateElement, motionAllowed} from '../pulse/motion.js';

const key = 'sotto.workspace.home.v2';
const previousKey = 'sotto.workspace.cards.v1';
const names = {
  mask:t('语音设备','Voice devices'), feature:t('重点图表','Featured chart'), team:t('团队','Team'),
  primary:t('工作记录','Workspace activity'), assistant:'Sotto AI',
  recent:t('最近工作','Recent work'), shelf:t('图表库','Chart library'), usage:t('Token 用量','Token usage'),
};
const catalog = Object.keys(names);
function read() {
  let data, legacy;
  try {
    data = JSON.parse(localStorage.getItem(key));
    legacy = JSON.parse(localStorage.getItem(previousKey));
  } catch {}
  const known = ids => Array.isArray(ids) ? [...new Set(ids.filter(id => catalog.includes(id)))] : [];
  const order = data?.order;
  return {
    order:[...new Set([...known(order),...catalog])], hidden:known(data?.hidden),
    primary:(data?.primary ?? legacy?.primary) === 'note' ? 'note' : 'inventory',
    team:(data?.team ?? legacy?.team) === 'people' ? 'people' : 'thread',
  };
}
const editIcon = '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h5m4 0h3M4 14h2m4 0h6M9 4v4m-3 4v4"/></svg>';
const button = (act,text,title,cls='') => '<button type="button" data-home="'+act+'" title="'+title+'" aria-label="'+title+'" class="'+cls+'">'+text+'</button>';
const focus = node => node?.focus({preventScroll:true});
const removeLabel = t('移除','Remove');
const libraryLabel = t('卡片库','Widgets');
const widgetKeys = 'ArrowUp ArrowDown ArrowLeft ArrowRight';
const reorderHint = t('用方向键调整卡片顺序','Use the arrow keys to reorder this card');

export function createHomeEditor(pane, redraw, toast) {
  let state=read(), editing=false, pending=null, grab=null, cancelClick=false, animation=0;
  const grid = () => pane.querySelector('.ws-board');
  const widget = id => grid()?.querySelector('[data-widget="'+id+'"]');
  const visible = () => state.order.filter(id => !state.hidden.includes(id));
  const removeControl = id => button('hide:'+id,removeLabel,removeLabel+' · '+names[id],'wh-remove');
  function render(widgets) {
    const ids=visible();
    const cards=ids.map(id=>{
      const attributes=editing?' tabindex="0" role="group" aria-label="'+names[id]+'" aria-keyshortcuts="'+widgetKeys+'" aria-description="'+reorderHint+'"':'';
      return '<div class="ws-widget" data-widget="'+id+'"'+attributes+'>'+(editing?removeControl(id):'')+
        '<div class="wh-content"'+(editing?' inert':'')+'>'+widgets[id]()+'</div></div>';
    }).join('');
    return '<div class="ws-board"'+(editing?' data-editing':'')+'>'+cards+'</div>'+
      (ids.length?'':'<div class="wh-empty">'+button(editing?'library':'add',icon('plus',18)+t('添加卡片','Add widgets'),t('添加卡片','Add widgets'))+'</div>');
  }
  function toolbar() {
    if (!editing) return button('edit',editIcon+t('编辑首页','Edit Home'),t('编辑首页','Edit Home'),'ws-white');
    return button('cancel',t('取消','Cancel'),t('取消编辑','Cancel edits'),'wh-cancel')+
      button('library',libraryLabel,libraryLabel,'ws-white')+
      button('done',t('完成','Done'),t('完成编辑','Done editing'),'ws-black');
  }
  function begin(id) {
    if(editing)return;
    state=read();editing=true;
    if(id && grid()){
      // Touch events stay attached to the original element until the finger lifts.
      // Enter editing in place so the first long press can continue into a drag.
      const board=grid(),cards=Array.from(board.children);
      board.dataset.editing='';
      cards.forEach(card=>{
        const key=card.dataset.widget;
        card.tabIndex=0;card.setAttribute('role','group');card.setAttribute('aria-label',names[key]);
        card.setAttribute('aria-keyshortcuts',widgetKeys);card.setAttribute('aria-description',reorderHint);
        card.querySelector('.wh-content').inert=true;
        card.insertAdjacentHTML('afterbegin',removeControl(key));
      });
      pane.querySelector('.ws-home-actions').innerHTML=toolbar();
    } else redraw();
    focus(widget(id)||pane.querySelector('[data-home="done"]'));
  }
  function finish(save) {
    stopPointer();editing=false;
    if (save) {
      try {localStorage.setItem(key,JSON.stringify(state));}
      catch {toast(t('本次布局只在当前页面生效。','This layout will last for this visit.'));}
    } else state=read();
    redraw();focus(pane.querySelector('[data-home="edit"]'));
  }
  function move(id,target) {
    const index=state.order.indexOf(target);
    if (index===-1 || id===target) return;
    const before=new Map();
    if(motionAllowed())for(const card of grid().children)before.set(card.dataset.widget,card.getBoundingClientRect());
    state.order.splice(state.order.indexOf(id),1);
    state.order.splice(index,0,id);
    redraw();focus(widget(id));
    for(const [key,from] of before){
      const card=widget(key), to=card.getBoundingClientRect(), dx=from.left-to.left, dy=from.top-to.top;
      if(Math.abs(dx)+Math.abs(dy)>4)animateElement(card,[{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'none'}],{duration:225});
    }
  }
  function openLibrary() {
    const dialog=document.createElement('dialog');
    dialog.className='ws-layout-picker wh-library';
    dialog.setAttribute('aria-labelledby','wh-library-title');
    const checkbox = id => '<label class="wh-library-row"><span>'+names[id]+'</span><input type="checkbox" name="widgets" value="'+id+'"'+(!state.hidden.includes(id)?' checked':'')+'></label>';
    const choice=(name,value,label) => '<label><input type="radio" name="'+name+'" value="'+value+'"'+(state[name]===value?' checked':'')+'><span>'+label+'</span></label>';
    dialog.innerHTML='<form method="dialog"><header><h2 id="wh-library-title">'+t('卡片库','Widget library')+'</h2><button type="button" data-close class="ws-round" aria-label="'+t('关闭','Close')+'">'+icon('x',16)+'</button></header>'+
      '<fieldset class="wh-library-list"><legend>'+t('显示在首页','Show on Home')+'</legend>'+state.order.map(checkbox).join('')+'</fieldset>'+
      '<fieldset class="wh-variants"><legend>'+names.primary+'</legend><div>'+choice('primary','inventory',t('分类环图','Activity ring'))+choice('primary','note',t('最近笔记','Latest note'))+'</div></fieldset>'+
      '<fieldset class="wh-variants"><legend>'+names.team+'</legend><div>'+choice('team','thread',t('群聊预览','Group preview'))+choice('team','people',t('成员头像','Members'))+'</div></fieldset>'+
      '<button class="ws-apply" value="apply">'+t('应用','Apply')+'</button></form>';
    pane.append(dialog);
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
    dialog.addEventListener('close',()=>{
      if(dialog.returnValue==='apply'){
        const form=new FormData(dialog.querySelector('form'));
        state.hidden=catalog.filter(id=>!form.getAll('widgets').includes(id));
        state.primary=form.get('primary');state.team=form.get('team');
        redraw();
      }
      dialog.remove();focus(pane.querySelector('[data-home="library"]'));
    },{once:true});
    dialog.showModal();
  }
  pane.addEventListener('click',event=>{
    if(cancelClick && event.target.closest('.ws-board')){
      event.preventDefault();event.stopImmediatePropagation();return;
    }
    const button=event.target.closest('[data-home]');
    if(!button)return;
    const [action,id]=button.dataset.home.split(':');
    if(action==='edit'){begin();return;}
    if(action==='add'){begin();openLibrary();return;}
    if(!editing)return;
    if(action==='done'||action==='cancel'){finish(action==='done');return;}
    if(action==='library'){openLibrary();return;}
    if(action!=='hide')return;
    const ids=visible(), index=ids.indexOf(id);
    if(index<0)return;
    state.hidden.push(id);redraw();
    focus(widget(ids[index+1]||ids[index-1])||pane.querySelector('[data-home="library"]'));
  },true);
  pane.addEventListener('keydown',event=>{
    if(!editing||pane.querySelector('dialog:modal'))return;
    if(event.key==='Escape'){event.preventDefault();finish(false);return;}
    const id=event.target.dataset.widget;
    if(!id)return;
    const dir={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[event.key];
    if(dir){event.preventDefault();const ids=visible();move(id,ids[ids.indexOf(id)+dir]);}
  });

  function stopPointer() {
    if(pending?.timer)clearTimeout(pending.timer);
    pending=null;
    if(grab){
      if(pane.hasPointerCapture(grab.pointerId))pane.releasePointerCapture(grab.pointerId);
      const el=widget(grab.id);
      if(el){el.classList.remove('wh-dragging');el.style.removeProperty('transform');}
      grid()?.querySelector('.wh-target')?.classList.remove('wh-target');
      grab=null;cancelAnimationFrame(animation);animation=0;
    }
  }
  function track() {
    if(!grab)return;
    const el=widget(grab.id);
    if(!el){stopPointer();return;}
    const dy=grab.y-grab.startY+window.scrollY-grab.scroll;
    el.style.transform='translate('+Math.round(grab.x-grab.startX)+'px,'+Math.round(dy)+'px) scale(1.018)';
    const under=document.elementsFromPoint(grab.x,grab.y).map(n=>n.closest('[data-widget]')).find(n=>n&&n!==el);
    if(under && under.dataset.widget!==grab.target){
      grid().querySelector('.wh-target')?.classList.remove('wh-target');
      under.classList.add('wh-target');grab.target=under.dataset.widget;
    } else if(!under){
      grid().querySelector('.wh-target')?.classList.remove('wh-target');grab.target=null;
    }
    const edge=Math.min(68,innerHeight*.1), scroll=grab.y<edge?-10:grab.y>innerHeight-edge?10:0;
    if(scroll && grab.moved)window.scrollBy(0,scroll);
    animation=requestAnimationFrame(track);
  }
  function startGrab(info) {
    const el=widget(info.id);
    if(!el)return;
    grab={...info,x:info.startX,y:info.startY,scroll:window.scrollY,target:null,moved:false};
    el.classList.add('wh-dragging');pane.setPointerCapture(info.pointerId);
    animation=requestAnimationFrame(track);
  }
  pane.addEventListener('pointerdown',event=>{
    if(event.button!==0||!event.isPrimary || event.target.closest('input,textarea,select,[data-home]'))return;
    const el=event.target.closest('[data-widget]');
    if(!el)return;
    stopPointer();
    const info={id:el.dataset.widget,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY};
    if(editing){event.preventDefault();startGrab(info);return;}
    pending=info;
    info.timer=setTimeout(()=>{
      if(pending!==info)return;
      pending=null;cancelClick=true;begin(info.id);startGrab(info);
    },470);
  });
  window.addEventListener('pointermove',event=>{
    if(pending?.pointerId===event.pointerId && Math.hypot(event.clientX-pending.startX,event.clientY-pending.startY)>9)stopPointer();
    if(grab?.pointerId===event.pointerId){
      grab.x=event.clientX;grab.y=event.clientY;
      if(Math.hypot(grab.x-grab.startX,grab.y-grab.startY)>5)grab.moved=true;
    }
  });
  function release(event) {
    if(pending?.pointerId===event.pointerId){stopPointer();return;}
    if(grab?.pointerId!==event.pointerId)return;
    const {id,moved}=grab;
    const target=document.elementsFromPoint(event.clientX,event.clientY).map(n=>n.closest('[data-widget]')).find(n=>n&&n.dataset.widget!==id)?.dataset.widget;
    stopPointer();cancelClick=true;
    if(event.type==='pointerup'&&moved&&target)move(id,target);
    setTimeout(()=>{cancelClick=false;},0);
  }
  window.addEventListener('pointerup',release);
  window.addEventListener('pointercancel',release);
  pane.addEventListener('contextmenu',e=>{if(e.target.closest('[data-widget]'))e.preventDefault();});
  pane.addEventListener('dragstart',e=>{if(e.target.closest('[data-widget]'))e.preventDefault();});
  pane.addEventListener('touchmove',e=>{if(grab && e.cancelable)e.preventDefault();},{capture:true,passive:false});
  return {
    render,toolbar,get state(){return state;},get editing(){return editing;},
    leave(){stopPointer();cancelClick=false;if(editing){editing=false;state=read();}},
    sync(changed){if(!editing && [key,previousKey,null].includes(changed)){state=read();return true;}return false;},
  };
}
