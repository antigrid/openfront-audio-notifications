# Publishing to Greasy Fork

Greasy Fork automatically syncs the userscript and `README.md` from GitHub’s
`main` branch. Pushing to `main` publishes the update without a manual upload.

1. Bump `@version` in `openfront-audio-notifications.user.js` and update
   `README.md` for any changes players need to know about.
2. Run `node --check openfront-audio-notifications.user.js` and
   `node --test tests/*.test.cjs`.
3. Commit the release on `main`. Write the commit message for players because
   Greasy Fork uses it as the changelog.
4. When asked to publish, run `git push origin main`.
5. Allow a moment for sync, then refresh the [Greasy Fork listing](https://greasyfork.org/en/scripts/563151-openfront-io-audio-notifications).
   Verify that the version matches `@version` and any README changes appear.
