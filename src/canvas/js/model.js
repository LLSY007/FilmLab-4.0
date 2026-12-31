// FilmLab 4.0 · FL4-02 canvas model, aligned with frozen src/shared v1.
// Canvas entities live in project.canvas.{nodes,edges,groups} as dictionaries.
import { newId } from '../../shared/ids.mjs';

export const NODE_SIZES = {
  text: [240, 140],
  image: [360, 240],
  video: [400, 260],
  audio: [340, 120],
  note: [240, 120],
};

export const TYPE_LABEL = {
  text: '文字',
  image: '图片',
  video: '视频',
  audio: '音频',
  note: '文本',
  storyboard: '分镜',
  script: '剧本',
  scene: '场次',
  shot: '镜头',
  character: '角色',
  location: '场景',
  prop: '道具',
  prompt: '提示词',
  ref: '参考',
};

export const MEDIA_KINDS = new Set(['image', 'video', 'audio']);

export function createNode(kind, x, y, extra = {}) {
  const [w, h] = NODE_SIZES[kind] || NODE_SIZES.note;
  const node = {
    id: newId('node'),
    kind,
    title: extra.title || TYPE_LABEL[kind] || kind,
    x: Math.round(x),
    y: Math.round(y),
    w,
    h,
    z: 1,
  };
  if (kind === 'text') node.text = extra.text ?? '';
  else if (extra.text !== undefined) node.text = extra.text;
  if (extra.assetId) node.assetId = extra.assetId;
  if (extra.entityId) node.entityId = extra.entityId;
  return node;
}

export function nodeTitle(node) {
  if (!node) return '';
  if (node.kind === 'text' || node.kind === 'note') {
    const line = (node.text || '').trim().split('\n')[0].trim();
    if (line) return line.length > 18 ? `${line.slice(0, 18)}…` : line;
  }
  if (node.title) return node.title;
  return TYPE_LABEL[node.kind] || node.kind;
}

export function deepClone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function nodeRect(node) {
  return { x: node.x, y: node.y, w: node.w || 240, h: node.h || 140 };
}

export function rectsIntersect(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function boundsOf(nodes) {
  if (!nodes.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    const r = nodeRect(n);
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

// Serialize any value that the frozen schema accepts: plain JSON only.
export function projectSnapshot(project) {
  return deepClone({ canvas: project.canvas, assets: project.assets });
}

export function applyProjectSnapshot(project, snapshot) {
  project.canvas = snapshot.canvas;
  project.assets = snapshot.assets;
}

export function sameSnapshot(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
