# A room on a rented server

Nothing of yours has to stay on at home, and the other person needs nothing but a browser. (Everything works here but the
[record player](records.md), which needs a Mac.)

## Before

- **A server** with Linux and an IPv4 address of its own, as many companies rent them out for a few euros or dollars a month (look
  for "VPS" or "cloud server"). A small one is enough, with 1 GB of memory and 10 GB of disk; the very smallest often has half of
  that memory, and that is too little. If you are asked which Linux, take Ubuntu.
- **A way onto it.** What follows is typed on the server, and not on your own computer: in your Terminal (on Windows: PowerShell)
  `ssh root@` and the server's address let you in there, or a button on the company's website, often called Console.
- **[Docker Engine](https://docs.docker.com/engine/install/)** on it, or by Docker's own script:
  `curl -fsSL https://get.docker.com | sudo sh`.
- **A name that leads to it:** a domain of yours, or a part of one, like `room.example.org`. Where you got the name, give it an A
  record with the server's address. Take a name that is for the room alone, and one that does not say who you are: it is written
  into a public list for good, like every https address. (No domain? Some services give a name away, for one
  [ClouDNS](https://www.cloudns.net/wiki/article/31/): what it calls a free zone is a name that can lead anywhere. They come and go,
  so look first whether they still do.) If the name is at Cloudflare, its proxy has to be off (a grey cloud): a call
  cannot go through that.
- **These ports open to the internet,** also in the firewall on the company's own website, if it has one:

| | |
| --- | --- |
| TCP 80 and 443 | the room, and its certificate |
| TCP 8443 | the frame that games, films and boards run in, apart from the room |
| TCP and UDP 3478 | the relay, for calls that find no direct way |

## The room

On the server, get the code (`git clone --depth 1` and the address of the project's page), go into its folder (`cd` and its name),
and:

```sh
bash scripts/deploy.sh room.example.org
```

If something is missing it says what, and has touched nothing. (When it says that this account may not use Docker, put `sudo` in
front, now and always.) It builds the room, starts it, gets a certificate for the name, and looks whether all of it answers.

At the end it shows a link. Open it at once, and type your two names, your own first. You get two keys. "Go in" uses yours; send
the other one to them, the way you would send a password. They open it, and are in. `bash scripts/deploy.sh links` shows both keys
again.

## Did it work?

`bash scripts/deploy.sh status` says "yes" four times. It asks from the server itself, so a port that is shut in the company's
firewall does not show there. That you see from your two homes:

- Take the chess board out of the drawer. If it says that nothing answers there, port 8443 is not open.
- Both [turn the camera on](using.md#the-first-evening). Then do it once more with `?relay` at the end of the address, both of you:
  now the call has to go through the server, as it will from a hotel or an office one day. If that does not work, port 3478 is not
  open, for TCP and for UDP.

Some hotels and offices let out nothing but web pages. From there the room opens, but no call gets through, and games and films
stay empty. A phone's own network helps.

## Know this

- **Anybody on the internet can knock,** and somebody will: every new certificate stands in a public list that others read. The
  two private links are what keeps them out, and there is no second layer as there is at home.
- **The company you rent from** could read what is on its disks: your notes, your photos, your links. Not your calls, which are
  encrypted from device to device. ([Who learns what](privacy.md))
- **Keep the server itself up to date.** The room brings its own parts up to date when you
  [update it](keeping.md#updates), and nothing else on the server. When the server is restarted, the room comes back by itself.

## When there is a web server on it already

Then ports 80 and 443 are taken, and that one has to bring the room out. Write the settings by hand first:

```sh
cp .env.example .env
```

and in `.env` put the name after `ROOM_ADDRESS=` and nothing after `COMPOSE_PROFILES=`. Then let your web server lead `https://` that
name to `http://127.0.0.1:4477`, and the same name at port 8443 to `http://127.0.0.1:4478`. Both need WebSockets, and bodies of up to
25 MB for photos. It should keep no log of the room's addresses: the private links are in them. With nginx:

```nginx
server {
  listen 443 ssl;               # and once more with 8443, and 4478 below
  server_name room.example.org;
  # ssl_certificate ...
  access_log off;
  client_max_body_size 25m;
  location / {
    proxy_pass http://127.0.0.1:4477;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 1h;
  }
}
```

After that `bash scripts/deploy.sh`, without a name.

Next: [the helper](asking.md) · [updates, copies, settings, and taking it away again](keeping.md)
