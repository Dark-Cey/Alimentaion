# Spécification de sécurité Firestore — Alimentation

## 1. Invariants de données
1. Un document `/users/{userId}` ne peut être lu, créé ou modifié que par son propriétaire authentifié avec email vérifié (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Aucune opération `list` globale sur `/users` n'est autorisée (isolation stricte des PII / emails).
3. Un document `/users/{userId}/stores/{storeId}` appartient exclusivement à `userId` (`ownerId == userId == request.auth.uid`). La suppression ou l'altération par un autre compte est impossible.
4. La liste `products` d'une boutique est bornée (`<= 150` éléments) et son premier élément, lorsqu'il existe, doit être un objet `map`.
5. Un document `/users/{userId}/stores/{storeId}/dailySales/{dateIso}` ne peut exister que sous une boutique parente existante appartenant à `userId` (Master Gate via `exists` sur le parent à la création), avec `date == dateIso` au format `YYYY-MM-DD`.
6. Les champs d'identité (`uid`, `ownerId`, `storeId`, `date`) et `createdAt` sont immuables après création.
7. Tous les horodatages (`createdAt`, `updatedAt`) doivent égaler `request.time`.

## 2. Les 12 charges utiles malveillantes (« Dirty Dozen »)
1. **Lecture inter-utilisateurs** : Utilisateur B lit `/users/userA`. Attendu : `PERMISSION_DENIED`.
2. **Création non vérifiée** : Utilisateur A avec `email_verified: false` crée `/users/userA`. Attendu : `PERMISSION_DENIED`.
3. **Usurpation d'UID** : Utilisateur A crée `/users/userA` avec `{ uid: "userB", ... }`. Attendu : `PERMISSION_DENIED`.
4. **Champ fantôme (Shadow Field)** : Utilisateur A crée `/users/userA` avec `{ ..., isAdmin: true }`. Attendu : `PERMISSION_DENIED`.
5. **Email forgé** : Utilisateur A envoie `weekStart: 9` (hors 0–6). Attendu : `PERMISSION_DENIED`.
6. **Horodatage client forgé** : Utilisateur A crée une boutique avec `createdAt: "2020-01-01"`. Attendu : `PERMISSION_DENIED`.
7. **Empoisonnement d'ID** : Utilisateur A crée `/users/userA/stores/invalid$id`. Attendu : `PERMISSION_DENIED`.
8. **Boutique orpheline / usurpation ownerId** : Utilisateur A crée `/users/userB/stores/s1`. Attendu : `PERMISSION_DENIED`.
9. **Tableau non borné** : Utilisateur A crée une boutique avec `products.size() == 151`. Attendu : `PERMISSION_DENIED`.
10. **Altération d'ownerId** : Utilisateur A met à jour une boutique pour changer `ownerId` vers `"userB"`. Attendu : `PERMISSION_DENIED`.
11. **Vente orpheline sans boutique parente** : Utilisateur A crée `/users/userA/stores/missing/dailySales/2026-12-18`. Attendu : `PERMISSION_DENIED`.
12. **Date invalide** : Utilisateur A crée `/users/userA/stores/s1/dailySales/18-12-2026`. Attendu : `PERMISSION_DENIED`.
