# E2E fixtures

Files the E2E tests serve from the test container's own HTTP server (`e2e/recipe-site.ts`), which the app reaches as
`http://test:<port>` (the stack allowlists `test` in `APP_ALLOW_PRIVATE_FETCH`).

- `recipe-photo.jpg`: the photo the recipe pages point to, for recipe import (MEAL-3). It's `recipe-photo.svg`, an
  illustration drawn for Lantern (a roast chicken on a plate), rendered at 960 × 720 by sharp as a JPEG at quality 82
  with mozjpeg. To change it, edit the SVG and render it again:
  `sharp("recipe-photo.svg").jpeg({ quality: 82, mozjpeg: true }).toFile("recipe-photo.jpg")`, run where sharp
  resolves (in the test image, from `packages/core`).

The recipe pages themselves are `packages/core/src/recipes/fixtures/`, whose README gives each one's expected values.
