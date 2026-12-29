# Asking for something in words

This needs [a helper](#getting-a-helper), and a room begins without one: then the two of you decorate by hand, with what is in the
tray. With one, there is a field to ask in as well.

While decorating ("decorate" in the drawer), press anywhere in the room (a thing, a piece of furniture, a bare spot) and
type what you would like: "a lamp here", "make this smaller", "the sofa in dark green". A slip of paper with your words,
in your colour, stays pinned to that spot, and whoever is decorating sees it. Usually within a few seconds the room
changes in front of you both.

- **The slip says what became of it:** "done", with an undo either of you can press; "on its way" when it has to be built
  first; or one plain sentence when it cannot be done, and what could be done instead. The latest two are open (one on a
  phone), the others show their first words until they are pressed. A finished one is gone after a day, or when one of
  you takes it down. All of them are kept in the room's history; but when a note that was made or written in by
  asking is erased for good, the words of that ask are erased as well.
- **Slips keep out of the way.** They hang beside what they brought, not over it, and never over the camera and microphone
  buttons in your own window. A press on their paper goes no further than the paper.
- **Undo takes back the last thing you did,** by hand or in words. It takes back only what is still as it was left: what
  one of you changed, wrote in or played on since stays, and the slip says so.
- **It goes on from the last one:** "a bit more", "no, the other way".
- **It cannot do much, on purpose.** The helper has no tools, no files and nothing to run: all it can give back is a short
  list of changes in one fixed form, and the room checks each of them. It cannot erase anything (what goes away goes in
  the box), change the words of a note you did not press on, or touch the call. It is told that what a note says is never
  a wish; and if a note talked it round all the same, that short list is still all it could do, and undo takes it back.

## Getting a helper

It is Claude, made by Anthropic, and goes by an API key that one of you puts in, in the room itself:

1. Put some credit on [an account at platform.claude.com](https://platform.claude.com/spending/billing). That is something else than
   a Claude subscription, and is paid by use; the least is $5. (The subscriptions Max, Ultra and Team come with
   [credit for it](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers) every month, which has to be
   claimed once.)
2. [Make a key there](https://platform.claude.com/keys/api-keys): "Create key", and "Somewhere else" if it offers you other ways
   first. Under "Expires" choose "Never", or the room will need a new one after that day. Under "Scope" choose a workspace, and not
   "Organization".
3. In the room: "decorate" in the drawer, and "put in a key" in the tray. The room asks Claude whether it takes the key, and keeps
   it only then.

From then on both of you can ask, and whoever's key it is pays: about two cents for each ask, and no more than 40 of them in a day
unless [you say so](#settings-and-the-list). "whose key is it?" under the field tells whose, and either of you can take it out there.
Then everything is done by hand again.

The key lies in a file of its own beside the room's data (`helper-key.json`), on the computer the room lives on. It is never shown
again, and is neither in the room's log nor in its daily copies. [A copy of everything](keeping.md#copies) holds it, as it holds
your two links.

The subscription itself would not do: it is [for the one person](https://code.claude.com/docs/en/legal-and-compliance) it belongs to,
and here two people ask.

## What is sent, and to whom

Without a key nothing is sent. When one is put in, the room tries it with a single word of its own. After that nothing goes until
one of you asks for something, and then this does:

- your words, where you pressed, and what the two of you asked for in the ten minutes before (the last two, but not one
  you took back before the helper got to it);
- how the room is laid out: which furniture stands where, its colours, where things hang and how large, which of you put
  each of them up, which stickers there are and which games, what is in the box, and your two colours. The two of you are
  "a" and "b"; a name goes along only when it is in your own words or in the note you pressed on;
- **a note only when you pressed on that note, a photo only when you pressed on that photo** and it cannot be done without
  looking (it is then sent once, made small). A kavad counts as a photo, and its picture shows the two of you. All other
  notes and photos are blank.

The call, the music, a shown window, what you type to each other and your two private links are never part of it.

**How long it is kept:** 30 days, and up to two years when Anthropic's safety checks have marked it.
[Its terms](https://www.anthropic.com/legal/commercial-terms) say that it may not train models on what comes with a key. The model
used here is only offered where it may be kept for those 30 days. If your account there has "zero data retention", Claude says so when
you put the key in, and `HELPER_MODEL=claude-opus-5-5` is one that works.

## Settings and the list

In [the file with the settings](keeping.md), then `bash scripts/deploy.sh` again:

| | |
| --- | --- |
| `ASKS_A_DAY=40` | how often it may be asked in a day, by the two of you together |
| `HELPER_MODEL`, `HELPER_EFFORT` | another model than `claude-opus-5-6`, thinking more than `low`. [Which there are](https://platform.claude.com/docs/en/build-with-claude/effort). If every slip says afterwards that claude turned it away, it is one of these two |

The room's log has one line for each time the helper was asked, also when nothing
came of it: how long it took, what it cost (when that is known) and how many that makes today, and never a word of what
was asked.

```sh
bash scripts/deploy.sh asks              # what they asked for that has to be built
bash scripts/deploy.sh asks built 2      # the second one is there now: its slip says so for a day
```

`bun scripts/try-asks.ts` tries the helper on some sixty asks of the kind two people really write, and says what came of
each. It asks Claude for real, with the key in `ANTHROPIC_API_KEY`, for a bit over a dollar. So it is not one of the ordinary
tests: run it after changing what the helper is told (`src/server/asks-words.ts`).
