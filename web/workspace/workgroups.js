import {t} from './locale.js';
import {createWorkgroup, getStorageWarning, loadContent, moveConversationToWorkgroup,
  presentContent, removeWorkgroup, renameWorkgroup, workgroupNameMaxLength} from './content-data.js';

const cancelLabel = t('取消','Cancel');
export const unassignedLabel = t('未分组','Unassigned');

export function openWorkgroupDialog(trigger, {groupId, conversationId, onChange}) {
  const data = presentContent(loadContent());
  const group = data.workgroups.find(item=>item.id===groupId);
  const conversation = data.conversations.find(item=>item.id===conversationId);
  if ((groupId && !group) || (conversationId && !conversation)) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'wg-dialog';
  dialog.setAttribute('aria-labelledby','wg-title');
  dialog.innerHTML = '<form><h2 id="wg-title"></h2><label for="wg-field"></label><p class="wg-confirm" hidden></p><p class="wg-feedback" role="status"></p><div class="wg-actions"><button type="button" class="wg-remove"></button><button type="button" class="wg-cancel"></button><button type="submit" class="wg-save"></button></div></form>';
  (trigger.closest('dialog') || document.body).append(dialog);
  const form = dialog.querySelector('form');
  const title = dialog.querySelector('h2');
  const label = dialog.querySelector('label');
  const explanation = dialog.querySelector('.wg-confirm');
  const feedback = dialog.querySelector('.wg-feedback');
  const remove = dialog.querySelector('.wg-remove');
  const cancel = dialog.querySelector('.wg-cancel');
  const save = dialog.querySelector('.wg-save');
  const control = document.createElement(conversation?'select':'input');
  control.id = 'wg-field';
  label.after(control);
  cancel.textContent = cancelLabel;
  dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});},{once:true});
  cancel.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',event=>{if(save.disabled)event.preventDefault();});

  let deleting = false;
  remove.hidden = !group;
  if (conversation) {
    title.textContent = t('移动到工作组','Move to workgroup');
    label.textContent = t('工作组','Workgroup');
    control.append(new Option(unassignedLabel,''),...data.workgroups.map(item=>new Option(item.name,item.id)));
    control.value = conversation.workgroupId || '';
    save.textContent = t('移动','Move');
  } else {
    title.textContent = group?t('管理工作组','Manage workgroup'):t('新建工作组','New workgroup');
    label.textContent = t('工作组名称','Workgroup name');
    control.type = 'text';
    control.maxLength = workgroupNameMaxLength;
    control.required = true;
    control.autocomplete = 'off';
    control.value = group?.name || '';
    save.textContent = group?t('保存','Save'):t('创建','Create');
    remove.textContent = t('删除工作组','Delete workgroup');
    remove.addEventListener('click',()=>{
      deleting = true;
      control.required = false;
      control.hidden = label.hidden = remove.hidden = true;
      feedback.textContent = '';
      explanation.hidden = false;
      explanation.textContent = t(`删除「${group.name}」后，组内会话会移到「未分组」。`,`Chats in “${group.name}” will move to Unassigned.`);
      title.textContent = t('删除工作组','Delete workgroup');
      save.textContent = t('确认删除','Delete');
      cancel.focus();
    });
  }
  control.addEventListener('input',()=>{feedback.textContent='';});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(save.disabled)return;
    const value = control.value.trim();
    if (!conversation && !deleting && !value) {
      feedback.textContent = t('请输入工作组名称。','Enter a workgroup name.');
      control.focus();
      return;
    }
    form.querySelectorAll('button').forEach(button=>{button.disabled=true;});
    try {
      let snapshot;
      if (conversation) snapshot = await moveConversationToWorkgroup(conversationId,value || null);
      else if (deleting) snapshot = await removeWorkgroup(groupId);
      else if (group) snapshot = await renameWorkgroup(groupId,value);
      else snapshot = await createWorkgroup(value);
      const nextGroup = !conversation && !group ? snapshot.workgroups.at(-1)?.id : groupId;
      dialog.close();
      onChange?.(snapshot,{created:!conversation && !group,removed:deleting,groupId:nextGroup,warning:getStorageWarning()});
    } catch (error) {
      feedback.textContent = error.message || t('未能保存，请重试。','Could not save. Try again.');
    } finally {
      form.querySelectorAll('button').forEach(button=>{button.disabled=false;});
    }
  });
  dialog.showModal();
  control.focus();
}
