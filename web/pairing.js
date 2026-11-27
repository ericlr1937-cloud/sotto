import { t } from './workspace/locale.js';
import { serviceError } from './device-errors.js';

let token='';
export function modelFetch(path,options={}) {
  let current=token;
  try{current=sessionStorage.getItem('nearvoice.pair')||current;}catch{}
  const headers=new Headers(options.headers);
  if(current)headers.set('Authorization','Bearer '+current);
  return fetch(path,{...options,headers});
}
export function setupPairing({getStatus,refresh,openSheet,closeSheet,notify}) {
  return async function pair(){
    if(getStatus()?.canShowPairing) {
      openSheet(t('在手机上使用本地模型','Use local models on your phone'),`<p class="sheet-copy">${t('手机连入同一 Wi-Fi，在「我的 → 配对此 Mac」输入以下六位码。','Connect your phone to the same Wi-Fi. In Sotto, go to Me → Pair with a Mac and enter this code.')}</p><div id="pair-code" class="pair-code" aria-live="polite">${t('正在读取…','Loading…')}</div><p class="meta">${t('配对码 10 分钟内有效。','The pairing code is valid for 10 minutes.')}</p>`);
      const el=document.querySelector('#pair-code');
      try{const resp=await fetch('/api/pairing');if(!resp.ok)throw Error();el.textContent=(await resp.json()).code;}catch{el.textContent=t('读取失败，请重新打开。','Could not load the code. Reopen this dialog to try again.');}
      return;
    }
    if(getStatus()?.paired){openSheet(t('已配对此 Mac','Paired with this Mac'),'<p class="sheet-copy">'+t('这台设备可以使用 Mac 上的模型进行口述转写和文字整理。配对有效期为 2 小时。','This device can use the Mac’s transcription and draft cleanup models. Pairing lasts 2 hours.')+'</p>');return;}
    openSheet(t('配对此 Mac','Pair with a Mac'),`<form id="pair-form"><label class="card-label" for="pair-input">${t('Mac 上显示的六位配对码','Six-digit code shown on the Mac')}</label><input class="pair-input" id="pair-input" required pattern="[0-9]{6}" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="000000"><p class="sheet-copy">${t('在 Mac 的「我的 → 手机配对」中查看。','On the Mac, go to Me → Pair a phone to see the code.')}</p><button class="button dark" type="submit">${t('确认配对','Pair device')}</button><p role="status" class="sheet-copy"></p></form>`);
    const form=document.querySelector('#pair-form');
    form.onsubmit=async event=>{
      event.preventDefault();const button=form.querySelector('button');button.disabled=true;
      const fallback=t('配对未成功，请重试。','Could not pair with the Mac. Try again.');
      let problem=fallback;
      try {
        const resp=await fetch('/api/pairing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:form.querySelector('input').value})});
        const data=await resp.json();
        if(!resp.ok || !data.token){problem=serviceError(data.error,fallback);throw Error();}
        try{sessionStorage.setItem('nearvoice.pair',data.token);token='';}catch{token=data.token;}
        await refresh();if(form.isConnected){closeSheet();notify(t('配对成功，现在可以导入录音。','Paired. You can now import recordings.'));}
      }catch{form.querySelector('[role="status"]').textContent=problem;}finally{button.disabled=false;}
    };
  };
}
