import { mergeAttributes, Node } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Youtube from '@tiptap/extension-youtube';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import { TextStyle, Color } from '@tiptap/extension-text-style';
import { TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';

export type MediaSize = 'small' | 'half' | 'wide' | 'full';

// Shared by images and videos: how wide it shows on the page, and a caption.
const mediaAttributes = {
  size: {
    default: 'wide',
    parseHTML: (el: HTMLElement) => el.getAttribute('data-size') || 'wide',
    renderHTML: (attrs: Record<string, any>) => ({ 'data-size': attrs.size || 'wide' })
  },
  caption: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute('data-caption'),
    renderHTML: (attrs: Record<string, any>) => (attrs.caption ? { 'data-caption': attrs.caption } : {})
  }
};

export const MediaImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), ...mediaAttributes };
  }
}).configure({ inline: false, allowBase64: false });

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    video: {
      setVideo: (attrs: { src: string; size?: MediaSize; caption?: string | null }) => ReturnType;
    };
  }
}

export const Video = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      src: { default: null },
      ...mediaAttributes
    };
  },
  parseHTML() {
    return [{ tag: 'video[src]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['video', mergeAttributes(HTMLAttributes, { controls: '', preload: 'metadata', playsinline: '' })];
  },
  addCommands() {
    return {
      setVideo: (attrs) => ({ commands }) => commands.insertContent({ type: this.name, attrs })
    };
  }
});

export function buildExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3, 4] },
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        protocols: ['http', 'https', 'mailto']
      }
    }),
    MediaImage,
    Video,
    Youtube.configure({ nocookie: true, modestBranding: true, width: 640, height: 360 }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TextStyle,
    Color,
    Highlight,
    TableKit.configure({ table: { resizable: false } }),
    Placeholder.configure({
      placeholder: 'Write about the mod: what it does, how to use it, hotkeys and settings. Paste or drop screenshots and videos anywhere.'
    })
  ];
}
