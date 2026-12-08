// Page bodies come from the editor as HTML. Everything is cleaned against an
// allowlist before it is stored, so a page can't carry scripts, forms or
// foreign embeds, even if someone posts to the API by hand.

import sanitizeHtml from 'sanitize-html';

const HEX_OR_RGB = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$/;
const ALIGN = /^(left|center|right|justify)$/;
const SIZE = /^(small|half|wide|full)$/;
const YT_SRC = /^https:\/\/www\.youtube(-nocookie)?\.com\/embed\/[A-Za-z0-9_-]{6,20}(\?[A-Za-z0-9_=&;.-]*)?$/;

const OPTIONS = {
  allowedTags: [
    'p', 'h2', 'h3', 'h4', 'br', 'hr',
    'strong', 'b', 'em', 'i', 'u', 's', 'code', 'mark', 'span', 'sub', 'sup',
    'a', 'blockquote', 'pre',
    'ul', 'ol', 'li',
    'img', 'video', 'div', 'iframe',
    'table', 'colgroup', 'col', 'thead', 'tbody', 'tr', 'th', 'td'
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height', 'data-size', 'data-caption'],
    video: ['src', 'poster', 'controls', 'loop', 'muted', 'autoplay', 'playsinline', 'data-size', 'data-caption', 'preload'],
    div: ['data-youtube-video', 'data-size'],
    iframe: ['src', 'width', 'height', 'allowfullscreen', 'allow', 'frameborder'],
    p: ['style'], h2: ['style', 'id'], h3: ['style', 'id'], h4: ['style', 'id'],
    span: ['style'],
    mark: ['data-color', 'style'],
    pre: ['class'], code: ['class'],
    ol: ['start', 'type'],
    th: ['colspan', 'rowspan', 'colwidth'], td: ['colspan', 'rowspan', 'colwidth'],
    col: []
  },
  allowedStyles: {
    p: { 'text-align': [ALIGN] },
    h2: { 'text-align': [ALIGN] },
    h3: { 'text-align': [ALIGN] },
    h4: { 'text-align': [ALIGN] },
    span: { color: [HEX_OR_RGB] },
    mark: { 'background-color': [HEX_OR_RGB], color: [HEX_OR_RGB] }
  },
  allowedClasses: {
    pre: [/^language-[a-z0-9+#-]{1,30}$/],
    code: [/^language-[a-z0-9+#-]{1,30}$/]
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['https'], video: ['https'] },
  allowProtocolRelative: false,
  allowedIframeHostnames: ['www.youtube-nocookie.com', 'www.youtube.com'],
  exclusiveFilter(frame) {
    if (frame.tag === 'iframe') return !YT_SRC.test(frame.attribs.src || '');
    if (frame.tag === 'img' || frame.tag === 'video') return !okMediaSrc(frame.attribs.src);
    return false;
  },
  transformTags: {
    a(tagName, attribs) {
      const out = { href: attribs.href || '' };
      const external = /^https?:\/\//i.test(out.href);
      if (external) {
        out.target = '_blank';
        out.rel = 'noopener noreferrer';
      }
      return { tagName, attribs: out };
    },
    img(tagName, attribs) {
      if (attribs['data-size'] && !SIZE.test(attribs['data-size'])) delete attribs['data-size'];
      return { tagName, attribs };
    },
    video(tagName, attribs) {
      if (attribs['data-size'] && !SIZE.test(attribs['data-size'])) delete attribs['data-size'];
      return { tagName, attribs: { ...attribs, controls: '', preload: 'metadata', playsinline: '' } };
    }
  }
};

function okMediaSrc(src) {
  if (!src) return false;
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(src)) return true;
  return /^https:\/\//i.test(src);
}

export function cleanBody(html) {
  return sanitizeHtml(String(html || ''), OPTIONS).trim();
}

// ---------- render-time transforms for the public page ----------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? m[1] : null;
}

/**
 * Turn stored HTML into what visitors get:
 * - images and videos with a caption become <figure> with <figcaption>
 * - YouTube embeds become a click-to-load box, so nothing loads from Google
 *   until the visitor asks for it
 * - images load lazily
 */
export function renderBody(html) {
  let out = String(html || '');

  out = out.replace(/<div data-youtube-video="[^"]*"[^>]*>\s*<iframe([^>]*)><\/iframe>\s*<\/div>|<iframe([^>]*)><\/iframe>/g, (all, a1, a2) => {
    const tag = ` ${a1 || a2 || ''}`;
    const src = (attr(tag, 'src') || '').replace(/&amp;/g, '&');
    const m = src.match(/\/embed\/([A-Za-z0-9_-]{6,20})(?:\?(.*))?$/);
    if (!m) return '';
    const start = new URLSearchParams(m[2] || '').get('start');
    const id = m[1];
    return `<figure class="embed yt" data-yt="${esc(id)}"${start ? ` data-start="${esc(start)}"` : ''}>` +
      `<button type="button" class="yt-load"><span class="yt-play" aria-hidden="true"></span>` +
      `<span class="yt-text">Play the YouTube video<small>Loads it from youtube.com</small></span></button>` +
      `<noscript><a href="https://www.youtube.com/watch?v=${esc(id)}">Watch on YouTube</a></noscript></figure>`;
  });

  out = out.replace(/<img([^>]*)>/g, (all, a) => {
    const size = attr(a, 'data-size') || 'wide';
    const caption = attr(a, 'data-caption');
    const img = `<img${a.replace(/\sdata-caption="[^"]*"/, '')} loading="lazy" decoding="async">`;
    return `<figure class="media size-${size}">${img}${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
  });

  out = out.replace(/<video([^>]*)>(.*?)<\/video>/gs, (all, a) => {
    const size = attr(a, 'data-size') || 'wide';
    const caption = attr(a, 'data-caption');
    return `<figure class="media size-${size}"><video${a.replace(/\sdata-caption="[^"]*"/, '')}></video>` +
      `${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
  });

  // An image inside a paragraph would put a <figure> inside <p>, which browsers split apart badly.
  out = out.replace(/<p>\s*(<figure[\s\S]*?<\/figure>)\s*<\/p>/g, '$1');

  // Wide tables scroll sideways instead of stretching the page.
  out = out.replace(/<table/g, '<div class="table-wrap"><table').replace(/<\/table>/g, '</table></div>');

  return out;
}

/** Plain text of a body, for a fallback description. */
export function textOf(html, max = 200) {
  const text = sanitizeHtml(String(html || ''), { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
