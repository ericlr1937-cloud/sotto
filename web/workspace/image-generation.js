import {t} from './locale.js';

const api = '/api/ai/images';
const imagePath = /^\/api\/ai\/images\/[0-9a-f]{32}\.webp$/;
const errors = {
  image_invalid_prompt: t('请输入图片描述。','Enter an image description.'),
  image_cloud_consent_required: t('请从生图页面重新提交。','Submit the request again from the Images page.'),
  image_invalid_options: t('请重新选择模型、画幅和质量。','Choose the model, aspect ratio, and quality again.'),
  image_busy: t('已有一张图正在生成，请稍后再试。','An image is already generating. Try again shortly.'),
  image_storage_unavailable: t('无法读取或保存本机图片。','Could not access images on this Mac.'),
  profile_local_required: t('请在 Mac 上打开 Sotto 使用生图。','Open Sotto on your Mac to generate images.'),
  openai_not_configured: t('请先在 AI 配置中设置 OpenAI 密钥。','Set an OpenAI key in AI settings first.'),
  openai_invalid_key: t('OpenAI 密钥已失效，请在 AI 配置中更新。','Update the OpenAI key in AI settings.'),
  openai_model_unavailable: t('当前账号无法使用所选模型，可以试试另一款。','This model is unavailable to your account. Try another model.'),
  openai_access_denied: t('OpenAI 拒绝了此次请求，请检查项目的模型权限与组织验证。','OpenAI denied the request. Check project model access and organization verification.'),
  openai_model_rejected: t('OpenAI 未接受这次请求，请检查描述或换一个模型。','OpenAI rejected this request. Review the description or choose another model.'),
  openai_insufficient_quota: t('OpenAI API 额度不足。','Your OpenAI API quota is exhausted.'),
  openai_rate_limited: t('请求太频繁，请稍后再试。','Too many requests. Try again shortly.'),
  openai_timeout: t('OpenAI 生成超时，请稍后重试。','OpenAI timed out. Try again shortly.'),
  openai_unavailable: t('暂时无法连接 OpenAI。','Could not reach OpenAI.'),
  invalid_model_output: t('OpenAI 没有返回可读取的图片。','OpenAI did not return a readable image.'),
};

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function field(name, label, control) {
  const node = element('label', 'ai-workspace-field si-field');
  const caption = element('span', '', label);
  caption.id = 'sotto-image-' + name;
  control.setAttribute('aria-labelledby', caption.id);
  node.append(caption);
  if (control.tagName === 'SELECT') {
    const wrapper = element('span', 'set-profile-select');
    wrapper.append(control);
    node.append(wrapper);
  } else {
    node.append(control);
  }
  return node;
}

function select(options = []) {
  const node = element('select');
  node.append(...options.map(([value, label]) => new Option(label, value)));
  return node;
}

