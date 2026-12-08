import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanBody, renderBody } from '../server/sanitize.js';

test('scripts, handlers and foreign frames are removed', () => {
  const out = cleanBody('<p>ok</p><script>alert(1)</script><img src="x" onerror="alert(1)"><iframe src="https://evil.example"></iframe><a href="javascript:alert(1)">x</a>');
  assert.ok(!/script|onerror|evil\.example|javascript:/.test(out), out);
  assert.ok(out.includes('<p>ok</p>'));
});

test('uploads, YouTube and formatting survive', () => {
  const html = '<h2 style="text-align: center">Hi</h2><p><span style="color: #5cc9c0">teal</span></p>' +
    '<img src="/uploads/abc-123.png" alt="shot" data-size="full" data-caption="A caption">' +
    '<div data-youtube-video=""><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"></iframe></div>';
  const out = cleanBody(html);
  assert.ok(out.includes('text-align:center') || out.includes('text-align: center'), out);
  assert.ok(out.includes('color:#5cc9c0') || out.includes('color: #5cc9c0'), out);
  assert.ok(out.includes('/uploads/abc-123.png'));
  assert.ok(out.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'));
});

test('YouTube becomes click-to-load and images get figures', () => {
  const out = renderBody(cleanBody(
    '<img src="/uploads/a.png" data-size="half" data-caption="Cap">' +
    '<div data-youtube-video=""><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=30"></iframe></div>'
  ));
  assert.ok(!out.includes('<iframe'), 'no iframe until clicked');
  assert.ok(out.includes('data-yt="dQw4w9WgXcQ"') && out.includes('data-start="30"'));
  assert.ok(out.includes('<figure class="media size-half">') && out.includes('<figcaption>Cap</figcaption>'));
});

test('external links open in a new tab without referrer', () => {
  const out = cleanBody('<p><a href="https://faforever.com">x</a> <a href="/other-mod">y</a></p>');
  assert.ok(out.includes('target="_blank"') && out.includes('rel="noopener noreferrer"'));
  assert.ok(out.includes('<a href="/other-mod">y</a>'));
});
