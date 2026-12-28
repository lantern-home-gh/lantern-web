# Contributing to Lantern Home

Thank you for wanting to help. Lantern Home is free software under the GNU Affero General Public License, version 3 (`LICENSE`): anyone may use, change, and host it, as long as their version stays open source.

## How work happens here

Lantern Home is developed on a server of its own, and the repository on GitHub is a copy of it. Each update replaces the copy's files, so a pull request can't be merged on GitHub. A change to Lantern needs:

- **One purpose,** in about 400 changed lines.
- **Passing checks** in Docker: `scripts/check-in-docker.sh`.
- **Tests with the change,** and comments that explain why.
- **No secrets, telemetry, or calls** to services an admin hasn't turned on.

## The contributor agreement

Every contribution comes under this agreement. It lets the maintainer keep offering Lantern Home as free software, and also offer a hosted version of it, with your contribution in either. You keep the copyright in what you write.

By opening a pull request, or otherwise submitting a contribution to this project, you agree that:

1. **What you grant.** You grant the project's maintainer, and anyone the maintainer passes the project to, a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, reproduce, modify, prepare derivative works of, publicly display, publicly perform, sublicense, and distribute your contribution and such derivative works. That includes doing so under licenses other than the AGPL-3.0, and as part of a hosted service whose source isn't published.
2. **Patents.** You grant the same people a perpetual, worldwide, non-exclusive, royalty-free, irrevocable patent license to make, use, sell, offer for sale, import, and otherwise transfer your contribution, for any patent claims you can license that your contribution alone, or combined with the project, would infringe.
3. **It's yours to give.** Your contribution is your original work, or you have the right to submit it under these terms. If your employer or anyone else has rights in it, you have their permission to make it. You'll say so in the pull request if any part of it comes from someone else, with its source and license.
4. **No warranty.** You provide your contribution as it is, without warranties or conditions of any kind, and you're not expected to support it.
5. **It stays open too.** The project's own releases stay under the AGPL-3.0, so your contribution is always available as free software, whatever else it's also licensed under.

Write this line in your pull request's description to confirm it:

> I agree to the Lantern Home contributor agreement in CONTRIBUTING.md.

This agreement hasn't been reviewed by a lawyer yet. Its terms may be refined, and contributions will be asked to agree again if they change in substance.
