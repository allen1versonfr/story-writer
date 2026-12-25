# Story Writer

Write long, character-based stories with AI that runs on your own computer, or with Grok or Oathbreaker.

## Install

Run `Story-Writer-Setup.exe` from [Releases](https://github.com/allen1versonfr/story-writer/releases/latest). It adds a desktop shortcut and needs nothing else. The installer isn't signed,
so if you download it, Windows may ask you to confirm: choose **More info**, then **Run anyway**.

## First start

Press **Set everything up**. The app installs [Ollama](https://ollama.com) if it's missing, starts it, and downloads the
two models. After that it starts Ollama by itself, and closing the app closes Ollama too, unless another program has a
model loaded in it.

| | Default | Download |
|---|---|---|
| Writing | Cydonia 24B v4.3 | 12.8 GB |
| Vision | Qwen3.5 9B | 6.6 GB |

Both run free on your own computer. In **Settings** either can be changed to another Ollama model, a llama.cpp server, or
Grok, Oathbreaker (uncensored) or another online service that speaks the OpenAI chat completions format. Online services need an API key and are
billed by that service; the app shows an estimate first and the actual cost afterwards.

## Write

1. In **Characters**, choose a folder of one character's photos. The folder's name becomes their name, and the vision
   model labels every photo and writes their appearance. You can edit all of it, or make a character by hand.
   A shared [MEGA](https://mega.nz) folder link works too: the computer downloads the photos, so you can paste one from
   your phone. JPG, PNG, WebP and GIF are read; HEIC is not.
2. In **Vault**, save story prompts with their characters attached and start a chat from any of them. Master prompts, for
   fixed rules, are there too.
   Tick **Put this character in every story** on a character, such as a general male lead, and no chat needs them picked.
   **Vault > World facts** are told to the AI only when their words come up in a chat.
3. In **Chats**, pick who is in it and type. Say what happens next, or ask something about the story. **Carry on** with
   an empty box continues it. Each chat keeps its own characters, master prompt and history.

**Get ideas** suggests three ways to go on and puts the one you press in the message box. **Branch from here** under a reply
starts a new chat from that point and keeps the first one. **Chat settings > Creativity** goes from steady to surprising.
**Read aloud** uses the voices built into the device you are on, so nothing is sent anywhere; choose one in **Settings**.

Short videos work the same way, from files or MEGA. They are converted to MP4 with [ffmpeg](https://ffmpeg.org), which comes
with the app, and only the first minute is kept. The vision model sees four moments of each. In a story they play when pressed.

Once a reply is written, the app picks up to two photos that fit the scene and sets them beside the right paragraph. It
shows none when nothing fits, and only uses photos with a label: a character's page can label the rest in the background.
You can swap or remove any picture, or turn them off for one chat in **Chat settings**.

**Rules** holds what the writer must always do. The app also adds what it learns there from your messages, your edits and
what you type after **Try again**. You can change or delete any of it, or switch learning off.

**Vault > Writing styles** learns how stories you like are written. Paste them or add text files, and the app writes a style
guide you can edit, then pick for any chat. The model itself isn't trained: the guide and two short passages that fit the scene
go along with your message. If you use stories another AI wrote, check that its terms allow that.

On a character's page, tap photos or videos to choose them. One can become the main photo, and any number can be removed.

Before a model on this computer loads, the app warns when RAM or graphics memory is short, and you choose whether to go on.
**Settings > Writing model** shows which models fit right now.

If the computer feels slow, **Settings > Writing model** can switch to a lighter model or free the graphics memory at once.
Closing the app frees it too. Clothes in photos are treated as a character's taste, so outfits change with the scene.

When a chat outgrows the model's memory, the app writes notes on its oldest part in the background and sends those instead.
**Chat settings > Story notes** shows them, and you can correct them: a small model can miss a detail. The rules and
characters are never cut.

Local models often stop well short of a long reply, so the app asks them to carry on until it is about as long as you
chose. Rules such as "keep replies short" switch that off.

**Search chats** looks through titles, characters and everything written. **Chat settings** also saves a story as a web page
with its pictures, or as plain text.

## Use it on your phone

In **Settings**, under **Phone**, choose a code and turn on phone access. Scan the QR code while the phone is on the same
Wi-Fi, then enter the code once. The app must be open on the computer, which does the writing. If Windows asks about
network access, allow it.

The code stays the same until you change it, and changing it signs out every phone. Five wrong tries lock a device out
for 15 minutes. The connection isn't encrypted, so use it only on Wi-Fi you trust.

## Your data

In the installed app, choose **File > Open data folder**. When run from source, it's the `data` folder here. It holds
your stories, photos and any API key as plain files, so don't share it. Updating or uninstalling the app leaves it alone.

The installed app checks GitHub for a new version after opening and every six hours. **Settings > Updates** installs it: the
download must match GitHub's checksum, your data is backed up first, and the app closes and opens again.

The installed app backs up chats, characters and photos once a day and keeps the ten newest backups. **Settings > Backups**
restores one, or moves them to another drive or a synced folder, which is what protects you if this drive breaks. API keys
and phone codes are left out of backups.

## Develop

Needs [Node.js](https://nodejs.org) 24 or newer.

- `npm install`, then `npm run dev` and open http://localhost:3000
- `npm run exe` builds the installer into `dist`
- `npm run release` tests, builds and publishes the version in `package.json` as a GitHub release, with its notes from
  `CHANGELOG.md`. Installed copies then offer it as an update. `gh workflow run release.yml` does the same on GitHub's
  computers, so yours stays free
- `npm test`, `npm run typecheck`, `npm run lint`
- `npm run dev:test` runs on port 3100 with separate data, and `npm run fake-ai` gives it a stand-in for the AI

The style rules are in `DESIGN.md`.

The installer includes [ffmpeg](https://ffmpeg.org) 6.1.1 (GPL 3, with its license beside it), built by
[gyan.dev](https://www.gyan.dev/ffmpeg/builds/). Its [source code](https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz) is available from ffmpeg.org.
