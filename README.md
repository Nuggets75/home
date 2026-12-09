# Doodlepros home

The DP clan's main site at **home.doodlepros.com**:

- **Home page** with tiles linking to the DP web tools (FAFGuessr, FAF Daily, fafscribbl, ACU Skins, FAF Tournaments, FAF Web Client, FAF Audio). The tiles are edited in the admin panel, not in code.
- **Mod pages** at `home.doodlepros.com/<name>`, written in a rich-text editor with images, videos, YouTube and tables. Put the page's link into the mod's vault description.
- **Sections** sort the mods into rows on the home page, each with its own page at `/mods/<section>`. Automatic sections fill themselves ("Made by Deli", "Sim mods", or both rules together); hand-picked ones hold the mods you choose ("Minigames"). A mod can be in several. They're managed under **Sections**; hand-picked sections can also be ticked from the page editor.
- **FAF vault sync**: link a page to its vault mod and the version, type, icon, release date and download stay current by themselves (every 30 minutes, or with "Update now").
- **Test versions**: optional files on a mod page (any type, up to 1 GB in total per page) for testers, shown on the page next to the vault download. They're stored in their own volume.
- **Accounts**: editors can do everything (every mod page, sections, the home page tiles); admins can also manage accounts and invites.

## Deploy (Dockhand)

1. New stack with the `docker-compose.yml` from this repo. It builds straight from GitHub and listens on host port **8091**.
2. In Nginx Proxy Manager: proxy host `home.doodlepros.com` to `http://<docker VM IP>:8091`, Let's Encrypt certificate, Force SSL, **Cache Assets off**.
3. Start it, open the container's **Logs**, and follow the one-time setup link printed there to create your admin account. The link is printed on every start until it's used.

**Updating** after a push: rebuild the stack without cache, then restart it. The database and uploads live in the `dp-home-data` volume and survive rebuilds. Back it up.

**Test-version files** are stored on the USB drive of the Proxmox host (192.168.2.171), shared over NFS and mounted by Docker as the `dp-home-testfiles` volume. One-time setup on the host:

```bash
mkdir -p /mnt/usbdrive/dp-home-files
chown 1000:1000 /mnt/usbdrive/dp-home-files
echo '/mnt/usbdrive/dp-home-files <docker-vm-ip>(rw,sync,no_subtree_check)' >> /etc/exports
exportfs -ra
```

If the share can't be reached when the stack starts, the container doesn't start. That's on purpose: files never end up on the VM's own disk by mistake.

**Big uploads:** test-version files can be up to 1 GB and videos up to 500 MB. Add `client_max_body_size 1100m;` in the proxy host's Advanced tab in Nginx Proxy Manager, or big uploads fail with "larger than the server or proxy allows".

## Giving Deli access

Admin panel, **People**, "Invite someone": you get a link that works once, for 7 days. He picks his own username and password and can then make pages at `home.doodlepros.com/admin`. Forgotten password: "Password link" next to his account.

Fastest way to make a page: **New page**, "From a vault mod", search his mod, **Make page**. Name, vault description and icon come along; then write, add screenshots (paste, drag in, or the image button), **Publish**, **Copy link**.

## Settings (environment)

| Variable | Default | |
|---|---|---|
| `PUBLIC_URL` | address the request came in on | Used in setup/invite links and link previews |
| `MAX_IMAGE_MB` | `25` | Largest image upload |
| `MAX_VIDEO_MB` | `500` | Largest video upload (MP4, WebM) |
| `MAX_FILES_MB_PER_PAGE` | `1024` | Test-version files per mod page, all files together |
| `FILES_DIR` | `/files` | Where test-version files are stored |
| `VAULT_REFRESH_MINUTES` | `30` | How often vault data is refreshed |
| `VAULT_API` | `https://webclient.faforever.com/api/faf` | Where vault data is read (the web client's proxy, which holds the FAF API login) |

## How it's built

- `server/`: Node + Express, SQLite (`better-sqlite3`), server-rendered public pages, the JSON API for the admin panel. Uploads are checked by content, big images scaled to 2400 px, JPEGs re-encoded (drops camera/GPS data).
- `admin/`: the admin panel, React + TipTap, built into `admin/dist` and served at `/admin`.
- `public/`: CSS, script, logo, fonts (Saira, self-hosted, OFL) for the public pages.

Page text is cleaned against an allowlist on save, so a page can't carry scripts or foreign embeds. YouTube videos only load after a visitor clicks play. Renamed pages keep their old address working.

### Local development

```bash
npm install && npm --prefix admin install
npm run build:admin
npm run dev            # http://localhost:8080, data in ./data
npm --prefix admin run dev   # optional: admin with hot reload on :5173 (expects the server on 8091: PORT=8091 npm run dev)
npm test
```
