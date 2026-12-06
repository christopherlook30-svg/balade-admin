export type Role = 'super_admin' | 'admin' | 'moderator' | 'creator' | 'user';
export type Action =
  | 'places.view' | 'places.write' | 'places.propose' | 'places.moderate' | 'places.import'
  | 'submissions.view' | 'submissions.approve' | 'reports.handle' | 'reviews.moderate'
  | 'ads.manage' | 'cities.manage' | 'promo.manage' | 'errors.view' | 'premium.manage' | 'categories.manage' | 'settings.manage' | 'users.manage' | 'dashboard.view' | 'applications.review' | 'campaigns.manage' | 'requests.review';

const MATRIX: Record<Action, Role[]> = {
  'places.view': ['super_admin', 'admin', 'moderator', 'creator'],
  'places.write': ['super_admin', 'admin'],
  'places.import': ['super_admin', 'admin'],
  'places.propose': ['creator', 'admin', 'super_admin'],
  'places.moderate': ['super_admin', 'admin', 'moderator'],
  'submissions.view': ['super_admin', 'admin', 'moderator'],
  'submissions.approve': ['super_admin', 'admin'],
  'reports.handle': ['super_admin', 'admin', 'moderator'],
  'reviews.moderate': ['super_admin', 'admin', 'moderator'],
  'ads.manage': ['super_admin', 'admin'],
  'cities.manage': ['super_admin', 'admin'],
  'promo.manage': ['super_admin', 'admin'],
  'errors.view': ['super_admin', 'admin'],
  'premium.manage': ['super_admin', 'admin'],
  'categories.manage': ['super_admin', 'admin'],
  'settings.manage': ['super_admin', 'admin'],
  'users.manage': ['super_admin'],
  'dashboard.view': ['super_admin', 'admin', 'moderator'],
  'applications.review': ['super_admin', 'admin'],
  'campaigns.manage': ['super_admin', 'admin'],
  'requests.review': ['super_admin', 'admin'],
};
export const isStaff = (r: Role) => r !== 'user';
/** Confort d'affichage uniquement : la vraie sécurité est dans les règles RLS du serveur. */
export const can = (r: Role, a: Action) => MATRIX[a].includes(r);
