# Hosting the app

`deploy/` holds everything for an Ubuntu server that already runs Caddy. The app listens on
127.0.0.1:3500 and runs with the keeper as systemd services under their own `unless` user. The Caddy site
uses a Cloudflare Origin Certificate and answers only Cloudflare's addresses. That restriction matters
because the US geofence reads the `cf-ipcountry` header, which anyone calling the server directly could
leave out.

## Set up Cloudflare once

1. Add the domain to Cloudflare.
2. Create an `A` record for the domain that points to the server, and `CNAME` records for `www` and
   `app` that point to the domain, all proxied.
3. Set SSL/TLS to **Full (strict)**.
4. Under SSL/TLS, Origin Server, create a certificate for the domain and `*.domain`. Keep the
   certificate and its private key for the server.
5. Under Network, turn on IP Geolocation, which adds `cf-ipcountry`.

## Set up the server once as root

Add swap first if the server has none, so a build cannot push other apps on it out of memory.

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
useradd --system --create-home --home-dir /opt/unless --shell /usr/sbin/nologin unless
mkdir -p /opt/unless/web /etc/unless /etc/caddy/certs
```

Put the origin certificate in `/etc/caddy/certs/unless.pem` and its key in `/etc/caddy/certs/unless.key`,
owned by `caddy` with the key at mode 600. Write `/etc/unless/web.env` at mode 644 and
`/etc/unless/keeper.env` at mode 600 from the two `deploy/*.env.example` files.

`deploy/unless.caddy` is written for unlesss.fun, so change the domain in it for another site. Then copy
the units and the Caddy site from your machine.

```bash
scp -i ~/.ssh/<key> deploy/unless-web.service deploy/unless-keeper.service root@<server>:/etc/systemd/system/
scp -i ~/.ssh/<key> deploy/unless.caddy root@<server>:/etc/caddy/conf.d/unless.caddy
ssh -i ~/.ssh/<key> root@<server> 'systemctl daemon-reload && systemctl enable unless-web && caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy'
```

## Every deploy

```bash
deploy/deploy.sh
```

The script reads the server and SSH key from `deploy/.env`, which stays out of git. Its two lines are
shown at the top of the script. It copies `web/`, builds it on the server as the `unless` user and
restarts the app. Next.js bakes `NEXT_PUBLIC_` values in at build time, so change
`/etc/unless/web.env` before you deploy.

## The app on a subdomain

The landing page can stay on the domain while the app runs on `app.<domain>`. The Caddy site already
answers both names. Set `NEXT_PUBLIC_APP_URL=https://app.<domain>` and
`NEXT_PUBLIC_SITE_URL=https://<domain>` in `/etc/unless/web.env` and deploy. Links on the landing page then
open the app on the subdomain, the subdomain's root opens the markets, and app pages asked for on the
domain move to the subdomain. With either variable missing, one host serves everything.

## Keeper

Start the keeper once the markets are listed in `web/src/lib/deployments/base.json`.

```bash
systemctl enable --now unless-keeper
journalctl -u unless-keeper -f
```

## Check

- The domain opens the landing page, and `app.<domain>` opens the markets when the subdomain is set.
- A direct call to the server is refused with a 403:
  `curl -k --resolve <domain>:443:<server> https://<domain>/`
- From a US address, `/markets` shows "Not available in your region". On the server this prints 451:
  `curl -s -o /dev/null -w '%{http_code}\n' -H 'cf-ipcountry: US' -H 'X-Forwarded-Proto: https' http://127.0.0.1:3500/markets`
