# Home Assistant

Home Assistant is a self-hosted home automation server. Lantern mirrors a list into one of its to-do lists (LST-6's list sync, #939): Lantern's list is the master, and the to-do list is made to match it one way, as `docs/decisions/934-stretch-scope.md` says. Nothing is read back into Lantern. The sync is off until an admin adds one in Settings → Integrations with the server's address and a token (#942), and the worker's `sync-lists` job is the only caller after that.

Verified on 2026-10-25 against Home Assistant's documentation: the REST API (`developers.home-assistant.io/docs/api/rest`, now at `contributors.home-assistant.io/core/internals/rest-api/`), the To-do list integration (`www.home-assistant.io/integrations/todo/`), each action's page (`www.home-assistant.io/actions/todo.get_items/` and the others below), and the integration's source for its feature flags (`homeassistant/components/todo/const.py` in `github.com/home-assistant/core`).

## Authentication

Every request sends a long-lived access token in `Authorization: Bearer <token>`. A person makes one in Home Assistant under their profile → Security → Long-lived access tokens. The token acts as that person, so a household may make a Home Assistant user for Lantern alone. The token is stored encrypted with `crypto.ts` under the `list-sync-token` purpose. It is never in a response, the audit log, a notice, or the export.

## Address

The admin's own server, such as `http://homeassistant.local:8123`; every call's path starts with `/api`, and an address entered with it reads the same. It's trusted as Immich's is and not fetched through the SSRF guard (SPEC Section 10). Every call has a 15-second timeout and an 8 MB cap, and redirects are refused, so the token never goes to another host.

## Calls

### `GET /api/states`

Every entity's state the user may read, as a list of state objects (`entity_id`, `state`, `attributes`, ...). Lantern keeps the `todo.*` entities, named by `attributes.friendly_name`, to offer them as lists. A to-do entity's state is its count of incomplete items.

### `GET /api/states/<entity_id>`

One entity's state, or **404** for one that doesn't exist. Lantern asks before each sync's read, so a to-do list removed from Home Assistant is `sync_not_found` plainly, rather than an action's validation error.

### `POST /api/services/todo/<action>`

An action, with its data as the JSON body and the target as `entity_id` in it. The answer is the list of states it changed. An action that returns data needs `?return_response`, and then answers `{ "changed_states": [...], "service_response": { "<entity_id>": ... } }`. Leaving it out for an action that only returns data, or adding it to one that returns none, is a **400**.

|Action|Data Lantern sends|What it does|
|---|---|---|
|`todo.get_items` (with `?return_response`)|`entity_id`, `status: ["needs_action", "completed"]`|The list's items, done ones too (by default only `needs_action`), as `service_response[entity_id].items`: each with `uid`, `summary`, `status` (`needs_action` or `completed`), and, where set, `due` and `description`|
|`todo.add_item`|`entity_id`, `item` (the text)|Adds an item, not done. **It answers without the new item's uid**, so Lantern reads the list again and links each new item by its text (`matchAdded`)|
|`todo.update_item`|`entity_id`, `item` (the uid), `rename`, `status`|Renames the item and marks it done or not. `item` takes a uid or a name; Lantern sends the uid, since two items may share a name|
|`todo.remove_item`|`entity_id`, `item` (the uid)|Removes the item|

Lantern sends neither `description` nor a due date: a to-do list supports them only with the feature flags below, and the shopping list doesn't. An item's text is its line in the list's text export (`itemText` with `listLabels`): its amount, name, a grocery item's note, and who it's for, such as "2 l milk, semi-skimmed (Sam)".

### Feature flags

A to-do entity's `supported_features` attribute is `TodoListEntityFeature`: `CREATE_TODO_ITEM` 1, `DELETE_TODO_ITEM` 2, `UPDATE_TODO_ITEM` 4, `MOVE_TODO_ITEM` 8, `SET_DUE_DATE_ON_ITEM` 16, `SET_DUE_DATETIME_ON_ITEM` 32, `SET_DESCRIPTION_ON_ITEM` 64. Lantern's mirror needs the first three, which the Shopping list and Local to-do integrations have. A list without them answers its writes with an error, which shows as the sync's.

## Syncing

`syncListSync` (`packages/core/src/list-sync/sync.ts`) follows the pure plan `planMirror` (`mirror.ts`), removing, then changing, then adding:

- A Lantern item linked to a remote item (`list_sync_item`) is renamed or marked done there when its text or check differs.
- One without a link first takes over a remote item with its text that no other item has, so a run that stopped before saving its links never adds an item twice.
- Otherwise an unchecked item is added; a checked one isn't.
- Every other remote item is removed: one made in Home Assistant, or one for an item deleted or cleared in Lantern. Changes made there are overwritten.
- The order of items isn't mirrored.

The worker's `sync-lists` job runs every minute (`syncDueLists`). A sync is due on its 15-minute sweep, or sooner when its list or an item changed since its last sync, by their `updated_at`. A failing one waits 15 minutes, doubling up to four hours, whatever changes, and its code shows in Settings.

## Errors

Every failure is an `UnavailableError` with one of `LIST_SYNC_ERROR_CODES`:

|Code|When|
|---|---|
|`sync_unreachable`|a network failure, a timeout, a 5xx (a failed action is a 500; every endpoint answers 503 while shutting down)|
|`sync_unauthorized`|401 or 403, or a token Lantern can no longer decrypt after `APP_SECRET_KEY` changed|
|`sync_not_found`|404, such as a to-do list removed from Home Assistant|
|`sync_bad_response`|any other status (a 400 from an action), an answer over its cap, or one that doesn't parse|

## Tests

Tests run against `fakeHomeAssistant` (`packages/core/src/integrations/home-assistant/test-support.ts`), which answers the calls above as documented, including the 400 for a mismatched `return_response` and an add without a uid; nothing reaches a real server.
