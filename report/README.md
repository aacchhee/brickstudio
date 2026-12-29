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
   - Name: `ev3-reports`. Root directory: `report`. Deploy command: `npx wrangler deploy`. No build command.
   - Turn off builds for other branches than `main`.
   - Under the Worker's Settings, Variables and Secrets, add two values of the type **Secret**:
     `GITHUB_APP_ID` with the Client ID, and `GITHUB_APP_KEY` with the whole text of the `.pem` file.
4. **Guide.** Put the Worker's address into `REPORTS` in `studio/guides/reader.js` of ev3-models.
   While it is empty, the guide shows only the GitHub button.
5. Send one report from a guide and close the issue it opens.

The key has no end date. If it ever leaks, delete it on the bot's page, generate a new one and replace the secret.
To stop all reports at once, suspend the bot's installation or empty `REPORTS`.

## What it accepts

Known ticks, a step number, the name of the robot and guide, and at most 300 characters of text.
The text goes into a code block, where GitHub makes no links, pictures or mentions.
All readers together can send 20 reports a minute and 50 a day. After that the guide points to the GitHub button.

## Privacy

- The form asks for no name, address or photo, and says that everyone can read the report.
- The service stores nothing, writes no request log and does not look at who sends a report.
- Cloudflare carries the request, so it sees the sender's IP address, as every web host does. GitHub sees only the service.
- Children use the guides. If a report names somebody, delete the issue. Closing it leaves the text readable.

## Move it to another server

`service.js` uses only `Request`, `Response`, `fetch` and `node:crypto`. On a server with Node, a few lines around
`handle()` replace `worker.js`, with the same two secrets and a limit of its own in `free()`. Then change `REPORTS`.

## The apps

The apps show the guide in a closed frame. Its content policy needs the Worker's address under `connect-src`.
Without it, the form says that the report was not sent, and the GitHub button still works.

## Test

`node --test report/test.mjs` runs everything against a stand-in for GitHub. Nothing is sent.
