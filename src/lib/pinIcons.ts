/** Icônes des repères de carte : tracés simples (grille 24×24, trait blanc), identiques sur tous les téléphones. */
export const PIN_ICONS: Record<string, string> = {
  pin: '<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  restaurant: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10"/>',
  cafe: '<path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V8zM16 9h2a2 2 0 0 1 0 5h-2M8 3v2M12 3v2"/>',
  bar: '<path d="M4 4h16l-8 9zM12 13v7M8 20h8"/>',
  party: '<path d="M4 20l5-14 9 9zM13 5l1-2M17 8l2-1M19 13l2 1"/>',
  sport: '<circle cx="12" cy="12" r="9"/><path d="M12 7l4 3-1.5 5h-5L8 10zM12 3v4M20 9l-4 1M18 19l-3.5-4M6 19l3.5-4M4 9l4 1"/>',
  leaf: '<path d="M5 19C5 10 10 5 20 4c0 10-5 15-14 15zM5 19c3-4 6-7 11-10"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  bed: '<path d="M3 18V6M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.5"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  bag: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
  building: '<path d="M3 20h18M5 20V10M9 20V10M15 20V10M19 20V10M3 10l9-6 9 6z"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  beach: '<circle cx="16" cy="8" r="3"/><path d="M2 18c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0M3 13h6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>',
};
export const PIN_ICON_LABELS: Record<string, string> = {
  pin: 'Repère', restaurant: 'Restaurant', cafe: 'Café', bar: 'Bar', party: 'Fête', sport: 'Sport', leaf: 'Détente',
  compass: 'Tourisme', bed: 'Hôtel', star: 'Étoile', bag: 'Shopping', building: 'Culture', music: 'Musique', beach: 'Plage', camera: 'Photo', heart: 'Coup de cœur',
};
/** Palette proposée dans l'admin : couleurs assez foncées pour que l'icône blanche reste lisible. */
export const PIN_COLORS = ['#E8590C', '#C2771A', '#2F9E44', '#0B7285', '#1C7ED6', '#5C7CFA', '#AE3EC9', '#D6336C', '#C92A2A', '#495057'];
export const isHexColor = (s: string): boolean => /^#[0-9A-Fa-f]{6}$/.test(s);
