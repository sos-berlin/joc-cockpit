# Chronologie du Plan Quotidien

Les dépendances peuvent être appliquées aux workflows à l'aide des [Ressources - Tableaux de Condition](/resources-notice-boards), qui permettent à un Workflow dépendant d'attendre la publication d'une Annonce par un autre Workflow ou par l'utilisateur. Un ensemble de Workflows reliés par des dépendances est considéré comme un **Chemin Critique**.

Les dépendances du Workflow peuvent être appliquées pour tous les jours et pour des dates spécifiques du Plan Quotidien, par exemple :

- Le Workflow 1 s'exécute du lundi au vendredi.
- Le Workflow 2 s'exécute du lundi au dimanche et dépend de l'exécution précédente du Workflow 1.
- Le week-end, le Workflow 1 ne démarre pas. Pour permettre le démarrage du Workflow 2 le week-end, la dépendance est mise en correspondance avec le Plan Quotidien par l'utilisation de *Panneaux d'affichage programmables* : si aucun Ordre n'est annoncé pour le Workflow 1, la dépendance sera ignorée.

La sous-vue **Dépendances** permet d'afficher les Chemins Critiques comprenant plusieurs Workflows enchaînés par des dépendances.

Les utilisateurs qui souhaitent s'assurer que les Chemins Critiques sont achevés dans les délais peuvent utiliser la sous-vue [Plan quotidien - Chronologie](/daily-plan-timeline).

## Calendrier

Le Calendrier permet de sélectionner une date du Plan Quotidien pour laquelle les Chemins Critiques seront affichés.

- **Couleur rouge clair** : Les dates de plan passées qui sont fermées et qui ne permettront pas d'ajouter des Ordres.
- **Couleur verte** : Les dates de plan passées et futures qui sont ouvertes et qui permettront d'ajouter des Ordres.

Les opérations sur les dates de plan sont les suivantes :

- **Ouvrir le plan** : Cela se produit automatiquement si de nouveaux Ordres sont ajoutés pour une date du plan. Les utilisateurs peuvent rouvrir un plan fermé.
- **Fermer le plan** : Un plan ouvert est fermé et ne permet pas l'ajout d'Ordres. Cela se produit automatiquement pour les dates de plan passées avec un délai d'un jour. Les utilisateurs peuvent ajuster le paramètre correspondant à partir de la page [Réglages - Plan Quotidien](/settings-daily-plan). Les utilisateurs peuvent fermer un plan ouvert plus tôt pour empêcher l'ajout d'Ordres.

## Affichage de la chronologie

La sous-vue affiche les Chemins Critiques des Workflows reliés par des dépendances et présentant l’un des statuts suivants :

- **Intervention** : Le Chemin Critique nécessite une intervention de l’utilisateur pour être achevé. Parmi les raisons possibles, on peut citer :
  - Des Ordres manquants pour les Workflows qui publient des Annonces.
  - Les Ordres se trouvent dans un état qui les empêche d’avancer, par exemple des Ordres *échoués*, *suspendus* ou *à confirmer*.
- **Routine** : Le Chemin Critique n’est pas encore achevé, mais les Annonces requises sont disponibles ou des Ordres permettant de publier les Annonces associées ultérieurement sont disponibles.
- **Succès** : Le Chemin Critique est achevé avec succès et toutes les dépendances ont été résolues.

Les objets suivants sont affichés :

- **Workflow d'envoi** : Sur le côté gauche s'affiche le Workflow qui affiche les Annonces.
- **Annonce** : Dans la partie centrale s'affiche le nom du Tableau de Condition qui crée l'Annonce.
- **Workflow en attente** : Sur le côté droit s'affiche le Workflow qui attend ou consomme l'Annonce.

Les relations suivantes sont indiquées :

- **Workflow 'envoi** : Crée un ou plusieurs Annonces qui sont attendus/consommés par un ou plusieurs *Workflows en attente*.
- **Workflow en attente** : Attend/consomme un ou plusieurs Annonces provenant du même ou de différents *Workflows d'envoi*.

L'état de réalisation des dépendances est indiqué par des lignes :

