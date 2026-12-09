<!--
About page text (F1-22). Edit it freely, then rebuild the app.
- Each section starts with a line "## Title {#id}". Keep the {#id} exactly as it is:
  it must match src/app/about/sections.ts, and other pages may link to it.
- Formatting: **bold**, "- " for a list, "1. " for a numbered list, `code`.
  Two bold parts must not touch: write "**A**: **B**", never "**A:****B**".
- en.md, fr.md and ja.md must have the same sections, in the same order (a test checks this).
- Anything above the first "## " line (like this note) is not shown on the page.
-->

## What OntoLearnAI Annotator is {#intro}

OntoLearnAI Annotator is a tool for annotating collections of images. This guide uses the water-crystal workflow as its example. Every image follows the same path:

1. **Upload.** Images are added to a project, one by one or in a zip, with or without a category.
2. **ML suggestion.** The model looks at each new image and suggests its three most likely categories.
3. **Annotation.** An annotator draws each crystal on the image and gives it a category, and a quality for regular crystals.
4. **Review.** Users vote on the quality of each crystal, and every saved version is kept in the image's history.

An image's **current category** is the one its annotator gave it. Until it is annotated, it is the category it was uploaded with, if any.

## Signing in and language {#sign-in}

1. On the login page, enter your email address.
2. Open the sign-in link sent to you. It is valid for 24 hours and works once. If it does not arrive, check your spam folder.

There is no password. If the login page also shows a GitHub button, you can sign in with GitHub instead.

To change the language, open the user menu (top right) → **Account Settings** → **Preferred Language**. The theme and the pen used in the Annotator are set there too.

## Roles {#roles}

Each member of a project is an **Admin** or a **User**.

- **Everyone** can see the Dashboard, Data, Annotations and History, upload images, annotate, and archive an image.
- **Users** (the experts) vote on quality. They can delete an image they uploaded, as long as nobody else has annotated it.
- **Admins** change the project settings, restore archived images and can delete any image. Admins can annotate, but they do not vote.

To add someone to a project or change their role, contact the project coordinator (name to be confirmed).

## Setting up a project {#project-setup}

A new project needs three things, listed in **Getting started** (the banner at the top of the project):

1. **Class types** (Settings → Class Types): the categories annotators choose from. Needed to annotate.
2. **The workflow YAML** (Settings → Annotations): the steps annotators follow. Needed to annotate. When the workflow file changes, upload it here again.
3. **Source types** (Settings → Source Types): describe where images come from. Needed to upload.

Settings → Users lists the members of the project. To add, change or remove a member, contact the project coordinator (name to be confirmed).

## Uploading images {#upload}

Go to **Data → Upload Data** and choose a source type. Then:

- **Images:** up to 50 at once. Each can be given a category from the list (optional). For more than 50, use a zip.
- **A zip:** the zip is read on your computer and its images are sent in groups of 10, with a progress bar. Keep the tab open until it finishes. If the upload stops (tab closed, connection lost), choose the same zip again: it continues where it stopped.

To give the images of a zip their categories, put one label file (`.csv` or `.xlsx`) at the top of the zip, or inside its single folder. It needs two columns, `image_name` and `label` (or `Img_name` and `Label`). The label is the class code, for example `1.1`:

```
image_name;label
201809043198.jpg;1.1
```

Not uploaded: images over 20 MB, files that are not images, images already in the project, and images found in the archive (you are offered to restore them instead).

After an upload, the **Sources** tab of the Data page shows each upload with its status, how many categories were imported, and a **Problems** button listing every file that was skipped and why.

## Data tab {#data}

The Data page lists every image of the project except archived ones, one page at a time: its **Name**, when it was uploaded, its **ML suggestion** and its **Current category**.

To remove an image, open **Archive or delete** in its row:

- **Archive** hides the image from every page, including the Annotator. Its annotations are kept, and an admin can restore it from **Settings → Archived images**.
- **Delete permanently** removes the image and everything attached to it. It cannot be undone; you click twice to confirm.

Admins can delete any image. Other members can delete only images they uploaded, while nobody else has annotated them. Images uploaded before the uploader was recorded can only be deleted by an admin. An image can also be archived from the Annotator page.

## ML suggestions {#ml-suggestions}

After an upload, the model classifies each new image in the background, on the computer itself. It takes from a few seconds to a minute per image, so after a large zip, suggestions keep appearing for hours.

For each image it suggests the three most likely categories, each with a confidence percentage. Until the model has run, the suggestion shows **Pending**; you can annotate in the meantime.

A suggestion is the model's best guess, not an answer: always check it against the image. Suggestions appear in the **ML suggestions** panel of the Annotator, in the Data and Annotations tables, and in the Dashboard chart. In the Annotator you can also draw a region and confirm it to get a suggestion for that crystal (see Annotating an image).

## Annotating an image {#annotator}

Open an image from the **Annotations** page: **Annotate**, or **Edit** if it was already annotated. The image and the steps are on the right. On the left are the **ML suggestions** panel and, once the image is annotated, the **Crystal quality** panel.

The steps go one crystal at a time:

1. **Select crystal area:** draw around the crystal, then press **Confirm Area Selection**.
2. **Crystal class:** choose its category. The current category and the model's suggestions for this crystal are offered first under **Suggested**; **Show all classes** opens the full list.
3. For a **regular** crystal, **Crystal quality:** Low, Medium or High. For an **irregular** crystal, **Irregular type:** choose a more specific class or keep the group, then answer **Do you want to annotate sub-categories?** For each sub-category, draw its area and add its classes in order (1 = closest match); **Add another sub-category?** repeats this.
4. **Are there other crystals to annotate?** Yes goes back to step 1; No finishes.
5. Press **Save Annotations**. Nothing is saved before this. **Stop Workflow** leaves the image; unsaved steps are lost.

**Drawing:** two tools, **Rectangle** and **Polygon**, plus zoom, **Fit image** and **Fullscreen**. The polygon draws in one of two ways, chosen in **Account Settings → Pen**: **Standard** (click and drag the edges) or **Vertices** (click to place each point, then **Done** connects them; **Undo last point** removes the last one).

**Going back:** **Previous Step** returns to an earlier step. Everything after it is discarded, after a confirmation.

**Editing later:** a saved image opens with the message "You are editing a saved annotation". Use **Previous Step** to reach what you want to change, then save again. The previous version is kept in the History.

**Messages you may see:**

- Someone else saved this image after you opened it: your changes were not saved. Reload the page.
- This annotation was made with an earlier version of the workflow: the steps up to a point were restored; continue from there.
- This image was annotated before annotations could be edited (older images): view the annotation, or annotate again. The old annotation is replaced only when you save.

## Quality voting {#quality-voting}

Only **regular crystals** have a quality; irregular crystals and sub-categories do not. On the Annotator page of an annotated image, the **Crystal quality** panel has one row per regular crystal.

- **Users** (the experts) vote Low, Medium or High. The quality you give while annotating counts as your vote. You can change your vote at any time.
- Before you vote you see only the number of votes. After, you see how many votes each value has, never who voted what.
- **Final quality** is the value with the most votes. A tie is **Undecided (tie)**.
- **Admins** see the results but do not vote.
- Votes are reset when a crystal is redrawn or its category changes in an edit. Editing another crystal, or only the quality, keeps them. Reset votes stay visible in the History.
- Crystals annotated before voting existed: save the image again to vote on them.

## Annotations tab {#annotations}

The Annotations page lists the images with their **Status** (Complete or Pending), number of **Annotations**, **Last Annotated** date, **Annotators**, **ML suggestion**, **Current category** and **Final quality** (per crystal; **Undecided** for a tie).

Search by file name, or filter **All**, **Annotated**, **Pending** or **Has undecided crystals**. In each row:

- **Annotate** or **Edit** opens the Annotator;
- **View** shows the drawn regions;
- **History (n)** opens the past versions of the image.

## History {#history}

Every save keeps the version it replaces. Open the history with **History (n)** in the Annotations table or on the Annotator page. Versions are listed newest first, the current one on top: who saved it, when, how many crystals, and which workflow version.

- **View** shows that version's regions, its crystals (class, quality, sub-categories) and, when possible, its steps. Older versions may show only the crystals; a note says why.
- **Compare with current** marks each crystal **Added**, **Removed**, **Changed** or **Unchanged**.

There is no restore. To go back to an older version, edit the image and save it again.

## Dashboard {#dashboard}

The project's Dashboard shows:

- **Data**, **Annotated Data** and **Users**: how many images, how many are annotated, how many members.
- **Model test accuracy**: how often the model was right on its test images, measured when it was trained. It tells you how far to trust the ML suggestions, not how good the annotations are.
- How many images the current model has classified. While this is below the total, suggestions are still being computed.
- **Current categories**: how many images have each current category (the classification of the project), and how many have none yet.
- **ML suggestions**: how many images have each top ML suggestion, and how many the model has not classified yet.

## Glossary {#glossary}

- **Water crystal:** one region drawn around a water crystal, with its class.
- **Regular / irregular crystal:** set by the class. Irregular crystals can have sub-categories and have no quality.
- **Sub-category:** a part of an irregular crystal, drawn and classified on its own.
- **Category / current category:** the class given to an image or crystal / the one that counts now: the annotator's, or the upload's label until the image is annotated.
- **Classification:** categories counted across many images (Dashboard).
- **ML suggestion:** the model's three most likely categories, with their confidence.
- **Quality / Final quality:** one expert's rating / the majority of all votes.
- **Class types:** the list of classes a project uses (Settings).
- **Source / source type:** one upload / the kind of upload it is.
- **Archive:** hidden, not deleted; an admin can restore it.
- **Workflow:** the steps the Annotator asks, defined in Settings → Annotations.

## Who to contact {#contact}

For access, roles, or anything that does not work, contact the project coordinator (name to be confirmed).

Technical documentation (installing and updating the system) is kept with the code, for whoever maintains it.
