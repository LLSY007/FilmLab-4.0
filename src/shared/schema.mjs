// FilmLab 4.0｜src/shared/schema.mjs (Frozen v1)
// 统一项目数据模型与工厂函数：纯 JSON，严禁 blob: URL、凭据或二进制对象。

import { newId } from './ids.mjs';

export const SCHEMA_VERSION = '4.0.0';

export const CANVAS_NODE_KINDS = [
  'text',
  'image',
  'video',
  'audio',
  'storyboard',
  'script',
  'scene',
  'shot',
  'character',
  'location',
  'prop',
  'prompt',
  'ref',
  'note',
];

export const ASSET_KINDS = ['image', 'video', 'audio', 'blend', 'document', 'other'];

export function nowIso() {
  return new Date().toISOString();
}

export function createEmptyProject(name = '未命名影视项目') {
  const ts = nowIso();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('project'),
    name,
    createdAt: ts,
    updatedAt: ts,
    canvas: {
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: {},
      edges: {},
      groups: {},
    },
    assets: {},
    story: {
      script: null,
      scenes: {},
      shots: {},
      characters: {},
      locations: {},
      props: {},
      prompts: {},
      refs: {},
    },
    tasks: {},
    reviews: {},
    timeline: {
      collapsed: true,
      fps: 24,
      tracks: [],
    },
  };
}
