# Journal des versions

## 3.1.0 — Heures 12 h, voix Edge en conversation, mode libre, page Journal
- **Heures en 12 h (AM/PM) en anglais** partout (timeline, accueil, fiches, rappels, autopilote, messages et propositions du coach) ; le français reste en 24 h. Les champs d'heure natifs suivent la langue du système : en anglais ils sont remplacés par trois listes (heure · minute · AM/PM) ; les données restent stockées en « HH:MM » (aucune migration).
- **Conversation vocale avec voix Edge TTS** (voix neuronales, gratuit) via `POST /api/coach/speak` : phrase par phrase avec préchargement de la suivante. **Choix de la voix** et de la vitesse directement dans l'écran vocal (bouton « Voix », avec aperçu) ; 10 voix, indépendantes de celle des sermons. Repli automatique sur la voix du navigateur si `edge-tts` n'est pas disponible côté serveur.
- **Rôle « Libre »** : discussion normale sur tous les sujets (pas de cadrage habitudes, réponses plus longues, markdown, historique étendu) ; fonctionne aussi en vocal. Les autres rôles sont inchangés.
- **Page Journal dédiée** (`#/journal`, Profil → Mes journaux, carte de l'accueil) : liste par mois, recherche, statistiques (entrées, mois, jours d'affilée), écriture pour n'importe quel jour (nouvelle entrée, ‹ › ou calendrier), pré-remplissage, suppression, avertissement avant de quitter avec des modifications non enregistrées, export Markdown. Les données (`settings.journal`) sont inchangées ; la limite de 400 entrées est supprimée.
- **Le coach lit le journal** (entrées des 14 derniers jours, tronquées, utilisées avec délicatesse pour le chat, les sermons et les bilans). Interrupteur « Partager avec le coach » en haut de la page Journal (`settings.journalShare`). Le journal n'arrive au coach qu'une fois synchronisé dans `db.json`.

