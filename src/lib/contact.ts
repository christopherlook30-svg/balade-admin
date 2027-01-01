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
  if (/^[^@\s]+@[^@\s]+$/.test(c)) return { kind: 'email', href: `mailto:${c}` };
  const digits = c.replace(/\D/g, '');
  const phoneChars = /^\+?[\d\s().-]+$/.test(c);
  if (phoneChars && digits.length >= 6 && digits.length <= 15) return { kind: 'phone', href: `tel:${c.replace(/[\s()-]/g, '')}` };
  return { kind: 'text' };
}
