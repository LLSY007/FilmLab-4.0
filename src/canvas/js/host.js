// Thin client for the FL4-09 local host (src/host/server.mjs).
export class HostClient {
  async getProject() {
    const res = await fetch('/api/project', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `GET /api/project 失败 (${res.status})`);
    return data;
  }

  async saveProject(project, expectedHead) {
    const res = await fetch('/api/project', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project, expectedHead }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, ...data };
    return { ok: false, status: res.status, error: data.error || `PUT /api/project 失败 (${res.status})` };
  }

  async importMedia(file) {
    const res = await fetch('/api/media/import', {
      method: 'POST',
      headers: { 'X-Filename': encodeURIComponent(file.name || 'upload.bin') },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, ...data };
    return {
      ok: false,
      status: res.status,
      error: data.error || `POST /api/media/import 失败 (${res.status})`,
    };
  }

  async listRevisions() {
    const res = await fetch('/api/revisions', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `GET /api/revisions 失败 (${res.status})`);
    return Array.isArray(data.revisions) ? data.revisions : [];
  }

  async listRevisionDetails() {
    const res = await fetch('/api/revisions', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `GET /api/revisions 失败 (${res.status})`);
    return {
      revisions: Array.isArray(data.revisions) ? data.revisions : [],
      details: Array.isArray(data.details) ? data.details : [],
    };
  }

  async getRevision(rev) {
    const res = await fetch(`/api/revisions/${encodeURIComponent(rev)}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `GET /api/revisions/${rev} 失败 (${res.status})`);
    return data;
  }

  async restoreRevision(revision, expectedHead) {
    const res = await fetch('/api/revisions/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision, expectedHead }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `POST /api/revisions/restore 失败 (${res.status})`);
    return data;
  }

  async getDirector3dScene() {
    const res = await fetch('/api/director3d/scene', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `GET /api/director3d/scene 失败 (${res.status})`);
    return data.scene;
  }

  async syncDirector3dBlender(scene) {
    const res = await fetch('/api/director3d/sync-blender', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scene }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `POST /api/director3d/sync-blender 失败 (${res.status})`);
    return data;
  }

  async renderDirector3dPreviz(scene, camIndex = 0) {
    const res = await fetch('/api/director3d/render-previz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scene, camIndex }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `POST /api/director3d/render-previz 失败 (${res.status})`);
    return data;
  }

  async listWorkflowProviders() {
    const res = await fetch('/api/workflow/providers', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `GET /api/workflow/providers 失败 (${res.status})`);
    return Array.isArray(data.providers) ? data.providers : [];
  }

  async listWorkflowTasks() {
    const res = await fetch('/api/workflow/tasks', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `GET /api/workflow/tasks 失败 (${res.status})`);
    return Array.isArray(data.tasks) ? data.tasks : [];
  }

  async submitWorkflowTask(payload) {
    const res = await fetch('/api/workflow/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...data };
  }

  async exportTimeline(payload) {
    const res = await fetch('/api/timeline/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `POST /api/timeline/export 失败 (${res.status})`);
    return data;
  }

  async loadStoryDemo() {
    const res = await fetch('/api/story/load-demo', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `POST /api/story/load-demo 失败 (${res.status})`);
    return data;
  }

  async validateStory(project) {
    const res = await fetch('/api/story/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `POST /api/story/validate 失败 (${res.status})`);
    return data.report || null;
  }

  async getAgents() {
    const res = await fetch('/api/agents/status', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `GET /api/agents/status 失败 (${res.status})`);
    return data;
  }
}
