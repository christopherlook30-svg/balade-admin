export type ContactLink =
  | { kind: 'email'; href: string }
  | { kind: 'phone'; href: string }
  | { kind: 'text' };

/**
 * Classe un contact de message : e-mail → mailto, numéro de téléphone valide
 * → tel, tout le reste (nom, ville…) → texte simple, jamais un lien mort.
 */
export function contactLink(raw: string): ContactLink {
  const c = raw.trim();
  if (/^[^@\s?#&=]+@[^@\s?#&=]+$/.test(c)) return { kind: 'email', href: `mailto:${c}` };
  if (!/^\+?[\d\s().-]+$/.test(c)) return { kind: 'text' };
  const digits = c.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 15) return { kind: 'text' };
  // Plage du type « 2024-2025 » : deux groupes de 4 chiffres, ce n'est pas un numéro.
  if (/^\d{4}[\s.-]+\d{4}$/.test(c)) return { kind: 'text' };
  // Un numéro doit commencer par un indicatif international (+), un 0 local
  // ou un indicatif local entre parenthèses. Les références numériques restent du texte.
  if (!c.startsWith('+') && !c.startsWith('0') && !c.startsWith('(')) return { kind: 'text' };
  // Les suites de groupes de quatre chiffres sont des références/années, pas des téléphones.
  if (/^\d{4}(?:[\s.-]+\d{4})+$/.test(c)) return { kind: 'text' };
  return { kind: 'phone', href: `tel:${c.replace(/[\s()-]/g, '')}` };
}
