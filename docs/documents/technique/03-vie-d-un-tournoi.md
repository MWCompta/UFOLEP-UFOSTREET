# La vie d'un tournoi

Un tournoi suit toujours le même chemin, de sa création à son archivage. À chaque étape correspond un **statut**, affiché partout dans l'espace du chargé·e, qui décide de ce que voit le public et de ce qui reste modifiable.

## Les grandes étapes

<div class="schema">
  <div class="schema-etape"><span class="n">1</span><b>Création</b>Nom, dates, lieu, visuels, finale nationale.<span class="statut">Brouillon</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">2</span><b>Inscriptions</b>Formulaire public, validation des équipes.<span class="statut">Inscriptions ouvertes, puis closes</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">3</span><b>Planning</b>Génération, ajustement, publication, documents.<span class="statut">Inscriptions closes</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">4</span><b>Jour J</b>Accueil, scores, chrono, écran géant, phase finale.<span class="statut">En cours</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">5</span><b>Clôture</b>Résultats, trophées, exports, qualification nationale.<span class="statut">Terminé</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">6</span><b>Archivage</b>Lecture seule ; puis bilan de saison.<span class="statut">Archivé</span></div>
</div>
<p class="schema-legende">Le statut indiqué est celui du tournoi pendant l'étape. Le planning peut aussi être préparé pendant les inscriptions.</p>

## Les statuts et leurs passages

| Statut | Ce que voit le public | On peut passer à |
|---|---|---|
| Brouillon | Rien : le tournoi est invisible. | Inscriptions ouvertes, ou directement En cours |
| Inscriptions ouvertes | La page du tournoi, ses statistiques et le formulaire d'inscription (si l'inscription en ligne est prévue et que la date de clôture n'est pas passée). Dès que le planning est publié : planning, pages d'équipe et d'atelier, classement. | Inscriptions closes, ou En cours |
| Inscriptions closes | La même chose, formulaire fermé. | Inscriptions ouvertes (réouverture), ou En cours |
| En cours | Tout le direct : planning, équipes, classement, phase finale, écran géant (le planning est forcément publié : il faut un planning publié pour démarrer). | Terminé, par le bouton « Terminer le tournoi » |
| Terminé | La page des résultats, permanente. | Archivé |
| Archivé | La page des résultats, toujours visible. | Plus rien : c'est définitif. |

Le statut se change dans l'onglet « Infos ». Deux passages ont leur propre bouton, parce qu'ils engagent davantage : **« Démarrer le tournoi »** (onglet « Planning », il faut un planning publié) et **« Terminer le tournoi / voir les résultats »**. Un tournoi peut être **supprimé** tant qu'il n'a pas commencé (Brouillon, Inscriptions ouvertes ou closes), après avoir retapé son nom ; ensuite, il ne peut plus qu'être archivé.

## 1. Créer le tournoi

Depuis « Mon espace », le bouton « Créer un tournoi » ouvre un formulaire en quatre blocs : l'événement (nom, type, description), les dates et le lieu, les visuels (logo de la structure, affiche, facultatifs) et la question de la **finale nationale** : ce tournoi désigne-t-il l'équipe envoyée à la finale nationale ? (« Non » pour un tournoi intermédiaire qui qualifie seulement pour une finale départementale.) Un aperçu de la carte du tournoi se met à jour pendant la saisie.

Le tournoi est créé en **Brouillon**, avec toutes les valeurs du règlement UFOSTREET déjà remplies. Un tournoi existant peut aussi servir de modèle : le bouton « Dupliquer » de sa carte, dans « Mes tournois », en crée une copie.

## 2. Le paramétrer, onglet par onglet

L'espace d'un tournoi est organisé en onglets, à remplir **dans l'ordre** : une barre de préparation indique ce qui est fait et la prochaine étape. Deux onglets n'apparaissent qu'à leur heure : « Statistiques », en dernier, dès que le tournoi n'est plus en brouillon ; « Résultats », **en premier**, une fois le tournoi terminé.

