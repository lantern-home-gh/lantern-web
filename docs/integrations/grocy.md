# Grocy

Grocy is a self-hosted household and grocery manager. Lantern mirrors a list into one of its shopping lists (LST-6's list sync, #940), one way, as into Home Assistant's to-do lists (`docs/integrations/home-assistant.md`, which describes the mirror itself). Nothing is read back into Lantern, and Grocy's stock isn't touched. The sync is off until an admin adds one in Settings → Integrations with Grocy's address and an API key (#942).

Verified on 2026-10-25 against Grocy's OpenAPI document (`grocy.openapi.json` in `github.com/grocy/grocy`, which its own API page serves) and, for the `done` column the document leaves out, Grocy's source (`services/StockService.php`, whose `ClearShoppingList` deletes rows with `IFNULL(done, 0) = 1`).

## Authentication

Every request sends the API key in the **`GROCY-API-KEY`** header (the document's `ApiKeyAuth`; a query parameter of the same name also works, which Lantern doesn't use, so the key stays out of logs). An admin makes one in Grocy under the user menu → Manage API keys. The key is stored as Home Assistant's token is: encrypted under the `list-sync-token` purpose, never in a response, the audit log, a notice, or the export.

## Address

The admin's own server, such as `http://grocy.local`; Lantern adds `/api`, and an address entered with it reads the same. It's trusted as Immich's is, with list sync's limits: 15 seconds, 8 MB, and no redirects.

## Calls

Grocy exposes its tables through generic entity endpoints. Lantern uses two entities: `shopping_lists` (the lists, each `id` and `name`) and `shopping_list` (their rows: `id`, `shopping_list_id`, `product_id`, `note`, `amount`, `done`, and more).

|Call|Lantern sends|Answer|
|---|---|---|
|`GET /api/objects/shopping_lists`||Every list, for choosing one|
|`GET /api/objects/shopping_lists/<id>`||The list, or **404** "Object not found"; asked before each read, since a filter on a list that's gone answers nothing|
|`GET /api/objects/shopping_list?query[]=shopping_list_id=<id>`||The list's rows. `query[]` takes `<field><condition><value>`|
|`POST /api/objects/shopping_list`|`shopping_list_id`, `note` (the item's line), `amount: 1`|`{ "created_object_id": <id> }`, so an add is linked at once|
|`PUT /api/objects/shopping_list/<id>`|`note`, `done` (0 or 1)|**204**; only the fields sent change|
|`DELETE /api/objects/shopping_list/<id>`||**204**|

Lantern writes every item as a note, with no product: Lantern's products aren't Grocy's, and a note carries the line as the list's text export words it ("2 l milk, semi-skimmed (Sam)"). The amount is 1, as Grocy's own form starts with; the line carries Lantern's amount. A row Grocy made for a product has no note and reads as empty text, so the mirror removes it like anything else made in the other service.

Ids are integers. Lantern keeps them as text, and reads them from either a number or a string.

## Errors

As for every list sync target (`LIST_SYNC_ERROR_CODES`): `sync_unreachable` for a network failure, a timeout, or a 5xx (Grocy answers 500 for a bad filter); `sync_unauthorized` for 401 or 403; `sync_not_found` for 404; and `sync_bad_response` for a 400 (`{ "error_message": ... }`) or an answer out of shape.

## Tests

Tests run against `fakeGrocy` (`packages/core/src/integrations/grocy/test-support.ts`), which answers the calls above; nothing reaches a real server.
