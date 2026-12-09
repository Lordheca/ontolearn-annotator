<!--
About page text (F1-22). Edit it freely, then rebuild the app.
- Each section starts with a line "## Title {#id}". Keep the {#id} exactly as it is:
  it must match src/app/about/sections.ts, and other pages may link to it.
- Formatting: **bold**, "- " for a list, "1. " for a numbered list, `code`.
  Two bold parts must not touch: write "**A**: **B**", never "**A:****B**".
- en.md, fr.md and ja.md must have the same sections, in the same order (a test checks this).
- Anything above the first "## " line (like this note) is not shown on the page.
-->

## Qu'est-ce qu'OntoLearnAI Annotator ? {#intro}

OntoLearnAI Annotator est un outil pour annoter des collections d’images. Ce guide prend comme exemple le workflow des cristaux d’eau. Chaque image suit le même parcours :

1. **Téléversement.** Les images sont ajoutées à un projet, une par une ou dans un zip, avec ou sans catégorie.
2. **Suggestion ML.** Le modèle examine chaque nouvelle image et propose ses trois catégories les plus probables.
3. **Annotation.** Un annotateur dessine chaque cristal sur l’image et lui donne une catégorie, ainsi qu’une qualité pour les cristaux réguliers.
4. **Revue.** Les utilisateurs votent sur la qualité de chaque cristal, et chaque version enregistrée est conservée dans l’historique de l’image.

La **catégorie actuelle** d’une image est celle que son annotateur lui a donnée. Tant qu’elle n’est pas annotée, c’est la catégorie avec laquelle elle a été téléversée, s’il y en a une.

## Connexion et langue {#sign-in}

1. Sur la page de connexion, saisissez votre adresse e-mail.
2. Ouvrez le lien de connexion qui vous est envoyé. Il est valable 24 heures et ne fonctionne qu’une fois. S’il n’arrive pas, vérifiez vos courriers indésirables.

Il n’y a pas de mot de passe. Si la page de connexion propose aussi un bouton GitHub, vous pouvez vous connecter avec GitHub.

Pour changer de langue, ouvrez le menu utilisateur (en haut à droite) → **Paramètres du compte** → **Langue préférée**. Le thème et le stylo utilisé dans l’annotateur s’y règlent aussi.

## Rôles {#roles}

Chaque membre d’un projet est **Admin** ou **Utilisateur**.

- **Tout le monde** peut voir le Tableau de bord, les Données, les Annotations et l’Historique, téléverser des images, annoter et archiver une image.
- Les **Utilisateurs** (les experts) votent sur la qualité. Ils peuvent supprimer une image qu’ils ont téléversée, tant que personne d’autre ne l’a annotée.
- Les **Admins** modifient les paramètres du projet, restaurent les images archivées et peuvent supprimer n’importe quelle image. Ils peuvent annoter, mais ne votent pas.

Pour ajouter quelqu’un à un projet ou changer son rôle, contactez le coordinateur du projet (nom à confirmer).

## Configurer un projet {#project-setup}

Un nouveau projet a besoin de trois choses, listées dans **Bien démarrer** (le bandeau en haut du projet) :

1. **Types de classes** (Paramètres → Types de classes) : les catégories parmi lesquelles les annotateurs choisissent. Nécessaire pour annoter.
2. **Le workflow YAML** (Paramètres → Annotations) : les étapes que suivent les annotateurs. Nécessaire pour annoter. Quand le fichier du workflow change, téléversez-le ici à nouveau.
3. **Types de sources** (Paramètres → Types de sources) : décrivent d’où viennent les images. Nécessaire pour téléverser.

Paramètres → Utilisateurs liste les membres du projet. Pour ajouter, modifier ou retirer un membre, contactez le coordinateur du projet (nom à confirmer).

## Téléverser des images {#upload}

Allez dans **Données → Téléverser des données** et choisissez un type de source. Ensuite :

- **Images :** jusqu’à 50 à la fois. Chacune peut recevoir une catégorie de la liste (facultatif). Au-delà de 50, utilisez un zip.
- **Un zip :** le zip est lu sur votre ordinateur et ses images sont envoyées par groupes de 10, avec une barre de progression. Gardez l’onglet ouvert jusqu’à la fin. Si le téléversement s’arrête (onglet fermé, connexion perdue), choisissez à nouveau le même zip : il reprend là où il s’était arrêté.

Pour donner leurs catégories aux images d’un zip, placez un fichier d’étiquettes (`.csv` ou `.xlsx`) à la racine du zip, ou dans son dossier unique. Il lui faut deux colonnes, `image_name` et `label` (ou `Img_name` et `Label`). L’étiquette est le code de la classe, par exemple `1.1` :

```
image_name;label
201809043198.jpg;1.1
```

Ne sont pas téléversés : les images de plus de 20 Mo, les fichiers qui ne sont pas des images, les images déjà présentes dans le projet, et les images trouvées dans l’archive (on vous propose de les restaurer).

Après un téléversement, l’onglet **Sources** de la page Données montre chaque téléversement avec son statut, le nombre de catégories importées et un bouton **Problèmes** qui liste chaque fichier ignoré et pourquoi.

## Onglet Données {#data}

La page Données liste toutes les images du projet sauf celles archivées, une page à la fois : leur **Nom**, leur **Date de mise en ligne**, leur **Suggestion du modèle** et leur **Catégorie actuelle**.

Pour retirer une image, ouvrez **Archiver ou supprimer** sur sa ligne :

- **Archiver** cache l’image de toutes les pages, y compris l’annotateur. Ses annotations sont conservées, et un admin peut la restaurer depuis **Paramètres → Images archivées**.
- **Supprimer définitivement** efface l’image et tout ce qui y est attaché. C’est irréversible ; il faut cliquer deux fois pour confirmer.

Les admins peuvent supprimer n’importe quelle image. Les autres membres ne peuvent supprimer que les images qu’ils ont téléversées, tant que personne d’autre ne les a annotées. Les images téléversées avant que l’auteur du téléversement soit enregistré ne peuvent être supprimées que par un admin. Une image peut aussi être archivée depuis la page de l’annotateur.

## Suggestions ML {#ml-suggestions}

Après un téléversement, le modèle classe chaque nouvelle image en arrière-plan, sur l’ordinateur lui-même. Cela prend de quelques secondes à une minute par image ; après un gros zip, les suggestions continuent d’apparaître pendant des heures.

Pour chaque image, il propose les trois catégories les plus probables, chacune avec un pourcentage de confiance. Tant que le modèle n’est pas passé, la suggestion affiche **En attente** ; vous pouvez annoter en attendant.

Une suggestion est la meilleure hypothèse du modèle, pas une réponse : vérifiez-la toujours sur l’image. Les suggestions apparaissent dans le panneau **Suggestions ML** de l’annotateur, dans les tableaux Données et Annotations, et dans le graphique du Tableau de bord. Dans l’annotateur, vous pouvez aussi dessiner une zone et la confirmer pour obtenir une suggestion pour ce cristal (voir Annoter une image).

## Annoter une image {#annotator}

Ouvrez une image depuis la page **Annotations** : **Annoter**, ou **Modifier** si elle est déjà annotée. L’image et les étapes sont à droite. À gauche se trouvent le panneau **Suggestions ML** et, une fois l’image annotée, le panneau **Qualité des cristaux**.

Les étapes se font un cristal à la fois :

1. **Sélectionner la zone du cristal :** dessinez autour du cristal, puis appuyez sur **Confirmer la Sélection de Zone**.
2. **Classe du cristal :** choisissez sa catégorie. La catégorie actuelle et les suggestions du modèle pour ce cristal sont proposées en premier sous **Suggestions** ; **Afficher toutes les classes** ouvre la liste complète.
3. Pour un cristal **régulier**, **Qualité du cristal :** Faible, Moyenne ou Élevée. Pour un cristal **irrégulier**, **Type irrégulier :** choisissez une classe plus précise ou gardez le groupe, puis répondez à **Voulez-vous annoter des sous-catégories ?** Pour chaque sous-catégorie, dessinez sa zone et ajoutez ses classes dans l’ordre (1 = la plus proche) ; **Ajouter une autre sous-catégorie ?** recommence.
4. **Y a-t-il d’autres cristaux à annoter ?** Oui revient à l’étape 1 ; Non termine.
5. Appuyez sur **Enregistrer les Annotations**. Rien n’est enregistré avant. **Arrêter le Flux** quitte l’image ; les étapes non enregistrées sont perdues.

**Dessin :** deux outils, **Rectangle** et **Polygone**, plus le zoom, **Ajuster l’image** et **Plein écran**. Le polygone se dessine de l’une de deux façons, choisie dans **Paramètres du compte → Stylo** : **Standard** (cliquer et glisser les bords) ou **Sommets** (cliquer pour placer chaque point, puis **Terminer** les relie ; **Annuler le dernier point** retire le dernier).

**Revenir en arrière :** **Étape Précédente** revient à une étape antérieure. Tout ce qui suit est effacé, après confirmation.

**Modifier plus tard :** une image enregistrée s’ouvre avec un message indiquant que vous modifiez une annotation enregistrée. Utilisez **Étape Précédente** pour atteindre ce que vous voulez changer, puis enregistrez à nouveau. La version précédente est conservée dans l’historique.

**Messages possibles :**

- Quelqu’un d’autre a enregistré cette image après que vous l’avez ouverte : vos modifications n’ont pas été enregistrées. Rechargez la page.
- Cette annotation a été faite avec une version antérieure du workflow : les étapes ont été restaurées jusqu’à un certain point ; continuez à partir de là.
- Cette image a été annotée avant que les annotations soient modifiables (images anciennes) : consultez l’annotation, ou annotez à nouveau. L’ancienne annotation n’est remplacée qu’à l’enregistrement.

## Vote sur la qualité {#quality-voting}

Seuls les **cristaux réguliers** ont une qualité ; les cristaux irréguliers et les sous-catégories n’en ont pas. Sur la page de l’annotateur d’une image annotée, le panneau **Qualité des cristaux** a une ligne par cristal régulier.

- Les **Utilisateurs** (les experts) votent Faible, Moyenne ou Élevée. La qualité que vous donnez en annotant compte comme votre vote. Vous pouvez changer de vote à tout moment.
- Avant de voter, vous ne voyez que le nombre de votes. Ensuite, vous voyez combien de votes a chaque valeur, jamais qui a voté quoi.
- La **Qualité Finale** est la valeur qui a le plus de votes. En cas d’égalité : **Indécis (égalité)**.
- Les **Admins** voient les résultats mais ne votent pas.
- Les votes sont remis à zéro quand un cristal est redessiné ou que sa catégorie change lors d’une modification. Modifier un autre cristal, ou seulement la qualité, les conserve. Les votes remis à zéro restent visibles dans l’historique.
- Cristaux annotés avant l’existence des votes : enregistrez l’image à nouveau pour pouvoir voter.

## Onglet Annotations {#annotations}

La page Annotations liste les images avec leur **Statut** (Terminé ou En Attente), leur nombre d’**Annotations**, la date de **Dernière Annotation**, les **Annotateurs**, la **Suggestion du modèle**, la **Catégorie actuelle** et la **Qualité Finale** (par cristal ; **Indécis** en cas d’égalité).

Cherchez par nom de fichier, ou filtrez **Tous**, **Annotés**, **En Attente** ou **Cristaux Indécis**. Sur chaque ligne :

- **Annoter** ou **Modifier** ouvre l’annotateur ;
- **Voir** montre les zones dessinées ;
- **Historique (n)** ouvre les versions passées de l’image.

## Historique {#history}

Chaque enregistrement conserve la version qu’il remplace. Ouvrez l’historique avec **Historique (n)** dans le tableau des Annotations ou sur la page de l’annotateur. Les versions sont listées de la plus récente à la plus ancienne, l’actuelle en haut : qui l’a enregistrée, quand, combien de cristaux, et quelle version du workflow.

- **Voir** montre les zones de cette version, ses cristaux (classe, qualité, sous-catégories) et, si possible, ses étapes. Les versions anciennes peuvent ne montrer que les cristaux ; une note explique pourquoi.
- **Comparer avec l’actuelle** marque chaque cristal **Ajouté**, **Supprimé**, **Modifié** ou **Inchangé**.

Il n’y a pas de restauration. Pour revenir à une version antérieure, modifiez l’image et enregistrez-la à nouveau.

## Tableau de bord {#dashboard}

Le Tableau de bord du projet montre :

- **Données**, **Données annotées** et **Utilisateurs** : combien d’images, combien sont annotées, combien de membres.
- **Précision du modèle (test)** : à quelle fréquence le modèle avait raison sur ses images de test, mesurée lors de son entraînement. Elle indique à quel point se fier aux suggestions ML, pas la qualité des annotations.
- Combien d’images le modèle actuel a classées. Tant que ce nombre est inférieur au total, des suggestions sont encore en cours de calcul.
- **Catégories actuelles** : combien d’images ont chaque catégorie actuelle (la classification du projet), et combien n’en ont pas encore.
- **Suggestions ML** : combien d’images ont chaque suggestion ML principale, et combien le modèle n’a pas encore classées.

## Glossaire {#glossary}

- **Cristal d’eau :** une zone dessinée autour d’un cristal d’eau, avec sa classe.
- **Cristal régulier / irrégulier :** déterminé par la classe. Les cristaux irréguliers peuvent avoir des sous-catégories et n’ont pas de qualité.
- **Sous-catégorie :** une partie d’un cristal irrégulier, dessinée et classée séparément.
- **Catégorie / catégorie actuelle :** la classe donnée à une image ou à un cristal / celle qui compte maintenant : celle de l’annotateur, ou celle du téléversement tant que l’image n’est pas annotée.
- **Classification :** les catégories comptées sur de nombreuses images (Tableau de bord).
- **Suggestion ML :** les trois catégories les plus probables selon le modèle, avec leur confiance.
- **Qualité / Qualité Finale :** la note d’un expert / la majorité de tous les votes.
- **Types de classes :** la liste des classes qu’utilise un projet (Paramètres).
- **Source / type de source :** un téléversement / le genre de téléversement.
- **Archive :** caché, pas supprimé ; un admin peut le restaurer.
- **Workflow :** les étapes que demande l’annotateur, définies dans Paramètres → Annotations.

## Qui contacter {#contact}

Pour un accès, un rôle, ou tout ce qui ne fonctionne pas, contactez le coordinateur du projet (nom à confirmer).

La documentation technique (installation et mise à jour du système) est conservée avec le code, pour la personne qui en assure la maintenance.
