/**
 * Spécification de tests de sécurité Firestore pour Alimentation.
 * À exécuter avec @firebase/rules-unit-testing et l'émulateur Firestore local.
 */
export const DIRTY_DOZEN_CASES = [
  {
    id: 1,
    name: 'Lecture inter-utilisateurs',
    path: '/users/userA',
    actor: 'userB',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Création avec email non vérifié',
    path: '/users/userA',
    actor: 'userA (email_verified: false)',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Usurpation d’UID dans le profil',
    path: '/users/userA',
    payload: {uid: 'userB'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Champ fantôme isAdmin',
    path: '/users/userA',
    payload: {isAdmin: true},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'weekStart hors bornes (9)',
    path: '/users/userA',
    payload: {weekStart: 9},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Horodatage client forgé',
    path: '/users/userA/stores/s1',
    payload: {createdAt: '2020-01-01T00:00:00Z'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'ID de boutique empoisonné',
    path: '/users/userA/stores/invalid$id',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Création de boutique chez un autre utilisateur',
    path: '/users/userB/stores/s1',
    actor: 'userA',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Liste products dépassant 150 éléments',
    path: '/users/userA/stores/s1',
    payload: {productsCount: 151},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Modification de ownerId sur update',
    path: '/users/userA/stores/s1',
    payload: {ownerId: 'userB'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Vente journalière sans boutique parente',
    path: '/users/userA/stores/missing/dailySales/2026-12-18',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Date ISO invalide (DD-MM-YYYY)',
    path: '/users/userA/stores/s1/dailySales/18-12-2026',
    expected: 'PERMISSION_DENIED',
  },
] as const;
