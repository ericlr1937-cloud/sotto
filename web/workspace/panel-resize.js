export function mountPanelResize(separator,{minimum,maximum,current,change,commit,signal,direction=1}) {
  let drag;
  const sync=()=>{
    separator.setAttribute('aria-valuemin',minimum());
    separator.setAttribute('aria-valuemax',maximum());
    separator.setAttribute('aria-valuenow',current());
  };
  function resize(value) {
    const width=Math.round(Math.min(maximum(),Math.max(minimum(),value)));
    const changed=width!==current();
    if(changed)change(width);
    sync();
    return changed;
  }
  function endDrag() {
    const changed=drag?.changed;
    drag=null;
    separator.removeAttribute('data-resizing');
    if(changed)commit?.(current());
  }
  separator.addEventListener('pointerdown',event=>{
    if(!event.isPrimary || event.button!==0)return;
    event.preventDefault();
    separator.focus({preventScroll:true});
    separator.setPointerCapture(event.pointerId);
    drag={pointer:event.pointerId,x:event.clientX,width:current()};
    separator.setAttribute('data-resizing','');
  },{signal});
  separator.addEventListener('pointermove',event=>{
    if(drag?.pointer===event.pointerId && resize(drag.width+(event.clientX-drag.x)*direction))drag.changed=true;
  },{signal});
  for(const name of ['pointerup','pointercancel','lostpointercapture']) {
    separator.addEventListener(name,event=>{
      if(drag?.pointer===event.pointerId)endDrag();
    },{signal});
  }
  signal?.addEventListener('abort',()=>{
    if(drag && separator.hasPointerCapture(drag.pointer))separator.releasePointerCapture(drag.pointer);
    endDrag();
  },{once:true});
  separator.addEventListener('keydown',event=>{
    const step=event.shiftKey?40:16;
    const targets={ArrowLeft:()=>current()-step*direction,ArrowRight:()=>current()+step*direction,
      Home:minimum,End:maximum};
    if(!Object.hasOwn(targets,event.key))return;
    event.preventDefault();
    if(resize(targets[event.key]()))commit?.(current());
  },{signal});
  sync();
  return sync;
}
