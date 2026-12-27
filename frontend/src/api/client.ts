import type { DataRow } from '../types';

async function parseResponse(res: Response, fallbackMsg: string) {
  const text = await res.text();
  let data: Record<string, any> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Server error (${res.status}): ${text}`);
  }
  if (!res.ok) throw new Error(data.detail || fallbackMsg);
  return data;
}

export async function fetchProfiles() {
  const res = await fetch('/api/profiles');
  return parseResponse(res, 'Failed to load profiles');
}

export async function fetchSettings() {
  const res = await fetch('/api/settings');
  return parseResponse(res, 'Failed to load settings');
}

export async function saveSettings(payload: Record<string, any>) {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res, 'Failed to save settings');
}

export async function uploadExcel(profileId: string, file: File) {
  const formData = new FormData();
  formData.append('profile_id', profileId);
  formData.append('file', file);
  const res = await fetch('/api/excel/upload', { method: 'POST', body: formData });
  return parseResponse(res, 'Excel upload failed');
}

export async function uploadProfileTemplate(profileId: string, file: File) {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`/api/profiles/${profileId}/template`, {
    method: 'POST',
    body: formData,
  });
  return parseResponse(res, 'Template upload failed');
}

export async function fetchLivePreviewBlob(profileId: string, rows: DataRow[]): Promise<Blob> {
  const payload =
    rows.length === 1
      ? { profile_id: profileId, row: rows }
      : { profile_id: profileId, rows };

  const res = await fetch('/api/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || 'Failed to generate live preview');
  }
  return res.blob();
}

export async function startBatchJob(profileId: string, rows: DataRow[]) {
  const res = await fetch('/api/jobs/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile_id: profileId, rows }),
  });
  return parseResponse(res, 'Failed to start batch job');
}