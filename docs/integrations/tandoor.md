# Tandoor

Tandoor Recipes is a self-hosted recipe manager. Lantern copies recipes from it into its own recipe box (MEAL-3's import from another box, #943): a one-time copy, as an import from a link makes a recipe Lantern's own (`docs/decisions/934-stretch-scope.md`). Nothing is written to Tandoor, and nothing stays linked. An admin starts an import in Settings → Household → Recipe import with Tandoor's address and an API token.

Verified on 2026-10-25 against Tandoor's source in `github.com/TandoorRecipes/recipes` (branch `develop`): the REST framework's settings (`recipes/settings.py`) for authentication, and the serializers (`cookbook/serializer.py`) for the recipe's fields. Its documentation site covers session tokens for the API, not API tokens; each instance also serves its own OpenAPI document (drf-spectacular).

## Authentication

Tandoor's API tokens are OAuth2 access tokens (its REST framework lists `oauth2_provider.contrib.rest_framework.OAuth2Authentication` first), so every request sends **`Authorization: Bearer <token>`**. A person makes one in Tandoor under Settings → API, with the **read** scope (its scopes are `read`, `write`, `bookmarklet`, and `mealplan`). The token is used for the import only.

## Address

The admin's own server, such as `http://recipes.local`; Lantern adds `/api`, and an address entered with it reads the same. It's trusted as Immich's is, with the limits every call to an admin's service has (`net/service-call.ts`): 15 seconds, 8 MB for an answer, 15 MB for a photo, and no redirects.

## Calls

|Call|Answer|
|---|---|
|`GET /api/recipe/?page_size=100`, then each `next`|A page: `count`, `next` (the next page's address, or null), `previous`, and `results`, each recipe's overview (`RecipeOverviewSerializer`: `id`, `name`, `description`, `image`, `keywords`, `working_time`, `waiting_time`, `servings`, `servings_text`, `rating`, and more)|
|`GET /api/recipe/<id>/`|The recipe whole (`RecipeSerializer`), below; **404** for one that doesn't exist|
|`GET <photo's path>`|The photo's file|

Tandoor writes `next` and a photo's `image` as whole addresses with the host it was asked on, which behind a reverse proxy may not be the address the admin entered. Lantern keeps only their path and query, and asks the admin's address for them. Under a sub-path (Tandoor's `SCRIPT_NAME`, such as `http://example.lan/recipes`), those paths start with the sub-path the admin's address already ends with, so Lantern takes it off before asking rather than asking for it twice; a proxy that strips the sub-path leaves paths without it, which are kept whole. A page's `next` is followed for at most 100 pages.

## A recipe in Lantern's fields

|Tandoor (`RecipeSerializer`)|Lantern|
|---|---|
|`name`|title|
|`servings` (a number), `servings_text`|servings (1 to 100), and the yield's words|
|`working_time`, `waiting_time` (minutes)|prep and cook minutes; their sum is the total|
|`steps[].ingredients[]` (`IngredientSerializer`: `food.name`, `unit.name`, `amount`, `note`, `is_header`, `no_amount`, `original_text`)|ingredient lines, every step's in turn: `original_text` where Tandoor kept the line as written, or else the amount (none with `no_amount`), unit, food, and note; a header (`is_header`) is a line ending in a colon, which starts a section|
|`steps[]` (`StepSerializer`: `name`, `instruction`)|steps, each in its step's name as its section|
|`keywords[].name`|tags, at most eight|
|`source_url`|the source link, when it's a web address|
|`rating` (0 to 5)|the rating, 1 to 5 stars|
|`description`|notes|
|`image`|the photo, made Lantern's own renditions|

Lantern parses the lines as it parses typed ones, so each gets its product (LST-10).

## Errors

Recipe import's codes (`RECIPE_BOX_ERROR_CODES`): `box_unreachable` for a network failure, a timeout, or a 5xx; `box_unauthorized` for 401 or 403 (Tandoor's "Authentication credentials were not provided."); `box_not_found` for 404; and `box_bad_response` for any other status or an answer out of shape.

## Tests

Tests read from `fakeTandoor` (`packages/core/src/integrations/tandoor/test-support.ts`), which answers the calls above, writing `next` and photos with another host as a proxied Tandoor does, and under a sub-path (`prefix`) when asked; nothing reaches a real server.
