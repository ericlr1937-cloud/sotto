import {modelFetch} from './pairing.js';
import {serviceError} from './device-errors.js';
import {getVoiceAudioStatus,getVoiceMicConstraints,refreshVoiceAudio} from './voice-audio.js';
import {selectedVoiceModel} from './voice-settings.js';
import {mountVoiceOrb} from './input-orb.js';
import {t} from './workspace/locale.js';

export function setupDictation({openSheet,closeSheet,icon,notify,addHistory,refreshStatus,getStatus,getEditor,openWritingAssistant}) {
  let pending=null;
  let recordingOrProcessing=()=>false;
  let toggleRecording=()=>{};
  function openDictation(recordImmediately=false) {
    let live=true,recorder=null,stream=null,busy=false;
    let startWhenReady=recordImmediately;
    let disposeOrb;
    const aborter=new AbortController();
    openSheet(t('AI 口述','AI dictation'),'<div id="dictation"></div>',()=>{
      live=false;aborter.abort();
      if(recorder?.state==='recording')recorder.stop();
      release();
      recordingOrProcessing=()=>false;
      toggleRecording=()=>{};
    });
    recordingOrProcessing=()=>busy||recorder?.state==='recording';
    const root=document.querySelector('#dictation');
    function clearOrb(){disposeOrb?.();disposeOrb=null;}
    function showOrb(mode,input=null){
      clearOrb();
      disposeOrb=mountVoiceOrb(root.querySelector('[data-voice-orb]'),mode,input);
    }
    function release(){clearOrb();stream?.getTracks().forEach(t=>t.stop());stream=null;}
    function btn(name,title,glyph,primary=false){return `<button type="button" data-dict="${name}" class="button ${primary?'dark':''}">${icon(glyph,16)}${title}</button>`;}
    function message(text){const el=root.querySelector('[role="status"]');if(el)el.textContent=text;}
    function idle(problem='') {
      clearOrb();
      const status=getStatus();
      if(!status){
        root.innerHTML='<p class="sheet-copy" role="status">'+t('正在读取语音模型…','Checking speech recognition models…')+'</p>';
        refreshStatus().then(()=>{if(live)idle();});
        return;
      }
      if(!status?.transcription) {
        root.innerHTML=status?.canShowPairing||status?.paired
          ? '<p class="sheet-copy">'+t('Mac 上的离线识别模型尚未就绪。','The local speech recognition model on the Mac is unavailable.')+'</p>'
          : `<p class="sheet-copy">${t('与 Mac 配对后，可以在手机上导入录音，使用本地模型转成文字。','Pair with a Mac to import recordings and transcribe them using its local model.')}</p><button data-act="pair-host" class="button dark">${t('配对此 Mac','Pair with a Mac')}</button>`;
        return;
      }
      const importLabel=t('导入录音','Import recording');
      root.innerHTML=`<p class="sheet-copy">${t('用选定的收音设备录一段话，或导入已有录音。识别由 Mac 上的模型完成。','Record with your selected microphone or import a Mandarin recording. The Mac transcribes the audio locally.')}</p><div class="sheet-actions">${btn('record',t('开始录音','Start recording'),'mic',true)}<label class="button file-label">${icon('upload',16)}${importLabel}<input aria-label="${importLabel}" type="file" accept="audio/*,.wav,.m4a,.mp3,.webm,.ogg"></label></div><p role="status" class="sheet-copy"></p>`;
      message(problem);
      root.querySelector('input').onchange=event=>{const file=event.target.files[0];if(file)transcribe(file);};
      if(startWhenReady){startWhenReady=false;void record();}
    }
    function draft() {
      clearOrb();
      const editor=getEditor();
      const canRefineLocally=editor&&getStatus()?.availableEditors?.includes(editor);
      root.innerHTML=`<label class="card-label" for="draft-text">${t('口述草稿','Dictation draft')}</label><textarea class="draft-area" id="draft-text"></textarea><p class="meta" data-draft-model></p><p class="meta">${t('保存后可在「我的」回看。','Saved drafts appear in Me.')}</p><div class="sheet-actions">${btn('save',t('保存到历史','Save to history'),'check',true)}${openWritingAssistant?btn('assistant',t('用 AI 整理','Edit with AI'),'chip'):''}${canRefineLocally?btn('refine',t('本机快速整理','Quick local cleanup'),'chip'):''}${pending.original!==pending.text?btn('restore',t('恢复原文','Restore original'),'document'):''}</div><p role="status" class="sheet-copy"></p>`;
      root.querySelector('[data-draft-model]').textContent=pending.model
        ? (pending.fallback?t('已用备用模型 ','Used backup model '):t('转写模型 ','Transcribed with '))+pending.model : '';
      const field=root.querySelector('textarea');field.value=pending.text;
      field.oninput=()=>{pending.text=field.value;};
    }
    async function transcribe(file) {
      if(busy||!live)return;
      if(!file.size||file.size>24*1024*1024){idle(t('请选择大于 0 且不超过 24 MB 的录音。','Select a nonempty recording up to 24 MB.'));return;}
      busy=true;
      root.innerHTML='<div data-voice-orb aria-hidden="true"></div><p class="sheet-note" role="status">'+t('本地模型正在识别录音…','Transcribing with the local model…')+'</p>';
      showOrb('thinking');
      const fallback=t('识别未完成，请重试。','Transcription failed. Try again.');
      let problem=fallback;
      try {
        const res=await modelFetch('/api/transcribe',{method:'POST',headers:{
          'Content-Type':file.type||'application/octet-stream','X-Voice-Model':selectedVoiceModel(getStatus()),
        },body:file,signal:aborter.signal});
        const data=await res.json();
        if(!res.ok||!data.text){
          problem=serviceError(data.error,res.ok?t('未识别到文字，请换一段清楚的录音。','No speech was recognized. Try a clearer recording.'):fallback);
          throw Error();
        }
        if(!live)return;
        pending={text:data.text,original:data.text,model:data.model,fallback:data.fallback};draft();
      }catch{if(live)idle(problem);}finally{busy=false;}
    }
    async function record(){
      if(busy||recorder?.state==='recording')return;
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){idle(t('此浏览器无法录音，可以导入已有录音。','Recording is unavailable in this browser. You can import audio.'));return;}
      busy=true;root.innerHTML='<p class="sheet-note" role="status">'+t('正在申请麦克风权限…','Requesting microphone access…')+'</p>';
      try {
        stream=await navigator.mediaDevices.getUserMedia({audio:getVoiceMicConstraints()});
        if(!live){release();return;}
        refreshVoiceAudio();
        recorder=new MediaRecorder(stream);
        const chunks=[];
        let failed=false;
        recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
        recorder.onstop=()=>{release();if(live&&!failed)transcribe(new Blob(chunks,{type:recorder.mimeType||'application/octet-stream'}));};
        recorder.onerror=()=>{failed=true;release();if(live)idle(t('录音中断，请检查当前输入设备。','Recording was interrupted. Check your current input device.'));};
        recorder.start(500);
        root.innerHTML=`<div data-voice-orb aria-hidden="true"></div><div class="sheet-note" role="status">${icon('mic',16)} <span data-recording-input></span></div><div class="sheet-actions">${btn('stop',t('结束并转写','Stop and transcribe'),'stop',true)}</div>`;
        showOrb('listening',stream);
        const name=stream.getAudioTracks()[0]?.label || getVoiceAudioStatus().inputLabel || t('系统麦克风','System microphone');
        root.querySelector('[data-recording-input]').textContent=t('正在录音','Recording')+' · '+name;
      }catch(error){release();if(live)idle(error.name==='NotAllowedError'
        ?t('未获麦克风权限。可在浏览器中允许录音，或导入文件。','Allow microphone access in your browser or import a recording.')
        :t('录音设备暂时不可用，可以导入已有录音。','The microphone is unavailable. You can import a recording.'));}
      finally{busy=false;}
    }
    async function refine(){
      if(busy||!pending.text.trim())return;
      busy=true;const text=pending.text;
      root.querySelector('textarea').readOnly=true;
      root.querySelectorAll('button').forEach(b=>b.disabled=true);message(t('本地模型正在整理文字…','Cleaning up the draft with the local model…'));
      const fallback=t('文字整理未完成。','Draft cleanup failed.');
      let problem=fallback;
      try{
        const res=await modelFetch('/api/refine',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,model:getEditor()}),signal:aborter.signal});
        const data=await res.json();
        if(!res.ok||!data.text){problem=serviceError(data.error,fallback);throw Error();}
        if(live){pending.text=data.text;draft();message(t('已整理，可以继续编辑或恢复原文。','Draft cleaned up. You can keep editing or restore the original.'));}
      }catch{if(live){draft();message(problem);}}finally{busy=false;}
    }
    function stop(){
      if(recorder?.state!=='recording')return;
      recorder.stop();
      root.querySelector('button').disabled=true;
    }
    toggleRecording=()=>{
      if(recorder?.state==='recording')stop();
      else if(!busy&&root.querySelector('[data-dict="record"]'))void record();
    };
    root.onclick=event=>{
      switch(event.target.closest('[data-dict]')?.dataset.dict){
        case 'record':record();break;
        case 'stop':stop();break;
        case 'assistant':
          if(pending.text.trim()){closeSheet();openWritingAssistant(pending.text);}
          else message(t('请先输入要整理的文字。','Enter some text to edit.'));
          break;
        case 'refine':refine();break;
        case 'restore':pending.text=pending.original;draft();break;
        case 'save':{
          const text=pending.text.trim();
          if(!text){message(t('请先输入需要保存的文字。','Enter some text before saving.'));return;}
          const stored=addHistory({type:'dictation',title:Array.from(text).slice(0,24).join(''),text,original:pending.original,model:pending.model});
          pending=null;closeSheet();if(stored)notify(t('草稿已保存到「我的」','Draft saved to Me'));break;
        }
      }
    };
    if(pending)draft();else idle();
  }
  openDictation.isBusy=()=>Boolean(pending||recordingOrProcessing());
  openDictation.toggleRecording=()=>toggleRecording();
  return openDictation;
}
