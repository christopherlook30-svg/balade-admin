/**
 * Suppression d'une photo : la base d'abord, le stockage ensuite.
 *
 * Les deux opérations ne peuvent pas être atomiques. Ordre imposé :
 * - la base échoue → les fichiers sont intacts, aucune fiche ne pointe vers
 *   un fichier supprimé (l'ancien ordre cassait la fiche) ;
 * - le stockage échoue ensuite → il ne reste qu'un fichier orphelin, renvoyé
 *   dans `orphan` pour être signalé puis nettoyé (perte minime, récupérable).
 */
export interface DeleteResult {
  error: { message: string } | null;
}

export async function deletePhoto(
  deleteRow: () => PromiseLike<DeleteResult>,
  removeFiles: () => PromiseLike<DeleteResult>,
): Promise<{ orphan: string | null }> {
  const { error } = await deleteRow();
  if (error) throw new Error(error.message);
  try {
    const { error: rmError } = await removeFiles();
    return { orphan: rmError ? rmError.message : null };
  } catch (error) {
    return { orphan: error instanceof Error ? error.message : String(error) };
  }
}
