/**
 * Médiation Unity Ads : Unity n'est pas un réseau publicitaire indépendant
 * côté application. Il ne peut servir que dans un format AdMob autorisé,
 * via l'adaptateur de médiation intégré à l'APK (plugin Expo).
 *
 * Aucune clé « unity_* » n'existe : le mobile ne lit que les clés AdMob.
 * Ce module reproduit exactement les conditions réellement consommées par
 * le mobile (src/lib/ads.ts, AdBlocks.tsx:81, popup.ts:25, intelligence.tsx:241).
 */
export type UnityBlocker = 'ads' | 'admob' | 'format' | 'unit';

export interface UnityFormatState {
  /** Annonces globales Balade (ads_enabled). */
  adsEnabled: boolean;
  /** Interrupteur global AdMob (admob_enabled). */
  admobEnabled: boolean;
  /** Interrupteur du format (admob_<format>_enabled). */
  formatEnabled: boolean;
  /** Mode test (ads_test_mode) ; le mobile l'ignore dans un build de production. */
  testMode: boolean;
  /** Identifiant de bloc AdMob (admob_<format>_unit). */
  unit: string;
}

export interface UnityFormatStatus {
  /** Le format peut théoriquement servir une annonce (remplissage non garanti). */
  active: boolean;
  /** Première condition non remplie, ou null. */
  blocker: UnityBlocker | null;
  /** Vrai si aucun identifiant de production valide n'est renseigné (requis hors mode test). */
  needsProductionUnit: boolean;
}

export function unityFormatState(s: UnityFormatState): UnityFormatStatus {
  // 3940256099942544 = identifiants d'exemple publiés par Google : formalement
  // valides mais pas des identifiants de production réels.
  const unitValid = /^ca-app-pub-(?!3940256099942544\/)[0-9]+\/[0-9]+$/.test(s.unit.trim());
  const blocker: UnityBlocker | null = !s.adsEnabled ? 'ads'
    : !s.admobEnabled ? 'admob'
    : !s.formatEnabled ? 'format'
    : !unitValid && !s.testMode ? 'unit'
    : null;
  return { active: blocker === null, blocker, needsProductionUnit: !unitValid };
}
