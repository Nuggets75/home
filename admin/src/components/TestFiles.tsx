import { useRef, useState } from 'react';
import { api, postForm, type PageFile } from '../api';
import { copyText, formatBytes, formatDate, Icon, useToast } from '../lib';

/**
 * Test-version files of a page. They save on their own, separate from the
 * page's Save button, and show on the page right away.
 */
export function TestFiles({ pageId, published, initial, used: usedInitial, limit }: {
  pageId: number;
  published: boolean;
  initial: PageFile[];
  used: number;
  limit: number;
}) {
  const toast = useToast();
  const [files, setFiles] = useState(initial);
  const [used, setUsed] = useState(usedInitial);
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const upload = async (list: File[]) => {
    setBusy(true);
    let room = limit - used;
    for (const file of list) {
      if (file.size > room) {
        toast.show(`${file.name} is ${formatBytes(file.size)}, only ${formatBytes(Math.max(0, room))} is left on this page. Delete an older file first.`, 'error');
        continue;
      }
      const id = toast.show(`Uploading ${file.name}`, 'info');
      toast.update(id, { progress: 0 });
      try {
        const r = await postForm<{ file: PageFile; used: number }>(`/api/pages/${pageId}/files`, { file }, (p) => toast.update(id, { progress: p }));
        setFiles((f) => [r.file, ...f]);
        setUsed(r.used);
        room = limit - r.used;
        toast.update(id, { text: `${file.name} uploaded`, tone: 'ok', progress: undefined });
      } catch (e: any) {
        toast.update(id, { text: `${file.name}: ${e.message}`, tone: 'error', progress: undefined });
      }
    }
    setBusy(false);
  };

  const saveNote = async (f: PageFile, note: string) => {
    if (note === f.note) return;
    try {
      await api.patch(`/files/${f.id}`, { note });
      setFiles((all) => all.map((x) => (x.id === f.id ? { ...x, note } : x)));
      toast.show('Note saved');
    } catch (e: any) { toast.show(e.message, 'error'); }
  };

  const remove = async (f: PageFile) => {
    try {
      const r = await api.del<{ used: number }>(`/files/${f.id}`);
      setFiles((all) => all.filter((x) => x.id !== f.id));
      setUsed(r.used);
      setConfirmId(null);
      toast.show(`${f.name} deleted`);
    } catch (e: any) { toast.show(e.message, 'error'); }
  };

  const pct = Math.min(100, Math.round((used / limit) * 100));

  return (
    <section className="panel">
      <h3>Test versions</h3>
      <p className="hint small">
        Optional files for testers, shown on the page under the download button. Any file type.
        {' '}{published ? 'Uploads show up right away.' : 'They show up once the page is published.'}
      </p>
      <div className="usage" aria-label="Space used">
        <span className="usage-bar"><span style={{ width: `${pct}%` }} className={pct > 90 ? 'full' : ''} /></span>
        <span className="hint small">{formatBytes(used)} of {formatBytes(limit)} used</span>
      </div>
      {files.length > 0 && (
        <ul className="file-list" role="list">
          {files.map((f) => (
            <li key={f.id}>
              <div className="file-head">
                <a href={f.url} className="file-name" title={`Download ${f.name}`}>{f.name}</a>
                <span className="hint small">{formatBytes(f.size)}, {formatDate(f.createdAt)}</span>
              </div>
              <input
                className="file-note"
                defaultValue={f.note}
                maxLength={200}
                placeholder="What to test (optional)"
                aria-label={`Note for ${f.name}`}
                onBlur={(e) => saveNote(f, e.target.value.trim())}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              />
              <div className="btn-row">
                <button type="button" className="btn btn-small" onClick={async () => { await copyText(location.origin + f.url); toast.show('Download link copied'); }}>
                  <Icon name="copy" size={14} /> Copy link
                </button>
                {confirmId === f.id ? (
                  <>
                    <button type="button" className="btn btn-small btn-danger" onClick={() => remove(f)}>Delete file</button>
                    <button type="button" className="btn btn-small btn-quiet" onClick={() => setConfirmId(null)}>Keep</button>
                  </>
                ) : (
                  <button type="button" className="icon-btn" aria-label={`Delete ${f.name}`} onClick={() => setConfirmId(f.id)}><Icon name="trash" size={15} /></button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn-small" disabled={busy || used >= limit} onClick={() => input.current?.click()}>
        <Icon name="plus" size={15} /> {busy ? 'Uploading…' : 'Upload files'}
      </button>
      <input ref={input} type="file" multiple hidden onChange={(e) => {
        const list = Array.from(e.target.files || []);
        e.target.value = '';
        if (list.length) upload(list);
      }} />
    </section>
  );
}
