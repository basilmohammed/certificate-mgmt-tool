export interface StudentRow {
  _row_id: number;
  _selected: boolean;
  [key: string]: string | number | boolean;
}

export interface Profile {
  id: string;
  name: string;
  target_courses: string[];
  required_columns: string[];
  default_orientation: 'portrait' | 'landscape';
  default_page_size: { width: number; height: number; unit: 'mm' | 'in' };
  default_template?: string;
  overrides?: {
    template_image: string | null;
    orientation: 'portrait' | 'landscape' | null;
  };
}

export interface PagePreset {
  id: string;
  name: string;
  width: number;
  height: number;
  unit: 'mm' | 'in';
  offset_x_mm: number;
  offset_y_mm: number;
}

export interface AppSettings {
  active_preset_id: string;
  presets: PagePreset[];
}

export async function fetchProfiles(): Promise<{ profiles: Profile[] }> {
  const res = await fetch('/api/profiles');
  if (!res.ok) throw new Error('Failed to load profiles');
  return res.json();
}

export async function fetchSettings(): Promise<AppSettings> {
  const res = await fetch('/api/settings');
  if (!res.ok) throw new Error('Failed to load settings');
  return res.json();
}

export async function saveSettings(payload: AppSettings): Promise<AppSettings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to save settings');
  return res.json();
}

export async function uploadProfileTemplate(profileId: string, file: File) {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`/api/profiles/${profileId}/template`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error('Failed to upload template image');
  return res.json();
}

export async function updateProfileOrientation(profileId: string, orientation: 'portrait' | 'landscape') {
  const res = await fetch(`/api/profiles/${profileId}/orientation`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orientation }),
  });
  if (!res.ok) throw new Error('Failed to update orientation');
  return res.json();
}

export async function resetProfileOverrides(profileId: string) {
  const res = await fetch(`/api/profiles/${profileId}/reset`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to reset profile');
  return res.json();
}

export async function uploadExcel(profileId: string, file: File) {
  const formData = new FormData();
  formData.append('profile_id', profileId);
  formData.append('file', file);
  const res = await fetch('/api/excel/upload', { method: 'POST', body: formData });
  const text = await res.text();
  let data: any = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Server error (${res.status}): ${text}`);
  }
  if (!res.ok) throw new Error(data.detail || 'Excel upload failed');
  return data;
}

export async function fetchLivePreviewBlob(profileId: string, row: StudentRow): Promise<string> {
  const res = await fetch('/api/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile_id: profileId, row }),
  });
  if (!res.ok) throw new Error('Failed to generate live preview');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function startBatchJob(profileId: string, rows: StudentRow[]): Promise<string> {
  const res = await fetch('/api/jobs/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile_id: profileId, rows }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to start batch job');
  return data.job_id;
}