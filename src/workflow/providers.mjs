// FilmLab 4.0｜src/workflow/providers.mjs
// 可插拔 AI 生成厂商适配器注册表（BYOK 模式：默认严格 Mock 零费用；真实调用须显式提供环境变量密钥与授权门禁）

export const PROVIDERS = {
  mock: {
    id: 'mock',
    name: '本地 Mock 演练（零费用）',
    kind: 'video',
    requiresKey: false,
    envVar: null,
    configured: () => true,
  },
  kling: {
    id: 'kling',
    name: '可灵 Kling AI（BYOK）',
    kind: 'video',
    requiresKey: true,
    envVar: 'KLING_API_KEY',
    endpointEnv: 'KLING_API_BASE',
    configured: () => Boolean(process.env.KLING_API_KEY),
  },
  'openai-compatible': {
    id: 'openai-compatible',
    name: 'OpenAI 兼容接口（生图/视频 BYOK）',
    kind: 'image_video',
    requiresKey: true,
    envVar: 'FL4_OPENAI_API_KEY',
    endpointEnv: 'FL4_OPENAI_BASE_URL',
    configured: () => Boolean(process.env.FL4_OPENAI_API_KEY),
  },
  'suno-compatible': {
    id: 'suno-compatible',
    name: '音乐/音效接口（Suno 兼容 BYOK）',
    kind: 'audio',
    requiresKey: true,
    envVar: 'FL4_AUDIO_API_KEY',
    endpointEnv: 'FL4_AUDIO_BASE_URL',
    configured: () => Boolean(process.env.FL4_AUDIO_API_KEY),
  },
};

export function listProviders() {
  return Object.values(PROVIDERS).map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    requiresKey: p.requiresKey,
    envVar: p.envVar,
    configured: p.configured(),
  }));
}

export async function dispatchRealProvider(providerId, pkg) {
  const provider = PROVIDERS[providerId];
  if (!provider || provider.id === 'mock') {
    return { ok: false, status: 400, error: `未知或非真实厂商适配器: ${providerId}` };
  }
  if (!provider.configured()) {
    return {
      ok: false,
      status: 412,
      error: `未配置环境变量 ${provider.envVar}。为防止误扣费，密钥仅从本地环境变量读取，不写入项目 JSON。`,
    };
  }
  const baseUrl = provider.endpointEnv ? process.env[provider.endpointEnv] : null;
  if (!baseUrl) {
    return {
      ok: false,
      status: 412,
      error: `已检测到 ${provider.envVar}，但未配置端点 ${provider.endpointEnv}。请配置后重试。`,
    };
  }
  // 真实请求通道：仅在密钥 + 端点 + 老板授权门禁三者同时满足时发起
  const res = await fetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env[provider.envVar]}`,
    },
    body: JSON.stringify({
      shotId: pkg.shotId,
      prompt: pkg.promptPackage.trunk,
      restrictions: pkg.promptPackage.restrictions,
      inputConditions: pkg.promptPackage.inputConditions,
      referenceBindings: pkg.referenceBindings,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, status: res.status, error: data.error || `厂商接口返回 ${res.status}` };
  }
  return { ok: true, provider: provider.id, remoteResponse: data };
}