- **Ligne de couleur bleue** : Un Annonce est indiqué pour un moment futur où l'Ordre du *Workflow d'envoi* commencera et créera l'Annonce.
- **Ligne de couleur verdâtre** : La dépendance n'est pas résolue, un Annonce a été publié mais n'est pas encore traité par tous les *Workflows en attente*.
  - **Workflow en attente en couleur verte** : Le *Workflow en attente* a été démarrée mais n'a pas encore été traité. L'Ordre du *Workflow en attente* est lancé mais n'a pas procédé à l'instruction qui vérifie les Annonces.
  - **Workflow en attente de couleur bleue** : L'Ordre du *Workflow en attente* est planifié pour démarrer à un moment ultérieur de la journée.
- **Ligne en couleur grise** : La dépendance est résolue, l'Annonce a été posté et a été consommé par un *Workflow en attente*.

## Filtres

### Filter: Chemin Critique

L'affichage des Chemins Critiques peut être limitée par des filtres:

- **Manquant**: Chemins Critiques qui incluent des Workfows pour lesquels manquent les Ordres.
- **Complété**: Chemins Critiques terminés avec succès.
- **Prévu**: Chemins Critiques avec des Ordres *prévus* pour une démarrage plus tard dans la journée.
- **\<*ètat-ordre*\>**: Chemins Critiques avec des Ordres dans un des *ètats-ordre*.

### Filter: Annonce

Les filtres permettent de limiter l'affichage des Chemins Critiques et des dépendances par les Annonces :

- **Annonce prévues** : Affiche les Chemins Critiques des Workflows pour lesquels des Annonces sont prévues, c'est-à-dire que les Ordres sont planifiés mais n'ont pas encore démarré et n'ont pas encore publié l'Annonce. Lorsqu'un Annonce est publié, son Annonce est abandonnée.
- **Annonce présents** : Affiche les Chemins Critiques des Workflows pour lesquels des Annonces ont été publiés et peuvent être traités. Si un Annonce est consommé par un Workflow, il sera abandonné et ne sera plus présent.

Si les deux boutons de filtrage sont actifs, les Annonce annoncés et publiés sont inclus, mais les dépendances qui ont été résolues et pour lesquelles les Annonces ont été consommés et ne sont plus présents sont exclues.

Si les deux boutons de filtrage sont inactifs, les Chemins Critiques de tous les Workflows et dépendances seront affichés, y compris les Annonces qui ont été annoncés, qui sont présents ou qui ont été consommés.

## Références

### Aide contextuelle

- [Configuration - Inventaire - Tableaux de Condition](/configuration-inventory-notice-boards)
- [Plan Quotidien](/daily-plan)
  - [Plan Quotidien - Dépendances](/daily-plan-dependencies)
- [Réglages - Plan Quotidien](/settings-daily-plan)
- [Ressources - Tableaux de Condition](/resources-notice-boards)

### Product Knowledge Base

- [JS7 - Daily Plan](https://kb.sos-berlin.com/display/JS7/JS7+-+Daily+Plan)
- [JS7 - Notice Boards](https://kb.sos-berlin.com/display/JS7/JS7+-+Notice+Boards)
  - [JS7 - Global Notice Boards](https://kb.sos-berlin.com/display/JS7/JS7+-+Global+Notice+Boards)
  - [JS7 - Plannable Notice Boards](https://kb.sos-berlin.com/display/JS7/JS7+-+Plannable+Notice+Boards)
- [JS7 - Workflow Instructions - Dependencies](https://kb.sos-berlin.com/display/JS7/JS7+-+Workflow+Instructions+-+Dependencies)  
  - [JS7 - PostNotices Instruction](https://kb.sos-berlin.com/display/JS7/JS7+-+PostNotices+Instruction)
  - [JS7 - ExpectNotices Instruction](https://kb.sos-berlin.com/display/JS7/JS7+-+ExpectNotices+Instruction)
  - [JS7 - ConsumeNotices Instruction](https://kb.sos-berlin.com/display/JS7/JS7+-+ConsumeNotices+Instruction)
