# Changelog

Each version's section becomes its release notes on GitHub and in **Settings > Updates**.

## [0.13.0] - 2026-12-24

### Added
- **Oathbreaker**, an uncensored online service, can write stories and describe photos. In **Settings**, set **Runs on** to the
  online option and **Service** to **Oathbreaker**. Its eight models are listed with their prices; you add your own key.

### Fixed
- Online models that think before answering now get room for it, so short answers such as ideas no longer come back empty. The
  "up to" price includes that thinking.

## [0.12.0] - 2026-12-24

### Added
- A warning before a model on this computer loads while memory is short, such as "Only 1.1 GB of RAM is free". **Go ahead anyway**
  carries on and stops it asking for an hour. It covers replies, ideas, rewriting, learning a style and describing photos.
- **Settings > Writing model** shows whether each model fits your computer right now, or how much graphics memory it is short of.

## [0.11.0] - 2026-12-23

### Added
- **Vault > Writing styles** learns from stories you like, from Grok or anywhere else. The app reads them and writes a style guide
  you can change. Pick the style when you start a chat, or under **Chat settings**. The writer also sees two short passages that
  fit the scene, which you can turn off.
- A character's **main photo** can be picked: tap a photo or video on their page, then **Make main photo**.
- **Settings > Balanced** switches to a smaller Cydonia 24B. It leaves about 4 GB of a 16 GB graphics card free and follows a
  story much better than the light model.

### Changed
- Removing photos and videos is easier: the buttons now stay in sight while you choose, and **Choose all** picks everything.

### Fixed
- **Rules** says **Saved** again after saving. Your rules were being saved, but the page didn't show it.
- Ideas no longer end on a comma.
- A reply that starts by repeating your message or announcing the scene is saved without that line.

## [0.10.2] - 2026-12-23

### Changed
- **Rules > What to include in descriptions** no longer skips any body measurements. The photo model is only told to leave out
  chest, hip and bottom sizes for a character who looks under 18.

## [0.10.1] - 2026-12-23

### Changed
- **Rules > What to include in descriptions** now takes one thing per line, such as "hair length" or "finger length". Each gets
  its own line in descriptions made from photos, with the AI's best guess instead of nothing when a photo can't show it exactly.
  Sizes come as numbers with units. Press **Update description** on a character to use it there.
- After writing a description, the app says which of your lines got no answer. Chest, hip and bottom sizes are never guessed from
  photos, and can be typed in by hand.

## [0.10.0] - 2026-12-23

### Added
- **Branch from here** under a reply starts a new chat with the story up to that point. The first chat stays as it was.
- **Get ideas** by the message box suggests three ways the story could go on. Pressing one puts it in the box, where you can
  change it before sending.
- **Chat settings > Creativity** sets how predictable or surprising each chat's writing is. Chats start in the middle, which is
  how they were written until now.
- **Read aloud** under a reply reads it with the voices built into your computer or phone. **Settings > Read aloud** sets the
  voice and speed, and can start each new reply by itself.

## [0.9.2] - 2026-12-23

### Fixed
- Appearances written from photos no longer include lines such as "Age: apparent age cannot be determined".

## [0.9.1] - 2026-12-22

### Added
- **Update description** on a character's page looks at their photos again and rewrites an older appearance. It can be undone.
- **Rules** has a place for your own rules on how characters are described from photos.

### Changed
- Appearances written from photos say more about the face, expression, hair, eyes, posture, grooming and style.
- Free models use less graphics memory: about 1.3 GB less for the 12B writing model, at the same speed. This applies when Story
  Writer starts Ollama, and not if Ollama was already running.

## [0.9.0] - 2026-12-22

### Added
- Characters can have alternate personalities. Add them on the character's page, and pick one per chat.
- **Vault > World facts** keeps places, groups and history. The AI is told about one only when its words come up.
- When editing a reply, select some of the text to have the AI make it shorter, add detail or change it the way you say.

### Changed
- Adding a newer folder or MEGA link to a character skips pictures that are already there, even resized or re-saved ones.
- New pictures from a MEGA link are labeled on their own when the vision model is free to use, so stories can show them.

### Fixed
- Labeling in the background could undo part of an analysis running at the same time.

## [0.8.0] - 2026-12-22

### Added
- Story Writer updates itself. It checks GitHub after opening and every six hours, and says when a new version is out.
  **Settings > Updates** shows what's new, and **Update now** downloads it, checks it, backs up your stories, installs it and
  opens the app again.

## [0.7.0] - 2026-12-22

### Added
- Characters can have short videos as well as photos, from files or MEGA links. They play beside matching scenes.
