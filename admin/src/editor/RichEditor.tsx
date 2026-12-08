import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { buildExtensions, type MediaSize } from './extensions';
import { uploadFile } from '../api';
import { formatBytes, Icon, Modal, useSession, useToast } from '../lib';

type Props = {
  initialJson: any;
  initialHtml: string;
  onChange: (json: any, html: string) => void;
};

const COLORS = [
  { label: 'Default', value: '' },
  { label: 'Cream', value: '#f1e3c0' },
  { label: 'Teal', value: '#5cc9c0' },
  { label: 'Coral', value: '#e58a80' },
  { label: 'Yellow', value: '#f2c94c' },
  { label: 'Green', value: '#7bc86c' },
  { label: 'Red', value: '#e5484d' },
  { label: 'Grey', value: '#a69caa' }
];

const SIZES: { value: MediaSize; label: string; hint: string }[] = [
  { value: 'small', label: 'Small', hint: 'Up to 320 px wide' },
  { value: 'half', label: 'Half', hint: 'Half the text width' },
  { value: 'wide', label: 'Text width', hint: 'As wide as the text' },
  { value: 'full', label: 'Extra wide', hint: 'Wider than the text, for big screenshots' }
];

export function RichEditor({ initialJson, initialHtml, onChange }: Props) {
  const { limits } = useSession();
  const toast = useToast();
  const editorRef = useRef<Editor | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Upload files and insert them at `pos` (or at the cursor).
  const insertFiles = async (files: File[], pos?: number) => {
    for (const file of files) {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) {
        toast.show(`${file.name}: only images and videos can go into a page.`, 'error');
        continue;
      }
      const limit = (isVideo ? limits.videoMb : limits.imageMb) * 1024 * 1024;
      if (file.size > limit) {
        toast.show(`${file.name} is ${formatBytes(file.size)}. ${isVideo ? 'Videos' : 'Images'} can be at most ${formatBytes(limit)}.`, 'error');
        continue;
      }
      const id = toast.show(`Uploading ${file.name}`, 'info');
      toast.update(id, { progress: 0 });
      try {
        const up = await uploadFile(file, (p) => toast.update(id, { progress: p }));
        const ed = editorRef.current;
        if (!ed) return;
        const chain = pos != null ? ed.chain().insertContentAt(pos, mediaNode(up.kind, up.url, file.name)) : ed.chain().focus().insertContent(mediaNode(up.kind, up.url, file.name));
        chain.run();
        toast.update(id, { text: `${file.name} added`, tone: 'ok', progress: undefined });
      } catch (e: any) {
        toast.update(id, { text: `${file.name}: ${e.message}`, tone: 'error', progress: undefined });
      }
    }
  };
  const insertFilesRef = useRef(insertFiles);
  insertFilesRef.current = insertFiles;

  const editor = useEditor({
    extensions: buildExtensions(),
    content: initialJson || initialHtml || '',
    immediatelyRender: true,
    editorProps: {
      attributes: { class: 'prose-edit', 'aria-label': 'Page text' },
      handlePaste(view, event) {
        const files = Array.from(event.clipboardData?.files || []).filter((f) => /^(image|video)\//.test(f.type));
        if (!files.length) return false;
        event.preventDefault();
        insertFilesRef.current(files);
        return true;
      },
      handleDrop(view, event, _slice, moved) {
        if (moved) return false;
        const files = Array.from(event.dataTransfer?.files || []);
        if (!files.length) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        insertFilesRef.current(files, at?.pos);
        return true;
      }
    },
    onUpdate({ editor: ed }) {
      onChangeRef.current(ed.getJSON(), ed.getHTML());
    }
  });
  editorRef.current = editor;

  if (!editor) return null;
  return (
    <div className="rich">
      <Toolbar editor={editor} onFiles={(f) => insertFiles(f)} />
      <EditorContent editor={editor} />
    </div>
  );
}

function mediaNode(kind: 'image' | 'video', src: string, name: string) {
  if (kind === 'video') return { type: 'video', attrs: { src, size: 'wide' } };
  const alt = name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
  return { type: 'image', attrs: { src, alt, size: 'wide' } };
}