| Onglet | Ce qu'on y fait |
|---|---|
| Résultats | Après la clôture : exports, qualification nationale, correction, trophées, archivage. |
| Infos | Nom, type d'événement, dates, lieu, description, statut, visuels, finale nationale, suppression. |
| Catégories | Choix des catégories officielles de la saison (11-14 ans et 15-17 ans, mixtes ou féminines) ou de catégories libres ; regroupement de catégories qui jouent ensemble. |
| Ateliers | Choix des activités dans le catalogue (ou création d'activités propres au comité), terrain, éducateur·rices, durée, barème, présence dans la rotation. Une répartition des familles suggérée par le livret est affichée à titre indicatif. |
| Format | Nombre de ruptures, défi 11 Story, cartes coachs, forfaits, qui saisit les résultats, critères de départage, phase finale et composition de ses rencontres. |
| Inscriptions | Inscriptions en attente à confirmer ou refuser ; réglages : inscription en ligne ou non, date de clôture, plafond d'équipes, liste d'attente, nombre de joueur·ses par équipe, champs obligatoires. |
| Équipes | Liste des équipes par catégorie et par statut, fiche de chaque équipe (joueur·ses, statut, dérogation, points de bonus), ajout manuel, import Excel (avec modèle vierge et fiche d'inscription papier), composition d'équipes à partir des inscrit·es seul·es. |
| Planning | Assistant, génération, ajustements, publication, documents PDF, planche de QR codes, démarrage du tournoi. |
| Plan du site | Image du lieu et position de chaque atelier. |
| Staff | Liens d'accès du staff, avec leur rôle, leurs ateliers et leur validité. |
| Statistiques | Chiffres du tournoi (dès qu'il n'est plus en brouillon). |

## 3. Ouvrir les inscriptions

Passé en « Inscriptions ouvertes », le tournoi apparaît dans la liste des tournois à venir de la page d'accueil du site (il y reste jusqu'à sa clôture). Le formulaire public propose deux choix : **inscrire une équipe complète** (rempli par le·la référent·e adulte) ou **s'inscrire seul·e** pour être placé·e dans une équipe. Pour chaque joueur·se, l'outil contrôle l'année de naissance (et le genre en catégorie féminine) : un écart produit un avertissement, que le·la chargé·e peut lever par une dérogation tracée. Pour un·e mineur·e, le·la référent·e atteste détenir l'autorisation parentale.

Les inscriptions arrivent **en attente** : le·la chargé·e les confirme ou les refuse dans l'onglet « Inscriptions ». Au-delà du plafond d'équipes, elles passent en liste d'attente si celle-ci est activée. Les équipes peuvent aussi être importées depuis le modèle Excel, ajoutées à la main, ou inscrites sur place le jour J par l'accueil.

## 4. Construire et publier le planning

Dans l'onglet « Planning », un assistant pose quelques questions (nombre de jours, horaires, durée d'un tour, nombre de tours, ruptures et temps forts, équipe en surnombre), puis le site **génère la rotation** en quelques secondes. Le·la chargé·e peut ensuite l'ajuster à la main : échanger deux équipes, déplacer une rencontre ; les conflits s'affichent aussitôt.

**Publier le planning** rend visibles les pages publiques (planning, pages d'équipe et d'atelier, classement) et fige une version, dont le numéro et la date figurent sur les documents imprimés : feuille de route de chaque équipe, fiche de chaque atelier, planning global, fiche d'inscription papier. Toute modification ultérieure repasse le planning en brouillon jusqu'à la republication ; le public continue de voir la dernière version publiée.

## 5. Le jour J

- **Démarrer le tournoi** (onglet « Planning ») le passe « En cours » et ouvre la saisie des résultats.
- **L'accueil** pointe les équipes présentes, déclare les forfaits, inscrit les retardataires.
- **Les animateur·rices** saisissent sur leur téléphone le résultat de leur atelier ; il compte immédiatement au classement.
- **La table de marque** voit toutes les rencontres (saisies ou manquantes), corrige avec un motif, lance chaque tour au **chronomètre**, absorbe un retard, ferme un atelier, pilote l'**écran géant** (annonce, podium) et conduit la **phase finale**.
- **Le public** suit tout sur son téléphone ; la page de chaque équipe met en avant sa prochaine station.
- Si la liste des équipes change (arrivée tardive, forfait), le·la chargé·e **recalcule la suite du planning** : les tours déjà commencés restent intacts, les suivants sont refaits avec la liste à jour.

## 6. Clôturer

Le bouton **« Terminer le tournoi / voir les résultats »** grave les résultats. Avant de valider, un avertissement liste ce qui n'est pas terminé (rencontres sans résultat, phase finale inachevée) ; rien n'est bloqué, mais une catégorie incomplète est signalée « Résultats incomplets ».

À la clôture, le site enregistre les **trophées** gagnés par les équipes. La page publique du tournoi devient une **page de résultats permanente** : podiums, classement final, tous les scores, équipes qualifiées. L'onglet « Résultats » de l'espace propose les exports (résultats et participants en Excel, palmarès en PDF), la **qualification nationale** (une équipe par catégorie, proposée par le site, confirmée par le·la chargé·e) et la correction d'un score, toujours avec un motif.

## 7. Archiver

Un tournoi terminé est **archivé** par le·la chargé·e (bouton « Archiver le tournoi ») ou, à défaut, **automatiquement 30 jours après sa fin**, chaque nuit. L'archivage automatique est suspendu tant qu'un tournoi qualifiant n'a pas confirmé sa qualification nationale ; l'architecte retrouve ces tournois dans la liste « Archivage suspendu » et peut les archiver en une fois.

Un tournoi archivé est en **lecture seule pour tout le monde** ; ses résultats, son classement et ses statistiques restent visibles, ses exports restent disponibles.

## 8. La saison

Chaque tournoi terminé alimente le **tableau de bord de saison** (page « Saison ») : tournois, équipes, participant·es, présence, filles et garçons, âges, affiliations, quartiers prioritaires, communes, fidélité des jeunes d'un tournoi à l'autre, comparaison des tournois, export Excel. L'architecte le consulte au niveau national ou pour un comité ; un·e chargé·e de tournoi pour son ou ses comités. Les catégories officielles et leurs années de naissance sont propres à chaque saison sportive (septembre à août).

> **À retenir** Un tournoi passe par six statuts : Brouillon, Inscriptions ouvertes, Inscriptions closes, En cours, Terminé, Archivé. Il est invisible au public en brouillon, se prépare onglet par onglet dans l'ordre, démarre quand le planning est publié, se clôt par « Terminer le tournoi » et s'archive (au plus tard 30 jours après) en lecture seule. Ses chiffres rejoignent alors le bilan de la saison.
