// Calls to the server's /api. Every change carries the X-DP header the
// server requires, so other sites can't make requests on an editor's behalf.

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'X-DP': '1' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    throw new ApiError(res.status, data?.error || `The server answered ${res.status}.`);
  }
  return data as T;
}

export const api = {
  get: <T,>(path: string) => request<T>('GET', path),
  post: <T,>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T,>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T,>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T,>(path: string) => request<T>('DELETE', path)
};

export type Upload = {
  id: number;
  url: string;
  kind: 'image' | 'video';
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  original: string;
};

/** Upload one file with progress (0..1). XHR, because fetch has no upload progress. */
export function uploadFile(file: File, onProgress?: (p: number) => void): Promise<Upload> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads');
    xhr.setRequestHeader('X-DP', '1');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300 && data?.upload) resolve(data.upload);
      else if (xhr.status === 413 && !data) reject(new ApiError(413, 'The file is larger than the server or proxy allows.'));
      else reject(new ApiError(xhr.status, data?.error || `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'The upload was cut off. Check your connection and try again.'));
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

// ---------- shared types ----------

export type User = { id: number; username: string; displayName: string; role: 'admin' | 'editor' };

export type Session = { user: User | null; needsSetup: boolean; limits: { imageMb: number; videoMb: number } };

export type VaultMod = {
  id: number;
  name: string;
  author: string;
  uploader: string;
  version: number | null;
  type: string;
  uid: string;
  description: string;
  download: string;
  thumbnail: string;
  updated: string | null;
  hidden: boolean;
  usedBy?: { slug: string; title: string } | null;
};

export type PageSummary = {
  id: number;
  slug: string;
  title: string;
  kind: 'mod' | 'group';
  status: 'draft' | 'published';
  summary: string;
  icon: string;
  ownIcon: string;
  modType: string;
  version: string;
  ownerId: number | null;
  ownerName: string;
  featured: boolean;
  editedAt: number;
  updated: number;
  vaultModId: number | null;
  canEdit: boolean;
};

export type Page = PageSummary & {
  tags: string;
  credits: string;
  versionLabel: string;
  modTypeSetting: string;
  vault: VaultMod | null;
  vaultCheckedAt: number | null;
  bodyJson: any;
  bodyHtml: string;
  members: { id: number; title: string; icon: string; status: string }[];
  createdAt: number;
  publishedAt: number | null;
};
