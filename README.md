# Pox Nora Match History

A dashboard of every ranked Pox Nora player, with the full match history of anyone you look up.

## For players: the installers

`npm run package` builds two installers in `dist/`, each with its own copy of Node, so nothing else needs installing:

- `Pox-Nora-Tracker-mac.dmg`: an app to drag into Applications. It runs on Apple and Intel Macs.
- `Pox-Nora-Tracker-Setup.exe`: a Windows 10 and 11 setup program that installs for one person, with no administrator
  password needed.

These run the website and the recorder only (not the worker), keep everything in one folder per person, and open
`/m/live`. The Read me inside each says how to install, start and stop it. Building needs `makensis` (`brew install makensis`).
The Windows setup is not signed, so Windows asks the person to confirm before running it the first time.

## Running it

Copy `.env.example` to `.env` and fill it in, then run:

    npm start            # everything below, stopped together with Ctrl+C

Or run the parts separately:

    npm run server       # the website, at http://localhost:3000
    npm run recorder     # records matches from the game on this computer (Mac or Windows)
    npm run worker       # reads poxnora.com; must run on a Mac with Chrome

The worker needs the Cloudflare cookie from a normal Chrome visit to www.poxnora.com. Reading it opens one macOS
password window each time the worker starts. Choose **Allow**; **Always Allow** would let any script on the Mac read
Chrome's cookie key. If you refuse, it does not ask again until you restart it.

When Cloudflare blocks the worker, the page says so and the worker stops contacting the site. Open www.poxnora.com in
Chrome and it carries on by itself.

## What gets fetched

- **The leaderboard**, once an hour (about 53 pages). Trends come from comparing readings, so they start with the second.
- **A player's history**, only when somebody opens that player. It is refreshed every 10 minutes while the page is open. A long history is copied about
  40 pages at a time, so that it does not hold up quick updates.

- **Decks and factions**, from the Pox Nora game running on the same computer. See below.

Requests are at least 1.5 seconds apart.

## Decks and factions

poxnora.com does not say what anybody played, but the game server tells the game. Two things are read on your own
computer, so this covers matches played there, from the day you start using it:

- **Both players' factions, battlegroups and the result**, from the messages the game server sends. The recorder takes
  only traffic *from* the server, so it never sees your password. It sends and changes nothing, and reports a match only
  once it is over. On a Mac it uses `tcpdump`, which needs read access to `/dev/bpf*`; the Mac app asks for the password
  once per restart to grant it, and Wireshark's ChmodBPF works too. On Windows a small PowerShell helper,
  `src/wire/capture.ps1`, reads a raw socket as administrator, so Windows asks to allow it each time the recorder starts;
  it writes the same capture format tcpdump does. Windows Firewall hides incoming packets from a raw socket, so while it
  runs the helper adds an inbound rule named "Pox Nora Tracker" that lets only itself receive TCP from the game port, and
  removes the rule when it stops. Another firewall or antivirus may need the same exception. The live page says
  "Waiting for the game" until something from the game server has arrived. The recorder must be running when the match starts. Of an opponent's
  battlegroup it knows only the runes they revealed. Matches you watch are recorded too, and then that goes for both sides.
  Rune names come from the game's own files, found through Steam's list of library folders on any drive.
- **Your deck's name**, from the game's log, which keeps the current launch and the one before. This works for Quickmatch
  even if the worker was off. If the first source missed a match, your factions are taken from the deck: initials in its
  name (KF, FS, FW, IS, ST, SP, SL, UD), or what you set on the player page.

A recorded match shows straight away, marked "not on the site yet", and gains its map and rating change once the site lists
it. Both sources are matched to the site's results by time, and factions by player names as well. They are kept in
`data/players/seen` and `data/players/decks`.

## Match analysis

While the recorder runs, every match played on its computer is also recorded move by move. Open `/m/live` beside the game, or
`/m` for saved matches and your champions' averages. Each match has five tabs:

- **Overview**: both sides compared, the match turn by turn, every champion's life, spells and equipment.
- **Improve**: what cost you most, with the turns it happened on, and an efficiency scorecard against your opponent and your
  own average from the last 20 matches. The average needs three finished matches.
- **Champions**: deploy order, AP spent moving, attacking and on abilities, damage, trades, and who hit whom.
- **Turns and board**: where everything stood, walked and fought on each turn.
- **Combat log**: one line per action, with search and filters. Select a line for the game's own sentences.

The recorder must be running before the match starts; the live page says whether it is.

**Nora.** The game sends your own bank but not the opponent's, so theirs is worked out from what reaches the board: the
first player starts with 60 and the second with 92; each turn adds 45 from the shrine (25 once it becomes an avatar) and
12 per font held as the turn began; nora globes give 15% of the dead unit's cost, or 10 for a summoned one. Abilities,
spells, relics, equipment and traps that make, take, save or discount nora are applied as they fire, with conditions,
counts and caps read off the board. Worked out the same way for your own side, the result matches your real bank on 91%
of turns. What cannot be seen stays out: cards held hidden, terrain-based effects, and False Orders. When the opponent
pays for more than the board shows them earning, the extra is shown as unseen nora; bots get extra nora that never
appears in the log.

The rules come from the official card feed: `node tools/nora-rules.ts [feed.json]` writes `src/match/nora-rules.json`
from every champion, ability, spell, relic and piece of equipment. Amounts the cards do not state are learned from your
own matches, where the game logs every change to your bank: `node tools/nora-learn.ts` writes `src/match/nora-learned.json`.

During a
match, an enemy's steps in stealth are left out; they appear once it ends. Matches are in `data/players/matches`, saved every
30 seconds and when they end, as events rather than totals, so new statistics also work on old matches.

## Things to know

- Map popularity on the front page covers only players who have been looked up.
- Rating curves are worked backwards from today's rating. The site recorded no rating changes before 2016.
- Data is in `data/players`, one file per player, with hourly readings in `data/players/leaderboard`.

`npm test` runs the tests and `npm run check` checks the types.

## License

Public domain, under the [Unlicense](LICENSE): anyone may copy, change, use or share it for any purpose.