## 3.0.0 — Coach transversal + motivation
**Coach**
- **Rôles commutables** (pastille dans l'en-tête) : Coach, Planificateur, Analyste, Confident, Architecte. Le ton reste réglé à part.
- **Mémoire de long terme** : faits durables (objectifs, contexte) que le coach propose de retenir (validé d'un tap) ou que tu ajoutes/supprimes à la main ; injectés dans ses réponses.
- **Mode Architecte** : le coach propose des réglages d'interface (accent, thème, densité, jours de grâce, blocs de l'accueil) appliqués d'un tap et annulables, et note des idées de fonctionnalités dans un **carnet** exportable en Markdown. Il ne modifie jamais le code de l'app.
- **Bilan mensuel** (manuel + automatique le 1er du mois, désactivable côté serveur) ; bilans hebdo/quotidiens existants conservés.
- **Conversation vocale mains libres** : écoute → réponse courte lue à voix haute → les propositions sont annoncées et validées par « oui » / « non ». Toucher l'orbe interrompt la voix. (Reconnaissance et voix du navigateur.)
**Motivation**
- **Jours de grâce** (0/1/2 par semaine glissante) pour les séries, côté app et côté coach.
- **Insights** : « quand tu fais X, tes autres habitudes montent à… » (corrélation, avec effectifs et mise en garde), aussi fournis au coach.
- **Défis** (« N jours sur S » pour une habitude), **journal du jour** pré-rempli, **accueil personnalisable** (blocs masquables et réordonnables), **mode focus** (compte à rebours, respiration, ambiance pluie/océan générée, notifications masquées, temps imputable à une tâche).

## 2.9.0 — Le coach branché sur l'autopilote
- Fiche Autopilote : champ « Comment te sens-tu aujourd'hui ? » + **Demander au coach**. Le coach résume le plan, annote chaque bloc, peut conseiller de **reporter** (décoché par défaut) ou fixer un « pas avant HH:MM » ; le moteur replanifie alors lui-même.
- Garde-fous côté serveur (`/api/coach/plan`) : ids inconnus et heures invalides ignorés ; le coach ne crée ni n'invente aucune heure, il ne dispose que de ces deux leviers.
- Chat : nouvelle proposition **Ouvrir l'autopilote** quand tu demandes d'organiser ta journée.

## 2.8.0 — Autopilote du jour
- Nouveau moteur `js/autopilot.js` (déterministe, hors-ligne, sans IA) : replace les **tâches en retard**, résout les **chevauchements**, place les tâches **sans horaire** et celles de la **boîte de réception** dans les plages libres.
- Règles de sécurité : seules les tâches ponctuelles non terminées bougent ; habitudes, récurrences, éléments terminés et chronomètre en cours restent des ancres fixes.
- Interface : bouton ✨ dans la timeline (pastille = nombre d'ajustements), carte sur l'accueil, fiche de plan avec cases à décocher, réglages (début/fin de journée, pause entre blocs, inclure la boîte de réception), **Appliquer** puis **Annuler** en un tap.

## 2.7.1 — Correctifs UI/UX
- **Dark mode** : textes invisibles corrigés (l'« encre » d'accent était quasi noire en sombre). Toutes les teintes (fonds doux, pastilles, heatmap) sont désormais dérivées de l'accent, en clair comme en sombre. Nouveau `js/theme.js` : accent éclairci automatiquement si trop foncé, texte sur accent blanc ou foncé selon le contraste.
- **Couleur du thème** : plantage au démarrage (`Profile` non défini) corrigé ; le choix de couleur ne casse plus le mode sombre.
- **Couleurs des blocs** : icônes, coches et textes lisibles sur toute couleur (clair et sombre).
- **Timeline** : blocs à venir n'étaient plus grisés ; glisser-déposer réécrit (appui long → glisser → relâcher, étiquette d'heure, repère, défilement automatique, Annuler). Appui long sans bouger = menu rapide. La durée n'est plus modifiée.
- **Coach** : actions Copier / Modifier / Relancer / Supprimer toujours visibles (le survol n'existe pas au toucher) et enfin fonctionnelles, y compris sur les réponses du coach. Modifier ou relancer régénère la réponse sans dupliquer la question ; supprimer une question retire sa réponse (et l'audio).
- Transitions d'écran limitées aux changements d'écran (elles bloquaient les appuis lors des rafraîchissements).

## 2.6.0 — Timeline minimaliste + minuteur automatique
- Anneau de progression des habitudes corrigé (SVG, extrémités arrondies, plus d'encoches).
- Timeline épurée : pastille fine, progression en dégradé, heure actuelle en gras à gauche (plus de barre horizontale), « 58 min restantes ».
- Le minuteur démarre tout seul au début d'un bloc et s'arrête (et enregistre) à sa fin, avec notification de début et de fin. Abandonner/terminer manuellement empêche le redémarrage automatique.

## 2.5.0 — Minuteur sur les blocs de la timeline
- Bouton **Démarrer** sur les éléments de la timeline qui ont une durée (tâches, habitudes) ; barre flottante avec temps écoulé, pause/reprise, terminer, abandonner.
- Le **temps réellement passé** est enregistré (`spent` dans `db.json`). Habitude de type Temps : il s'ajoute à la valeur du jour. Tâche : terminée automatiquement si la durée prévue est atteinte, sinon proposition « Terminer la tâche ».
- Statistiques de time blocking : « Réalisé » = temps réel (à défaut, durée prévue des éléments terminés).
- Le minuteur survit au rechargement de l'app (horodatage) ; alerte quand la durée prévue est atteinte ; confirmation avant de basculer d'un minuteur à un autre ; < 30 s non enregistré.
- Le coach voit `spent_minutes` et peut comparer avec le temps prévu.

## 2.4.0 — Habitudes mesurables + notes
- Trois types d'habitude : **Coche**, **Quantité** (unité libre, décimales) et **Temps** (30 min, 0,5h, 1h30, 3h… sans limite).
- Saisie flexible (`30`, `30 min`, `0,5h`, `1h30`, `1:30`, `2 heures`), boutons rapides réglables par habitude (+10 min, +1 page…), « Objectif atteint », correction (−), remise à zéro.
- Régularité pondérée (5/10 pages = 50 %) ; la **série** exige un seuil réglable par habitude (100 % par défaut).
- Une note par jour et par habitude, un « Pourquoi » permanent, option « ne pas partager avec le coach ».
- Le coach reçoit valeurs, objectifs, 7 derniers jours, notes (si partagées) et « pourquoi ».
- Fiche habitude : volume sur 14 jours, total / moyenne / meilleur jour, journal de notes.
- `db.json` : nouveau champ optionnel `entries` (valeurs + notes) ; `completions` reste « jours atteints » (scripts inchangés).
- Conversion en un appui d'un objectif texte (« 180 min », « 10 chapitres »).
- Correction : liste des boutons rapides (virgule décimale préservée).

## 2.3.0 — Coach : propositions, examen guidé, versets, résumé hebdo, fournisseurs de voix
## 2.2.0 — Coach IA (chat, sermons audio, autonomie, Web Push)
## 2.1.0 — Synchronisation `db.json` via `server.py`
## 2.0.0 — Réécriture : thème Structured, timeline, calendrier, statistiques, PWA
