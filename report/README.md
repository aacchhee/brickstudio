# Reports from the building guides

A small service that turns a report from a building guide into an issue in
[ev3-models](https://github.com/aacchhee/ev3-models/issues), so a reader needs no GitHub account.
Every report gets the label **to be confirmed**. The GitHub button in the guide works without this service.

## Set it up

1. **Label.** In ev3-models, open Issues, then Labels, and create `to be confirmed`.
2. **Bot.** On GitHub, open Settings, Developer settings, GitHub Apps, New GitHub App.
   - Give it a name that readers may see, for example `Brick Studio reports`, and the address of the website as homepage.
   - Untick Webhook, Active.
   - Under Repository permissions, set **Issues** to Read and write. Leave everything else at No access.
   - Choose Only on this account and create it. Note the **Client ID**.
   - Press Generate a private key. A `.pem` file is downloaded. Keep it to yourself.
   - Press Install App, then Only select repositories, and pick **ev3-models** alone.
3. **Cloudflare.** Make a free account. Under Workers, create a Worker from this Git repository.
   - When GitHub asks which repositories Cloudflare may use, choose Only select repositories and pick **brickstudio** alone.
   - Name: `ev3-reports`. Root directory: `report`. Deploy command: `npx wrangler deploy`. No build command.
   - Turn off builds for other branches than `main`.
   - Under the Worker's Settings, Variables and Secrets, add two values of the type **Secret**:
     `GITHUB_APP_ID` with the Client ID, and `GITHUB_APP_KEY` with the whole text of the `.pem` file.
4. **Apps.** The Android and Windows apps show the guide in a closed frame that lets nothing out by itself. Add the Worker's
   address to the content policy in `studio/reader-frame.js`, as `connect-src https://...; `, and release the apps.
   An app without it, also every app that is already installed, goes on showing only the GitHub button.
5. **Guide.** Put the Worker's address into `REPORTS` in `studio/guides/reader.js` of ev3-models.
   While it is empty, the guide shows only the GitHub button. The website is built from one fixed commit of ev3-models,
   so the form appears when that commit is moved to one with the address. `studio/stage-dependencies.cjs` and the
   workflows name it.
6. Send one report from a guide on the website and one from an app, and close the issues they open.

The key has no end date. If it ever leaks, delete it on the bot's page, generate a new one and replace the secret.
To stop all reports at once, suspend the bot's installation or empty `REPORTS`.

## What it accepts

Known ticks, a step or note number, and at most 300 characters of text. The robot and guide must stand in the robot's
`profile.json` on the main branch of ev3-models, so a new robot needs no change here.
The text goes into a code block, where GitHub makes no links, pictures or mentions.
A report that is sent again because the answer got lost normally opens no second issue. This check is soft too: a report
that comes again while the first one is still on its way to GitHub can open two.
The service does not know how many steps a guide has, so somebody who writes to it without the form can name a step
that does not exist.

All readers together can send about 20 reports a minute and 50 a day. Both limits are soft. Cloudflare counts the
minute in each of its places separately and not exactly. The day counts the bot's issues that exist, with or without the
label, so a deleted issue counts no more, and reports that arrive at the same moment can pass together.
After that the guide points to the GitHub button.

## Privacy

- The form asks for no name, address or photo, and says that everyone can read the report on GitHub.
- With the report go the version of the guide, its mark, and whether it came from the app or the website. The form says so.
  A random number, new for every report, keeps the same report from opening two issues.
- The service stores nothing, writes no request log and does not look at who sends a report.
- Cloudflare carries the request, so it sees the sender's IP address, as every web host does. GitHub sees only the service.
- Children use the guides. If a report names somebody, delete the issue. Closing it leaves the text readable.

## Move it to another server

`service.js` uses only `Request`, `Response`, `fetch` and `node:crypto`. On a server with Node, a few lines around
`handle()` replace `worker.js`, with the same two secrets and a limit of its own in `free()`. Then change `REPORTS`, and the address in the apps first.

## Test

`node --test report/test.mjs` runs the service against a stand-in for GitHub. After the build, `node report/test-form.cjs`
fills in the form in the page itself, with every version of every guide. Nothing is sent.