export function mountImageGeneration(panel) {
  const controller = new AbortController();
  const {signal} = controller;
  const title = element('h1', '', t('生图','Images'));
  const header = element('header', 'set-profile-heading ai-workspace-heading');
  const heading = element('div');
  const providerStatus = element('p', '', t('正在读取 OpenAI 配置…','Loading OpenAI settings…'));
  const setup = element('a', 'si-link', t('打开 AI 配置', 'Open AI settings'));
  setup.href = '#ai-config';
  setup.hidden = true;
  heading.append(title, providerStatus);
  header.append(heading, setup);
  panel.append(header);

  const form = element('form', 'si-form');
  const fields = element('fieldset', 'si-fields');
  const prompt = element('textarea');
  prompt.required = true;
  prompt.maxLength = 8000;
  prompt.rows = 5;
  prompt.placeholder = t('例如：暖白工作台上的磨砂耳机，侧光，留白构图。','For example, matte headphones on a warm white desk, with side lighting and generous negative space.');
  const model = select();
  const sizes = select([
    ['1024x1024', t('方形 · 1:1','Square · 1:1')],
    ['1536x1024', t('横向 · 3:2','Landscape · 3:2')],
    ['1024x1536', t('纵向 · 2:3','Portrait · 2:3')],
  ]);
  const quality = select([['low',t('低','Low')], ['medium',t('中','Medium')], ['high',t('高','High')]]);
  quality.value = 'medium';
  const options = element('div', 'si-options');
  options.append(
    field('model', t('模型','Model'), model),
    field('size', t('画幅','Aspect ratio'), sizes),
    field('quality', t('质量','Quality'), quality),
  );
  const footer = element('div', 'si-form-footer');
  const consent = element('p', '', t('使用 OpenAI 在云端生成图片，图片保存在这台 Mac。','OpenAI generates the image in the cloud. The image is saved on this Mac.'));
  consent.id = 'sotto-image-consent';
  const generate = element('button', 'set-profile-primary', t('生成图片','Generate image'));
  generate.type = 'submit';
  generate.setAttribute('aria-describedby', consent.id);
  footer.append(consent, generate);
  fields.append(field('prompt', t('图片描述','Image description'), prompt), options, footer);
  fields.disabled = true;
  form.append(fields);

  const stage = element('section', 'si-stage');
  stage.setAttribute('aria-label',t('图片预览','Image preview'));
  const preview = element('div', 'si-preview');
  const empty = element('div', 'si-empty');
  empty.append(element('span','',t('生成后在这里预览','Your image will appear here')));
  const resultImage = element('img');
  resultImage.hidden = true;
  resultImage.alt = t('OpenAI 生成的图片','Image generated by OpenAI');
  resultImage.decoding = 'async';
  const stageFooter = element('div', 'si-stage-footer');
  const resultLabel = element('span', '', t('最近生成','Latest image'));
  const download = element('a', 'si-link', t('下载 WebP','Download WebP'));
  stageFooter.hidden = true;
  stageFooter.append(resultLabel, download);
  preview.append(resultImage, empty);
  stage.append(preview, stageFooter);
  const layout = element('div','si-layout');
  layout.append(form, stage);
  const status = element('p','ai-workspace-status si-status');
  status.setAttribute('role','status');
  form.append(status);
  panel.append(layout);

  let configured = false;
  function displayImage(result, label = '') {
    if (!imagePath.test(result?.url)) return;
    resultImage.src = result.url;
    resultImage.hidden = false;
    empty.hidden = true;
    if (label) resultLabel.textContent = label;
    download.href = result.url;
    download.download = 'sotto-' + result.url.split('/').pop();
    stageFooter.hidden = false;
  }

  async function request(data) {
    const options = data ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)} : {};
    const response = await fetch(api, {...options, signal});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }

  function showError(error) {
    if (signal.aborted) return;
    status.textContent = errors[error.message] || t('暂时无法完成请求，请稍后重试。','Could not complete the request. Try again shortly.');
    if (['openai_not_configured','openai_invalid_key'].includes(error.message)) setup.hidden = false;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (fields.disabled) return;
    const description = prompt.value.trim();
    if (!description) {
      status.textContent = errors.image_invalid_prompt;
      prompt.focus();
      return;
    }
    const data = {prompt:description,model:model.value,size:sizes.value,quality:quality.value,cloudConsent:true};
    fields.disabled = true;
    stage.setAttribute('aria-busy', 'true');
    status.textContent = t('正在生成图片，可能需要一两分钟。','Generating an image. This may take a minute or two.');
    try {
      const result = await request(data);
      displayImage(result, model.selectedOptions[0]?.label);
      status.textContent = t('图片已保存到本机。','Image saved on this Mac.');
    } catch (error) {
      showError(error);
    } finally {
      fields.disabled = !configured;
      stage.removeAttribute('aria-busy');
    }
  },{signal});

  request().then(value => {
    configured = value.configured;
    model.append(...value.models.map(option=>new Option(option.label,option.id)));
    providerStatus.textContent = configured ? t('OpenAI · 已配置','OpenAI · Configured')
      : t('配置 OpenAI 后即可生成图片。','Configure OpenAI to generate images.');
    setup.hidden = configured;
    fields.disabled = !configured;
    displayImage(value.latest);
  }).catch(error => {
    providerStatus.textContent = 'OpenAI';
    showError(error);
  });
  return () => controller.abort();
}