function Toolbar({ editor, onFiles }: { editor: Editor; onFiles: (files: File[]) => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : e.isActive('heading', { level: 4 }) ? 'h4' : 'p',
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      highlight: e.isActive('highlight'),
      color: (e.getAttributes('textStyle').color as string) || '',
      ul: e.isActive('bulletList'),
      ol: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'),
      align: e.isActive({ textAlign: 'center' }) ? 'center' : e.isActive({ textAlign: 'right' }) ? 'right' : 'left',
      table: e.isActive('table'),
      image: e.isActive('image'),
      video: e.isActive('video'),
      media: e.isActive('image') ? e.getAttributes('image') : e.isActive('video') ? e.getAttributes('video') : null,
      canUndo: e.can().undo(),
      canRedo: e.can().redo()
    })
  });

  const [dialog, setDialog] = useState<null | 'link' | 'youtube'>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const c = () => editor.chain().focus();

  const B = ({ icon, label, active, onClick, disabled }: { icon: string; label: string; active?: boolean; onClick: () => void; disabled?: boolean }) => (
    <button
      type="button"
      className="tb"
      aria-label={label}
      title={label}
      aria-pressed={active ?? undefined}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && editor.isFocused) {
        e.preventDefault();
        setDialog('link');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor]);

  const mediaType = s.image ? 'image' : s.video ? 'video' : null;

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <div className="tb-row">
        <select
          className="tb-select"
          aria-label="Text style"
          value={s.block}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'p') c().setParagraph().run();
            else c().setHeading({ level: Number(v.slice(1)) as 2 | 3 | 4 }).run();
          }}
        >
          <option value="p">Text</option>
          <option value="h2">Heading</option>
          <option value="h3">Subheading</option>
          <option value="h4">Small heading</option>
        </select>
        <span className="tb-sep" />
        <B icon="bold" label="Bold (Ctrl+B)" active={s.bold} onClick={() => c().toggleBold().run()} />
        <B icon="italic" label="Italic (Ctrl+I)" active={s.italic} onClick={() => c().toggleItalic().run()} />
        <B icon="underline" label="Underline (Ctrl+U)" active={s.underline} onClick={() => c().toggleUnderline().run()} />
        <B icon="strike" label="Strikethrough" active={s.strike} onClick={() => c().toggleStrike().run()} />
        <B icon="code" label="Inline code" active={s.code} onClick={() => c().toggleCode().run()} />
        <B icon="link" label="Link (Ctrl+K)" active={s.link} onClick={() => setDialog('link')} />
        <details className="tb-pop">
          <summary className="tb" aria-label="Text color" title="Text color">
            <Icon name="color" />
            <span className="tb-swatch" style={{ background: s.color || 'var(--text)' }} />
          </summary>
          <div className="tb-menu swatches">
            {COLORS.map((col) => (
              <button
                key={col.label}
                type="button"
                title={col.label}
                aria-label={col.label}
                className={`swatch${(s.color || '') === col.value ? ' on' : ''}`}
                style={{ background: col.value || 'var(--text)' }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  if (col.value) c().setColor(col.value).run(); else c().unsetColor().run();
                  (e.currentTarget.closest('details') as HTMLDetailsElement).open = false;
                }}
              />
            ))}
          </div>
        </details>
        <B icon="highlight" label="Highlight" active={s.highlight} onClick={() => c().toggleHighlight().run()} />
        <span className="tb-sep" />
        <B icon="ul" label="Bullet list" active={s.ul} onClick={() => c().toggleBulletList().run()} />
        <B icon="ol" label="Numbered list" active={s.ol} onClick={() => c().toggleOrderedList().run()} />
        <B icon="quote" label="Quote" active={s.quote} onClick={() => c().toggleBlockquote().run()} />
        <B icon="codeblock" label="Code block" active={s.codeBlock} onClick={() => c().toggleCodeBlock().run()} />
        <B icon="hr" label="Divider" onClick={() => c().setHorizontalRule().run()} />
        <span className="tb-sep" />
        <B icon="alignLeft" label="Align left" active={s.align === 'left'} onClick={() => c().setTextAlign('left').run()} />
        <B icon="alignCenter" label="Center" active={s.align === 'center'} onClick={() => c().setTextAlign('center').run()} />
        <B icon="alignRight" label="Align right" active={s.align === 'right'} onClick={() => c().setTextAlign('right').run()} />
        <span className="tb-sep" />
        <B icon="image" label="Add images" onClick={() => imageInput.current?.click()} />
        <B icon="video" label="Add a video file" onClick={() => videoInput.current?.click()} />
        <B icon="youtube" label="Add a YouTube video" onClick={() => setDialog('youtube')} />
        <B icon="table" label="Add a table" onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        <span className="tb-sep" />
        <B icon="undo" label="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={() => c().undo().run()} />
        <B icon="redo" label="Redo (Ctrl+Shift+Z)" disabled={!s.canRedo} onClick={() => c().redo().run()} />
        <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" multiple hidden
          onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ''; onFiles(f); }} />
        <input ref={videoInput} type="file" accept="video/mp4,video/webm" hidden
          onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ''; onFiles(f); }} />
      </div>

      {mediaType && s.media && (
        <MediaRow editor={editor} type={mediaType} attrs={s.media} />
      )}

      {s.table && !mediaType && (
        <div className="tb-row tb-context">
          <span className="tb-label">Table</span>
          <button type="button" className="tb-text" onMouseDown={(e) => e.preventDefault()} onClick={() => c().addRowAfter().run()}><Icon name="rowAdd" /> Row</button>
          <button type="button" className="tb-text" onMouseDown={(e) => e.preventDefault()} onClick={() => c().addColumnAfter().run()}><Icon name="colAdd" /> Column</button>
          <button type="button" className="tb-text" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteRow().run()}><Icon name="rowDel" /> Delete row</button>
          <button type="button" className="tb-text" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteColumn().run()}><Icon name="colDel" /> Delete column</button>
          <button type="button" className="tb-text" onMouseDown={(e) => e.preventDefault()} onClick={() => c().toggleHeaderRow().run()}>Header row on or off</button>
          <button type="button" className="tb-text danger" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteTable().run()}><Icon name="trash" /> Delete table</button>
        </div>
      )}

      {dialog === 'link' && <LinkDialog editor={editor} onClose={() => setDialog(null)} />}
      {dialog === 'youtube' && <YoutubeDialog editor={editor} onClose={() => setDialog(null)} />}
    </div>
  );
}

