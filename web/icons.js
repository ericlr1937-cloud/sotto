const paths = {
  mobile:'<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10 5h4m-3 13h2"/>',
  cube:'<path d="m12 2.9 8 4.6v9l-8 4.6-8-4.6v-9l8-4.6Z"/><path d="m4 7.5 8 4.6 8-4.6m-8 4.6v9"/>',
  device:'<path d="M4.2 10.5 6.4 7a2 2 0 0 1 1.7-1H16a2 2 0 0 1 1.7 1l2.1 3.5-.7 4a3 3 0 0 1-1.8 2.2l-4.2 1.8a3 3 0 0 1-2.3 0l-4.1-1.8a3 3 0 0 1-1.8-2.2z"/><path d="m4.3 10.7-2-1.1v2.8l2.4 1.5m15-3.2 2-1.1v2.8l-2.4 1.5"/>',
  users:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-14a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5"/>',
  folder:'<path d="M3 7.5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  'folder-plus':'<path d="M3 7.5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10.5v5.5m-2.75-2.75h5.5"/>',
  user:'<circle cx="12" cy="8" r="3.4"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>',
  mic:'<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.6 10.8v.6a6.4 6.4 0 0 0 12.8 0v-.6M12 18v3m-3 0h6"/>',
  'mic-off':'<path d="M15 10.8V6a3 3 0 0 0-5.6-1.5M9 9v2a3 3 0 0 0 5.1 2.2M5.6 10.8v.6a6.4 6.4 0 0 0 10.9 4.6m1.6-2.9.2-2.3M12 18v3m-3 0h6M3 3l18 18"/>',
  headphones:'<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="12" width="4" height="7" rx="2"/><rect x="17" y="12" width="4" height="7" rx="2"/>',
  bluetooth:'<path d="m6.5 7 10.8 10-5.3 4V3l5.3 4L6.5 17"/>',
  wave:'<path d="M3 10v4m4-8v12m5-16v20m5-17v14m4-10v6"/>', 'audio-lines':'<path d="M3 10v4m4-8v12m5-16v20m5-17v14m4-10v6"/>',
  'chevron-right':'<path d="m9 5 7 7-7 7"/>', 'chevron-down':'<path d="m5 9 7 7 7-7"/>',
  'arrow-right':'<path d="M4 12h15m-6-6 6 6-6 6"/>', 'arrow-up-right':'<path d="M6 18 18 6M7 6h11v11"/>',
  x:'<path d="m6 6 12 12m0-12L6 18"/>', plus:'<path d="M12 5v14M5 12h14"/>', check:'<path d="m5 12 4.5 4.5L19 7"/>',
  radio:'<circle cx="12" cy="12" r="2"/><path d="M7 7a7 7 0 0 0 0 10m10-10a7 7 0 0 1 0 10M4 4a11 11 0 0 0 0 16M20 4a11 11 0 0 1 0 16"/>',
  power:'<path d="M12 2v9m-4.5-6a8 8 0 1 0 9 0"/>', key:'<rect x="4" y="7" width="16" height="10" rx="5"/><circle cx="14" cy="12" r="2"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>', help:'<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 1 1 4 2c-.9.6-1.6 1.1-1.6 2.8m0 2.7h.01"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', document:'<path d="M14 3H6v18h12V7zm0 0v5h4M9 12h6m-6 4h6"/>',
  sidebar:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 5v14"/>',
  chip:'<rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 3v3m6-3v3m-6 12v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3"/>',
  upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  volume:'<path d="M3 9h4l5-4v14l-5-4H3zm12 0a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12"/>',
  phone:'<path d="m6 3 3 4-2 3c1 3 4 6 7 7l3-2 4 3-1 3c-8 1-18-9-17-17z"/>',
  'phone-off':'<path d="M3 15c3-7 15-7 18 0v3h-5v-3a12 12 0 0 0-8 0v3H3z"/>',
  copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 5V3H3v13h2"/>',
  link:'<path d="m10 14 4-4m-2-2 2-2a4 4 0 0 1 6 6l-2 2m-6 2-2 2a4 4 0 0 1-6-6l2-2"/>',
  loader:'<path d="M20 12a8 8 0 1 1-8-8"/>', stop:'<rect x="6" y="6" width="12" height="12" rx="2"/>'
};
export function icon(name,size=20) {
  return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(paths[name] || paths.radio)+'</svg>';
}
