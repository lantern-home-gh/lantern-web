---
title: "Recipes"
description: "Keep the family's recipes in one box, add them from a link or by hand, and cook from them step by step."
sidebar:
  order: 10
---

The recipe box keeps the family's recipes, with their photos, times, ingredients, and steps. Add one by pasting its link from a recipe website, or type it in. Then plan it for a meal, add its ingredients to the shopping list, and cook it a step at a time.

**What you need first:** Lantern set up, and you signed in as an adult or admin to add recipes ([Getting started](../index.md#getting-started)). To add recipes from links, an admin turns that on first (below).

## Find a recipe

1. In the sidebar, choose **Meals**, then **Recipes** at the top.

   You see the **Recipe box**: a card for each recipe, with the family's average rating and when it was last made.

   ![The recipe box: a card for each recipe with its picture, the family's rating, and when it was last made, under the search and filters](./images/recipes.webp)

2. Type into **Search recipes or ingredients**, such as "chicken". Or choose **Favourites** or **Not made lately**, or open **Tags** and pick one.
3. Choose a recipe to open it.

## Turn on adding from links

Lantern fetches a recipe's page only when an admin allows it.

1. In the sidebar, under **Settings**, choose **Household**.
2. Turn on **Add recipes from links**.
3. Choose **Save**.

When someone pastes a link, Lantern fetches that page and its photo, once, and nothing else.

## Add a recipe from a link

1. On the **Recipe box**, choose **Add recipe**.

   You see **Add a recipe**.

2. Copy the recipe's link from your browser, and paste it into **Paste a recipe's link**.
3. Choose **Get recipe**.

   After a few seconds, the recipe opens with "Imported. Check it over. It's already in the box."

4. Check the ingredients and steps, change anything that's wrong, and choose **Save recipe**.

Most recipe websites work. A TikTok, Instagram, or Facebook post works too, when its caption has the recipe in it, and so does a YouTube Short or video whose description has it: copy the link with the app's **Share** button and paste it here. When a caption or description is written in sentences and AI is set up, choose **Read it with AI** to have the AI turn it into a recipe.

A page without a recipe opens the form with whatever Lantern could find, for you to finish.

## Type a recipe in

1. On the **Recipe box**, choose **Add recipe**, then **Type it in instead**. (When adding from links is off, **Add recipe** opens the form straight away.)

   You see **New recipe**.

2. Type the **Title**, and if you like the **Servings**, the times in minutes, and its **Link**.
3. Under **Ingredients**, type one per line, such as "200 g spaghetti". A line ending in a colon, such as "For the sauce:", starts a section.

   Under **How they read**, you see each line split into its amount, unit, and name. Check they look right.

4. Under **Method**, type one step per line.
5. Add **Tags**, separated by commas, such as "quick, pasta", and **Notes** if you like.
6. Turn on **Favourite** for a family favourite.
7. Choose **Save recipe**.

   The recipe opens, as it shows in the box.

## Give a recipe a photo

A recipe's cover photo shows on its page and on its card in the box. A recipe from a link usually brings one. You can add your own, or swap the one it came with.

1. On the recipe's page, choose **Edit**. (A new recipe's form has the same field at its top.)
2. Under **Cover photo**, choose **Upload a photo**, or **Replace photo** when it has one, and pick a photo on your device.

   The photo shows in the frame beside the buttons.

3. Choose **Save recipe**.

   The recipe opens with its new photo.

**Remove photo** takes the photo off when you save. Lantern makes the photo smaller before sending it and keeps its own copy, without where the photo was taken.

## Use a recipe

On a recipe's page:

- **Servings:** choose **More servings** or **Fewer servings**, and the ingredients change to match.
- **Cook:** follow it a step at a time (below).
- **Add to grocery list:** put its ingredients on the shopping list, at the servings shown ([Planning meals](meals.md#add-the-week-to-the-shopping-list)).
- **Made it:** record a day you made it, with a note for next time, such as "Kids loved it". Choose the **Day**, add a **Note**, and choose **Save**. It shows under **History**, and **Not had lately** won't suggest it for a while.
- **Your rating:** choose from one to five stars. Each person rates for themselves. The recipe shows the family's average, such as "4.3 from 3", and everyone's stars under it. Choose your current star again to clear yours. On the wall display you see the ratings but can't change them.
- **Notes:** choose **Add notes** to keep the family's tips with the recipe.
- **Edit** changes it, and **Delete** removes it from the box. Meals already planned with it stay, marked as deleted.

## Cook from a recipe

1. On the recipe's page, choose **Cook**.

   The recipe fills the screen: **Step 1 of** however many, with the ingredients beside it, or below it on a phone. The screen stays on while you cook.

2. Tick each ingredient as you get it out.
3. Follow the step, then choose **Next step**. To go back, choose **Previous**. On a phone or tablet, you can swipe instead.
4. After the last step, choose **Done**.

Lantern remembers your step and ticks if you close it part way. On the wall display, cooking keeps night mode away until you're done.

## Bring recipes from Mealie or Tandoor

An admin can copy a whole recipe box from Mealie or Tandoor, once.

1. In the sidebar, under **Settings**, choose **Household**.
2. Under **Import a recipe box**, choose the service under **From**.
3. Type its **Address**, such as `http://mealie.local:9000`, and a **Token** from that service: in Mealie, from your profile's **API Tokens**; in Tandoor, one with the read scope, from **Settings → API**.
4. Choose **Find recipes**.

   You see how many recipes it found, each one chosen.

5. Untick any you don't want, and choose **Import**, such as **Import 42 recipes**.

   Lantern shows its progress as it copies them. Recipes copied before are skipped, and nothing stays linked afterwards.

## Common problems

- **"Adding recipes from links is off."** An admin turns it on in **Settings → Household** (above). Or choose **Type it in instead**.
- **"… is already in the box."** That link was imported before. Open the recipe from the box.
- **"The page didn't say how many it serves, so it's set to 4."** Change **Servings** to the right number, and save.
- **An ingredient reads wrongly under How they read.** Put the amount and unit first, such as "2 tbsp olive oil", and keep notes after a comma, such as "1 onion, chopped".
- **"Paste the whole link, starting with https://."** Copy the link again from your browser's address bar.
- **An Instagram or Facebook post opens the form with only its title.** Lantern reads only posts anyone can see without signing in. A post from a private account, or one Instagram keeps for signed-in people, can't be read. Type the recipe in, or copy the caption into the notes.
- **A YouTube Short opens the form with its title and a link in the notes.** Many creators keep the recipe on their own website or in a pinned comment rather than in the description. Open the link in the notes and paste that page's address into **Add a recipe** instead, or type the recipe in.
- **There's no Cook.** The recipe has no steps yet. Choose **Edit** and add them under **Method**.
- **"Lantern can't read that kind of file."** Choose a JPEG, PNG, or WebP photo. On a computer, an iPhone's HEIC photo may need saving as a JPEG first.
- **"That photo was uploaded over a day ago and isn't kept any more."** The form was left open too long. Upload the photo again, then save.

**Next:** [Photos](photos.md).