function MediaRow({ editor, type, attrs }: { editor: Editor; type: 'image' | 'video'; attrs: Record<string, any> }) {
  // Remember where the selected node is, so edits land on it even after the
  // caption field takes focus away from the editor.
  const posRef = useRef(editor.state.selection.from);
  const sel = editor.state.selection as any;
  if (sel.node && sel.node.type.name === type) posRef.current = sel.from;

  const set = (patch: Record<string, any>) => {
    const pos = posRef.current;
    const node = editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== type) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch }));
  };

  return (
    <div className="tb-row tb-context">
      <span className="tb-label">{type === 'image' ? 'Image' : 'Video'}</span>
      <div className="seg seg-small" role="radiogroup" aria-label="Width on the page">
        {SIZES.map((sz) => (
          <button key={sz.value} type="button" role="radio" title={sz.hint} aria-checked={(attrs.size || 'wide') === sz.value}
            onMouseDown={(e) => e.preventDefault()} onClick={() => set({ size: sz.value })}>{sz.label}</button>
        ))}
      </div>
      <input className="tb-input" placeholder="Caption (optional)" value={attrs.caption || ''} maxLength={200}
        onChange={(e) => set({ caption: e.target.value || null })} />
      {type === 'image' && (
        <input className="tb-input" placeholder="Describe the image (for screen readers)" value={attrs.alt || ''} maxLength={200}
          onChange={(e) => set({ alt: e.target.value })} />
      )}
      <button type="button" className="tb-text danger" onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const pos = posRef.current;
          const node = editor.state.doc.nodeAt(pos);
          if (node && node.type.name === type) editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
        }}>
        <Icon name="trash" /> Remove
      </button>
    </div>
  );
}

function LinkDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const current = (editor.getAttributes('link').href as string) || '';
  const [url, setUrl] = useState(current);
  const hasSelection = !editor.state.selection.empty;
  const [text, setText] = useState('');

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    let href = url.trim();
    if (!href) return;
    if (!/^(https?:|mailto:|\/)/i.test(href)) href = `https://${href}`;
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!hasSelection && !current) {
      chain.insertContent({ type: 'text', text: text.trim() || href, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else {
      chain.setLink({ href }).run();
    }
    onClose();
  };

  return (
    <Modal title={current ? 'Edit link' : 'Add a link'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label className="field">
          <span>Address</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… or /another-mod-page" autoFocus />
          <small>Link to another page here with just its address, like /my-other-mod.</small>
        </label>
        {!hasSelection && !current && (
          <label className="field">
            <span>Link text</span>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Shown instead of the address" />
          </label>
        )}
        <div className="form-actions">
          <button className="btn btn-primary" disabled={!url.trim()}>{current ? 'Save link' : 'Add link'}</button>
          {current && (
            <button type="button" className="btn" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); }}>
              <Icon name="unlink" /> Remove link
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

function YoutubeDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = editor.chain().focus().setYoutubeVideo({ src: url.trim() }).run();
    if (!ok) { setError("That doesn't look like a YouTube video address."); return; }
    onClose();
  };
  return (
    <Modal title="Add a YouTube video" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label className="field">
          <span>Video address</span>
          <input value={url} onChange={(e) => { setUrl(e.target.value); setError(''); }} placeholder="https://www.youtube.com/watch?v=…" autoFocus />
          <small>Visitors see a play button first. The video only loads from YouTube when they click it.</small>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="form-actions">
          <button className="btn btn-primary" disabled={!url.trim()}>Add video</button>
        </div>
      </form>
    </Modal>
  );
}
