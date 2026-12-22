# Putting PixDesk online

PixDesk runs on your cPanel hosting at https://crm.pixgads.com. GitHub builds a **release** (one
file), and a script on the server installs it.

## Setting it up (once)

Have ready: `live/pixdesk-starter.zip` (made by `pnpm.cmd live:env`; it holds your keys, so upload it
only to your own cPanel) and the two release files, `release.tar.gz` and `release.tar.gz.sha256`.

1. **Two numbers first.** On cPanel's main page, right side, **Statistics**: note _Physical Memory
   Usage_ (the number after the slash is your limit) and _Disk Usage_. PixDesk needs at least
   512 MB of memory, better 1 GB, and about 300 MB of disk.
2. **File Manager**, in the home folder (`/home/<your cPanel user>`, one level above `public_html`):
   - **Upload** `pixdesk-starter.zip`, then select it → **Extract** → **Extract File(s)**. There's now
     a folder `pixdesk`.
   - Delete `pixdesk-starter.zip` there: it holds your keys.
   - In the website folder of crm.pixgads.com, delete the old test file `dbtest.php`.
3. **Setup Node.js App** → **Create Application**:

   | Field                    | Value             |
   | ------------------------ | ----------------- |
   | Node.js version          | 22 (any 22.x)     |
   | Application mode         | Production        |
   | Application root         | `pixdesk`         |
   | Application URL          | `crm.pixgads.com` |
   | Application startup file | `app.js`          |

   Leave the variables empty and press **Create**. The site shows an error until the first release is
   in: that's expected. Don't press "Run NPM Install".

4. **File Manager** → `pixdesk/incoming`: upload `release.tar.gz` first, then
   `release.tar.gz.sha256`.
5. **Cron Jobs** → Add New Cron Job → Common Settings **Once Per Five Minutes**, command:

   ```
   /bin/bash $HOME/pixdesk/deploy.sh
   ```

6. After 5 to 10 minutes open https://crm.pixgads.com and sign in. `pixdesk/deploy.log` says
   `now running …`.

When it works, delete the folder `live` on your PC.

## A new version

GitHub → **Actions** → **Release** → **Run workflow**. It runs the tests, builds, and tries the
finished package on Linux with an empty database. Then download **release** at the bottom of that
page, unzip it, and upload the two files as in step 4 (the `.sha256` last). Within 5 minutes the server:

1. checks the file against its checksum and unpacks it next to the running version;
2. if the database needs changes, has the running version save a backup, then applies them;
3. switches over, and waits until the site reports the new version.

If a step fails, the running version stays, or comes back. https://crm.pixgads.com/release.json shows
which version is live. The last 3 stay on the server.

## Going back

File Manager → `pixdesk/incoming` → **+ File** → name it `go-back`. Within 5 minutes the previous
version runs again. The database isn't changed back: changes only ever add to it.

## When something is wrong

Both files are in the `pixdesk` folder. Neither contains keys.

- `deploy.log`: what the script did, and why it refused something.
- `stderr.log`: errors from the app itself.

| In `deploy.log`                 | Meaning                                                        |
| ------------------------------- | -------------------------------------------------------------- |
| `the checksum doesn't match`    | The upload broke off: upload both files again                  |
| `Node.js not found`             | Do step 3, or add `NODE_BIN=/path/to/node` to `settings.env`   |
| `database: FAILED`              | Usually the database address or password in `settings.env`     |
| `didn't answer, went back to …` | The new version doesn't start: see `stderr.log`                |
| `the site doesn't report it`    | First install: check the app in Setup Node.js App, **Restart** |
| `background jobs answered 401`  | `CRON_SECRET` changed: press **Restart** in Setup Node.js App  |

## How it fits together

| On the server             | What it is                                                              |
| ------------------------- | ----------------------------------------------------------------------- |
| `pixdesk/app.js`          | Startup file: reads the settings, starts the release named in `current` |
| `pixdesk/deploy.sh`       | Run by cron: installs, goes back, runs the background jobs              |
| `pixdesk/settings.env`    | Address, database, keys. Readable only by your cPanel user              |
| `pixdesk/releases/<name>` | The last 3 versions                                                     |
| `pixdesk/incoming`        | Uploads land here                                                       |
| `pixdesk-backups`         | Daily backups. A release never touches it                               |

`deploy/rehearse.sh` tries all of this on your PC (or in GitHub) with a stand-in web server.
