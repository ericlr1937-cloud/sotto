import {t} from './locale.js';

export const textModelKey='sotto.workspace.text-model.v1';
const openAIPrefix='openai/';
const gatewayPrefix='bridge/';
const claudeCodePrefix='claude-code:';
const profileModelPattern=/^bridge\/@[0-9a-f]{32}\/(.+)$/u;
let providers={};

export function rememberModelProviders(catalog) {
  providers=catalog.modelProviders??{};
}

export function remoteModelProvider(model) {
  if(model.startsWith(openAIPrefix))return 'OpenAI';
  if(model.startsWith(claudeCodePrefix))return 'Claude Code';
  if(model.startsWith(gatewayPrefix))return Object.hasOwn(providers,model)?providers[model]:t('模型网关','model gateway');
  return '';
}

export function shortTextModelLabel(model) {
  if(model.startsWith(claudeCodePrefix)){
    const variant=model.slice(claudeCodePrefix.length);
    return variant.charAt(0).toUpperCase()+variant.slice(1);
  }
  if(model.startsWith(openAIPrefix)){
    const id=model.slice(openAIPrefix.length);
    const codexModel=/^gpt-(\d+(?:\.\d+)?)-(sol|astra|terra|luna)$/.exec(id);
    if(codexModel){
      const [,version,variant]=codexModel;
      return 'GPT-'+version+' '+variant[0].toUpperCase()+variant.slice(1);
    }
    return id;
  }
  const profileModel=profileModelPattern.exec(model);
  return profileModel?.[1]??(model.startsWith(gatewayPrefix)?model.slice(gatewayPrefix.length):model);
}

export function textModelLabel(model) {
  const provider=remoteModelProvider(model);
  const name=shortTextModelLabel(model);
  return provider ? name+' · '+provider : name;
}

export function defaultTextModel(models) {
  let preferred;
  try{preferred=localStorage.getItem(textModelKey);}catch{}
  return models.includes(preferred)?preferred:models.find(model=>!remoteModelProvider(model))??'';
}

export function showTextModels(select, models, preferred=defaultTextModel(models)) {
  const groups=new Map();
  for(const model of new Set(models)){
    const provider=remoteModelProvider(model)||t('本机','On-device');
    if(!groups.has(provider)){
      const group=document.createElement('optgroup');
      group.label=provider;
      groups.set(provider,group);
    }
    groups.get(provider).append(new Option(textModelLabel(model),model));
  }
  const options=[...groups.values()];
  if(!preferred){
    const placeholder=new Option(t('请选择模型','Select a model'),'');
    placeholder.disabled=true;
    options.unshift(placeholder);
  }
  select.replaceChildren(...options);
  select.value=preferred;
}

export const remoteModelErrors={
  openai_consent_required:t('请重新提交请求以继续。','Submit your request again to continue.'),
  openai_not_configured:t('Mac 上尚未配置 OpenAI。','OpenAI is not configured on the Mac.'),
  openai_access_denied:t('OpenAI 拒绝访问。请检查项目和密钥的权限。','OpenAI denied access. Check project and key permissions.'),
  openai_invalid_key:t('OpenAI 密钥无效或已到期。','The OpenAI key is invalid or expired.'),
  openai_model_unavailable:t('当前 OpenAI 项目无法使用此模型。请核对模型 ID 和项目权限。','This OpenAI project cannot use this model. Check the model ID and project permissions.'),
  openai_model_rejected:t('此模型拒绝了当前文本请求。请切换到支持 Responses API 文本输出的模型。','This model rejected the text request. Choose a model that supports text output through the Responses API.'),
  openai_insufficient_quota:t('OpenAI 项目额度不足。','The OpenAI project has insufficient quota.'),
  openai_rate_limited:t('OpenAI 暂时无法处理更多请求，请稍后重试。','OpenAI is limiting requests. Try again shortly.'),
  openai_timeout:t('OpenAI 响应超时，请重试或切换模型。','OpenAI timed out. Retry or switch models.'),
  openai_unavailable:t('暂时无法连接 OpenAI，请重试或切换模型。','Couldn’t reach OpenAI. Retry or switch models.'),
  bridge_not_configured:t('Mac 上尚未配置模型网关。','The model gateway is not configured on the Mac.'),
  bridge_consent_required:t('请重新提交请求以继续。','Submit your request again to continue.'),
  bridge_access_denied:t('模型网关拒绝了访问，请检查授权。','The model gateway denied access. Check its credentials.'),
  bridge_rate_limited:t('模型网关请求过多，请稍后重试。','The model gateway is limiting requests. Try again shortly.'),
  bridge_timeout:t('模型网关响应超时，请重试或切换模型。','The model gateway timed out. Retry or switch models.'),
  bridge_unavailable:t('暂时无法连接模型网关，请重试或切换模型。','Couldn’t reach the model gateway. Retry or switch models.'),
  bridge_model_unavailable:t('模型网关当前没有提供所选模型，请切换模型。','The gateway no longer offers the selected model. Switch models.'),
  invalid_model_output:t('模型的回复无法读取，请重试或切换模型。','The model returned an unreadable response. Retry or switch models.'),
};
