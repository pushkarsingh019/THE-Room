# The record player

It plays what is in the Music app of the Mac the room runs on, by way of a small program of its own ("Room Records", in
`music/`). A room on Linux has none, and neither has one on a Mac that is too old for it: such a room begins without a player, and
one that is taken out of the tray has nothing to play.

## Whose music it is

Read this first. The room passes on, live, what your Music app plays, to the other person as well. [Apple's
terms](https://www.apple.com/legal/internet-services/itunes/us/terms.html) give you its music "only for personal, noncommercial
purposes", an individual membership for a single device at a time, and do not let you "share, or distribute" it. The player does
nothing until you connect it, and whether you do is for you to decide.

## Connecting it

Sit at the Mac the room runs on and run this, once. (macOS 26 or newer, and Apple's own chip.)

```sh
bash scripts/records.sh          # builds the program, asks macOS for leave, and plays you a first song
bash scripts/records.sh status   # is it there? (asks nothing, changes nothing)
bash scripts/records.sh again    # all of the first time once more, if you ever want that
```

Run without a word when it is connected already, it says so and does nothing: no song, no question. `scripts/deploy.sh`
builds the program by itself whenever it has changed. If that Mac has a developer certificate, macOS keeps what you allowed,
because that goes by the program's name and the certificate. Without one the new program is a stranger to macOS: the old one
stays, the deployment says so, and you run this once more when it suits you.

macOS asks you up to three things, once each:

1. perhaps for your login password, because the program is signed with your developer certificate if that Mac has one
   ("codesign wants to sign using key…"; choose Always Allow). Without a certificate it works as well, but then macOS asks
   the next two again whenever the program itself has changed;
2. whether "Room Records" may control "Music": that is how it reads the library and puts a song on;
3. whether "Room Records" may record the Mac's system audio. macOS has no smaller question for this. The program listens
   to Music and to no other app, and not to a microphone.

**Where the sound goes.** It is passed on live to the two of you and never kept: not on that Mac, not in the room's data,
not in its logs, and neither is what was played. Your devices hold the last few seconds in memory to play them in step, and
a browser may hold on to the covers it has shown for a day, as it does with other pictures.
What keeps it to the two of you is what keeps the room to you: the two private links. Without one, the sound, the covers
and the names in the crate are not given out. For what is in the library, names, covers and sound come from the Music app
on that Mac, and no other server is asked for any of them. (Music itself streams from Apple what is not on that Mac, as it
always does.) Apple is asked only when one of you looks for something; what it is then told is
[below](#songs-that-are-not-in-the-library). What is sent
when you [ask for something in words](asking.md) says that a record player stands in the room, and
never what is on it.

- **What is in the library is there at once,** and what somebody adds to it in Music is in the crate some minutes later.
  Songs that cannot be played any more and films are left out.
- **What you can do about it** is always at the top of the records: the song before, pause, the next song, and how loud it is
  for you alone. The player need not stand on the table: "put it in the drawer" is there too, for either of you and for both,
  and the record plays on. A small one then turns on the drawer's button, and pressing that leads back to the controls.
- **The music goes on.** When a song or a record is over, more follows by itself. It is what Autoplay in Music has picked, if
  that is on (the ∞ in Music's list of what plays next), and one song passes into the other as Music makes it. If Autoplay is
  off or brings nothing, the room picks from the library: the same people, the same album, what was added at about the same
  time, and nothing again that was on lately. The strip says "came by itself" under such a song; back, pause and next work on
  it as on any other. "the music goes on" in the controls switches this off and on for both of you, when a record is to end; once
  you have both left it is on again. A film stops it, and so does an empty room. When nobody has touched anything in the room
  for two hours it ends with the song that is on, unless you are both there with a camera or a microphone on.
- **Whose Mac it is.** While a record is on, Music is silent on that Mac itself and is heard in the room instead. (If the small
  program should ever crash in the middle of a song, Music can be heard there for a moment, until the next one has paused it.) If
  its owner is listening to something there, that is theirs: the other person is told that Music is busy, and not what is playing.
  The owner sees it at the front of the crate and can let the room hear it too: that song, and what follows on the same album or
  on a playlist somebody made. Anything else they choose in Music is theirs again, and the other person is shown neither its name
  nor its cover. (What Autoplay goes on to is let in only when it cannot be a choice of theirs: it is on no playlist, and it began
  while the song before was still fading, or just when that was over. In doubt it is stopped unheard, and the room picks something
  itself. When a song that they let the room hear is over, the room picks too.) Whoever pauses Music at the Mac, or chooses
  something else there, lifts the needle. The room is taken to belong to the first of the two names; if the Mac is the other
  person's, put `MUSIC_OF=b` in [`config.env`](keeping.md#settings) and deploy again.
- **Opening the crate opens Music,** hidden, if it is not running. While a record is on, macOS shows its purple sign for an
  app that hears the system's audio. The small program leaves by itself ten minutes after it was needed last.
- **In step.** Everybody hears it two seconds after Music plays it; that is how long the arm takes to come down, and it
  hides a line that stops for a moment. In tests two browsers on one Mac were about 10 ms apart at most. Bluetooth headphones
  add a delay that browsers do not always tell, so somebody with those can be a little behind.
- **Covers** come from Music too. For some songs that are only streamed it may have none to give, and they get a paper sleeve with
  the name written on it. Apple's search could be asked for those covers by name; the room does not do that, because
  Apple would then be told, by the room, what is in the crate.
- **What it needs:** macOS 26 or newer on a Mac with Apple's own chip; and to listen, Safari 26, or a Chrome, Edge or Firefox
  of today. An older browser says that it is too old, and everything else in the room works. On an iPhone, the switch for
  silent mode silences records as well while nobody is talking.
- **What to know about Music's own settings.** To hear songs to their end, turn off Song Transitions in Music's settings, under
  Playback. With it Music blends the end of a song into something that it picks itself, 20 s and more before the end, whatever it
  has been told; in the middle of a record the room pauses that at once and goes on with the record. Music's volume counts: turned
  down there is turned down in the room. If Music plays to an AirPlay speaker, nothing can be heard in the room; choose the
  computer in Music. Between two songs of a record there is a short rest, because Music is told to play one song at a time.
- **Taking it away again:** delete `Room Records.app` in `~/.local/share/room/`, and "Room Records" under System Settings,
  Privacy & Security, in both Automation and Screen & System Audio Recording. Then run
  `defaults delete com.pushkar.room-records`, or the next `scripts/deploy.sh` builds the program again.

## Songs that are not in the library

Look for something in the crate, and after what the library has comes "from Apple Music": songs and albums with those
words in them, or by somebody of that name. They are put on like any other record, by either of you. Nothing is added
to the library, and none of Music's settings is touched. It needs the Apple Music subscription of the account in Music
on that Mac.

- **What Apple is told.** The room asks Apple's public search (`itunes.apple.com`, which needs no key), once somebody
  has stopped typing for about half a second: the words, and the country of the shop. It asks again for what is on a
  record that is pulled out, and fetches the covers from Apple's picture servers. All of that is asked by that Mac and
  not by your devices, so Apple sees the internet address of that Mac, and not who of you is asking, nor what is in
  the library. The answers are kept in memory for a day, and what was looked for is not written into any log. "Look at
  it in Apple Music" on a record is an ordinary link to Apple's page; only pressing it takes your own browser there.
- **It does not ask too much:** at most 15 times a minute (Apple allows about 20), and when Apple says that it is
  enough, or there is no internet, it is left alone for a while. The crate says so, and what is in the library is
  there as always.
- **How they are played.** Music has no command for this. The small program tells it to open the album's page, and
  then to play from there and go on to the song, while Music is silent on that Mac and nothing is passed on; only when
  Music itself says that it is on that very song, by name and length, does it begin, from its beginning. It takes four
  to nine seconds until the needle is down, most of it Music loading the page. If it does not get there within 13
  seconds nothing is played, and the room says so. After one song from an album its next one
  follows by itself, because that is how Music goes on.
- **Music blinks.** Opening a page makes Music come out of hiding, whatever it is told, and the program hides it again
  at once. That was measured as two to four times for 10 to 40 thousandths of a second for a record, on that Mac only,
  and Music never becomes the app in front. If its owner has Music open, it stays open, and shows the page of that
  album. A record from the library does none of this.
- **It may stop working one day.** Apple does not describe this behaviour anywhere (it was found with macOS 27.2). All
  that rests on it is in `music/Far.swift`. When two records in a row cannot be put on, the crate says that songs from
  Apple Music cannot be put on just now, offers none for ten minutes, and the library plays on as before.
- **Which shop** is looked through is what that Mac has noted down about the account in Music. If that cannot be found
  out, or is not right, put `MUSIC_COUNTRY=fr` (the two letters of the country) in `config.env` and deploy again.

The proper way would be Apple's MusicKit, which could do this without opening a page. It is only for members of the
paid Apple Developer Program: a program signed with a free account is refused.
