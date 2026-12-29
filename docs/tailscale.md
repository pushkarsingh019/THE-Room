# Tailscale

[Tailscale](https://tailscale.com) joins your devices into a small private network, wherever they are. A room at home gets an
address in there, and only the devices you let in can come to it: nothing has to be opened in your router, and the open
internet never sees it. Its free plan is enough for the two of you. (A room on a [rented server](setup-server.md) does without it.)

## On the computer the room runs on

1. **Install it.** On a Mac the app from [its download page](https://tailscale.com/download), or `brew install --cask tailscale-app`
   (not `brew install tailscale`: that is another thing). On Linux `curl -fsSL https://tailscale.com/install.sh | sh`.
2. **Sign in,** with a private account of yours and not one from work: a whole company could be let in with that. On a Mac open the
   app, and allow what macOS asks for. On Linux:

   ```sh
   sudo tailscale up --hostname=room --operator=$USER
   ```

   and open the link that it prints.
3. **Give the computer a name that says nothing about you.** It will be in the address of the room, and the next step puts it into
   a public list for good (the name and nothing else, as with every https address). On the page
   [Machines](https://console.tailscale.com/admin/machines), in the menu of this computer: Edit machine name, and for example
   `room`. (On Linux the command above has done that already.)
4. **Switch on https.** On the page [DNS](https://console.tailscale.com/admin/dns), under HTTPS Certificates: Enable HTTPS. Without
   it no browser gives a page the camera.
5. **Keep it signed in.** On the page Machines, in the menu of this computer: Disable Key Expiry. Otherwise Tailscale signs it out
   after 180 days, and the room is gone for both of you until somebody signs in at that computer again.

Now the room can be put there: [on a Mac](setup-mac.md#the-room), [on Linux](setup-linux.md#the-room).

## On your own other devices

The room's computer is in your network now. The laptop and the phone that you want to come in with are not yet: get the app on each
of them, from [its download page](https://tailscale.com/download) or the phone's app store, and sign in with the same account.

## Letting the other person in

They need an account of their own with Tailscale (free too, and not one from work: that one often cannot accept), and its app on
every device they come in with.

- **You:** on the page Machines, in the menu of this computer, Share, and copy the invite link for them. It works once, within 30
  days. It lets them reach this one computer and nothing else of your network. (Do not invite them as a user of your network: that
  opens all of it to them.)
- **They** do three things. You can send them this as it is, with the two links in it:

  > This is the way to our room. First open this link, make an account there (it is free; please not the one from work), and accept:
  > *the invite link*. Then get the app Tailscale, sign in with that same account, allow what it asks for, and leave it switched on.
  > Then open this one in Safari or Chrome, and you are in: *their key*. Keep it to yourself: whoever has it comes in as you.

- **On an iPhone,** so that it need not be switched on each time: Tailscale, the picture at the top, VPN On Demand. Switch it on, set
  Wi-Fi and Cellular to "Do Nothing" (only then does it offer this), and let it connect for names that end in `ts.net`. A phone can
  have only one VPN on at a time.

**What they can reach** is then everything that this computer offers in the network, shared folders and remote login too. If it
should be the room and no more, change the rules on the page [Access controls](https://console.tailscale.com/admin/acls). Put this in
the place of what stands under `grants` (or `acls`) there; 8445 and 8446 are the two ports of the room, and 3478 is the relay. (If
something else on a Mac had one of these already, the room has taken another: `bash scripts/deploy.sh status` shows them.)

```json
"grants": [
  { "src": ["autogroup:member"], "dst": ["*"], "ip": ["*"] },
  { "src": ["autogroup:shared"], "dst": ["*"], "ip": ["tcp:8445", "tcp:8446", "tcp:3478", "udp:3478"] }
]
```

(This follows Tailscale's own documents. It has not been tried in a real network by whoever wrote it down.)

## When it does not open

- **"This is a private place."** Tailscale is fine: this browser has no key yet. Open the private link in it.
- **Nothing opens, for one of you:** Tailscale is switched off on that device, or the computer was not shared with that account.
- **It is shown in green, and still nothing opens:** quit Tailscale on the room's computer and open it again (on Linux
  `sudo systemctl restart tailscaled`). If that is not enough, take the share back and share it again.
- **It worked for months, and now for neither of you:** the computer has been signed out. Sign in there again, as in step 2, and
  see step 5.
- **The computer has got another name:** the room still goes by the old one. `bash scripts/deploy.sh status` says what to do. Your
  keys stay the same, but the links begin with the new name then, so each of you opens a key once more on each device.

## Leave these alone

- **Funnel** puts an address on the open internet. The room is not made for it when it lives at home, and calls cannot go through it.
  If the other person cannot have Tailscale, the way is [a rented server](setup-server.md).
- **`tailscale serve reset`** takes away everything the computer offers there, also what has nothing to do with the room.
