// Line icons for the tool tiles. 24x24, drawn with currentColor so CSS
// decides the color. The admin panel offers these by key; a tile can also use
// an uploaded image instead.

const wrap = (body) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  guessr: { label: 'Map guess', svg: wrap('<path d="M3 6.5 8.5 4l7 2.5L21 4v13.5L15.5 20l-7-2.5L3 20z"/><path d="M8.5 4v13.5M15.5 6.5V20"/><path d="M11.2 10.2a1.6 1.6 0 1 1 2.2 1.5c-.5.2-.8.6-.8 1.1v.4"/><path d="M12.6 15.2h.01"/>') },
  daily: { label: 'Calendar', svg: wrap('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="m9 14.5 2 2 4-4"/>') },
  scribbl: { label: 'Drawing', svg: wrap('<path d="M4 20c2.5-.4 3.6-1.5 4-3.6"/><path d="m8 16.4 9.6-9.6a2 2 0 0 1 2.8 2.8L10.8 19.2z"/><path d="m15.8 8.6 2.8 2.8"/>') },
  acu: { label: 'Paint', svg: wrap('<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.3 0 1.9-.8 1.9-1.7 0-1.3-1.1-1.5-1.1-2.7 0-1 .8-1.6 1.9-1.6h2a3.8 3.8 0 0 0 3.8-3.8C20.5 6.9 16.7 3.5 12 3.5z"/><circle cx="7.8" cy="11" r="1.1"/><circle cx="10.5" cy="7.3" r="1.1"/><circle cx="15" cy="7.6" r="1.1"/>') },
  trophy: { label: 'Trophy', svg: wrap('<path d="M7.5 4h9v5.5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 6H4.5a3 3 0 0 0 3 4M16.5 6h3a3 3 0 0 1-3 4"/><path d="M12 14v3.5M8.5 20.5h7M9.5 17.5h5"/>') },
  client: { label: 'Screens', svg: wrap('<rect x="2.5" y="4" width="14" height="10.5" rx="1.8"/><path d="M6.5 18h6M9.5 14.5V18"/><rect x="15.5" y="9" width="6" height="11" rx="1.4"/><path d="M18.5 17.5h.01"/>') },
  audio: { label: 'Sound', svg: wrap('<path d="M3 12h1.5M6.5 8v8M10 5v14M13.5 9v6M17 7v10M20.5 11v2"/>') },
  globe: { label: 'Globe', svg: wrap('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5S9.6 5.9 12 3.5z"/>') },
  chart: { label: 'Chart', svg: wrap('<path d="M4 4v16h16"/><path d="m7.5 15 3.5-4 3 2.5 5-6"/>') },
  wrench: { label: 'Tool', svg: wrap('<path d="M14.6 6.1a4 4 0 0 0 5.2 5.2l-8.3 8.3a2.2 2.2 0 0 1-3.1-3.1z"/><path d="M14.6 6.1 17 3.7a4 4 0 0 1 3.3 3.3l-2.4 2.4"/>') },
  map: { label: 'Map', svg: wrap('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>') },
  play: { label: 'Play', svg: wrap('<circle cx="12" cy="12" r="8.5"/><path d="m10 8.8 5 3.2-5 3.2z"/>') }
};

export const iconKeys = () => Object.entries(ICONS).map(([key, v]) => ({ key, label: v.label, svg: v.svg }));

export function iconSvg(key) {
  return (ICONS[key] || ICONS.globe).svg;
}
