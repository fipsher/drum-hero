// Bottom tab bar of the library screens (Play, Practice and Calibration hide it to keep space).

const TABS = [
  ['songs', 'Songs', '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'],
  ['grooves', 'Grooves', '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>'],
  ['setup', 'Setup', '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'],
]

export const tabBar = (current: string) => `
  <nav class="tabbar" aria-label="Sections">${TABS.map(
    ([id, name, icon]) =>
      `<a href="#/${id}"${id === current ? ' aria-current="page"' : ''}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${icon}</svg>${name}</a>`,
  ).join('')}</nav>`
