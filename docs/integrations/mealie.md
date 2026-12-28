# Mealie

Mealie is a self-hosted recipe manager with shopping lists. Lantern mirrors a list into one of a household's shopping lists in Mealie (LST-6's list sync, #941), one way, as into Home Assistant's to-do lists (`docs/integrations/home-assistant.md`, which describes the mirror itself). Nothing is read back into Lantern. The sync is off until an admin adds one in Settings → Integrations with Mealie's address and an API token (#942).

Verified on 2026-10-25 against Mealie's OpenAPI document (served at `/openapi.json`, and at `demo.mealie.io/openapi.json`, version "nightly"), its API usage page (`mealie.io/documentation/getting-started/api-usage/`), and, for the fields the document's excerpt didn't show, its models in `github.com/mealie-recipes/mealie` (`mealie/schema/household/group_shopping_list.py`, `mealie/schema/recipe/recipe_ingredient.py`, and `mealie/schema/_mealie/mealie_model.py`).

## Versions

Lantern supports **Mealie 2.0 and later**. 2.0 moved shopping lists under households, from `/api/groups/shopping/...` to `/api/households/shopping/...`. An older Mealie answers 404 there, which reads as `sync_not_found` when an admin tests the connection.

## Authentication

Every request sends the token in `Authorization: Bearer <token>` (the document's `OAuth2PasswordBearer`). A person makes a long-lived one in Mealie at `/user/profile/api-tokens`, and it acts as that person, within their household. The token is stored as Home Assistant's is: encrypted under the `list-sync-token` purpose, never in a response, the audit log, a notice, or the export.

## Address

The admin's own server, such as `http://mealie.local:9000`; Lantern adds `/api`, and an address entered with it reads the same. It's trusted as Immich's is, with list sync's limits: 15 seconds, 8 MB, and no redirects.

## Calls

Mealie's models camelCase their fields (`alias_generator=camelize`), and its answers use those names.

|Call|Lantern sends|Answer|
|---|---|---|
|`GET /api/households/shopping/lists?perPage=-1`||A page (`page`, `perPage`, `total`, `items`) of every list; `perPage=-1` puts them all on it|
|`GET /api/households/shopping/lists/<id>`||The list (`ShoppingListOut`) with its `listItems`, each with `id`, `note`, `display`, `checked`, and more; **404** once the list is gone|
|`POST /api/households/shopping/items`|`shoppingListId`, `note` (the item's line), `quantity: 0`, `checked: false`|`ShoppingListItemsCollectionOut`: `createdItems`, `updatedItems`, `deletedItems`|
|`PUT /api/households/shopping/items/<id>`|`shoppingListId`, `note`, `quantity: 0`, `checked`|The changed items, as above|
|`DELETE /api/households/shopping/items/<id>`||`SuccessResponse`|

Lantern writes every item as a note with a quantity of 0, so Mealie shows the note alone (its `display` is worked out from the quantity, unit, food, and note), and the line carries Lantern's amount, as the list's text export words it. `PUT` replaces the item, so Lantern sends it whole. An item Mealie has for a food, with no note, reads by its `display`.

Mealie **merges an add into an item it already has** with the same text, answering it under `updatedItems` rather than `createdItems`. Lantern links the first of its own items to it and leaves the second unlinked, since no two share a remote item; the next run adds the second again, which merges again, and nothing changes.

## Recipes

Lantern also copies recipes from Mealie into its own recipe box (MEAL-3's import from another box, #943), once, writing nothing to Mealie. The token reads them as it reads shopping lists. Verified in Mealie's models (`mealie/schema/recipe/recipe.py`, `recipe_ingredient.py`, `recipe_step.py`) and its media route (`mealie/routes/media/media_recipe.py`).

|Call|Answer|
|---|---|
|`GET /api/recipes?perPage=-1&orderBy=name&orderDirection=asc`|A page (`items`) of every recipe's summary: `id`, `slug`, `name`, and more|
|`GET /api/recipes/<slug>`|The recipe whole, below; **404** for one that doesn't exist|
|`GET /api/media/recipes/<id>/images/original.webp`|The recipe's photo (`ImageType`: `original.webp`, `min-original.webp`, `tiny-original.webp`), which the route serves without a token|

|Mealie (`Recipe`)|Lantern|
|---|---|
|`name`|title|
|`recipeServings` (a number), `recipeYield` (words)|servings (1 to 100), and the yield's words|
|`prepTimeSeconds`, `performTimeSeconds`, `totalTimeSeconds` (newer releases), else `prepTime`, `performTime` (or `cookTime`), `totalTime` as written ("1 hour 30 minutes", or ISO 8601)|prep, cook, and total minutes|
|`recipeIngredient[]` (`title`, `originalText`, `quantity`, `unit.name`, `food.name`, `note`, `display`)|ingredient lines: `originalText` where Mealie kept the line as written, or else the quantity, unit, food, and note, or else its `display`; a `title` is a line ending in a colon before its ingredient, which starts a section|
|`recipeInstructions[]` (`title`, `text`)|steps, a `title` naming the section of its step and those after it|
|`tags[].name`|tags, at most eight|
|`orgURL`|the source link, when it's a web address|
|`rating` (0 to 5)|the rating, 1 to 5 stars|
|`description` and `notes[]` (`title`, `text`)|notes|
|`image` (set when the recipe has one)|the photo, made Lantern's own renditions|

Recipe import's failures carry its own codes (`RECIPE_BOX_ERROR_CODES`, `box_*`), as below with `box_` for `sync_`.

## Errors

As for every list sync target (`LIST_SYNC_ERROR_CODES`): `sync_unreachable` for a network failure, a timeout, or a 5xx; `sync_unauthorized` for 401 or 403; `sync_not_found` for 404; and `sync_bad_response` for a 422 (Mealie's validation error) or an answer out of shape.

## Tests

Tests run against `fakeMealie` (`packages/core/src/integrations/mealie/test-support.ts`), which answers the calls above in camelCase and merges an add as Mealie does; nothing reaches a real server.
