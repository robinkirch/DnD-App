<!--
  User changelog ("What's new?" in the top bar). Newest version first.
  Exactly one entry per day, with the highest version of that day: add later changes of the same day here and raise the number.
  Format per version: "## <version> – <date>", followed by Markdown.
  Keep the same versions as de.md.
-->

## 1.113.0 – 2027-01-01

### New
- **"Chronicle" tab with documents:** The "Log" tab is now called "Chronicle" and has three sections: Sessions, Documents and My note.
- **Shared documents:** Players create as many documents as they like and write in them at the same time; you see who is writing and where their cursor is (in their dice colour). Every player may rename, delete and share or hide any document from the DM (new documents are shared). The DM reads and writes along in shared documents. Insert references to recipes, monsters, notes, quests and players like in session notes.
- **Versions:** After 10 minutes of writing or 10 minutes of pause a version is saved; versions of the last three days with changes are kept. Anyone who may write can view an older version and restore it.
- **My note:** Every player has a private note nobody else sees, not even the DM.
- **At the map table:** The left side table is bigger now. Next to the book lie a stack of parchment sheets with a quill for the shared documents and a small notebook with a lock for your note; a click opens the window where you pick them. On a phone, where there is no table, a button at the top opens it.
- The DM can hide Documents and My note from players like the other sections.

## 1.111.0 – 2026-12-31

### New
- **Hidden notes (DM):** Notes can now be hidden from players like quest boards: tick "Create hidden" when creating one, later use the eye on the note or the "Visible to players" switch in the edit dialog; "Reveal now" makes it visible in one click. Hidden notes look pale and carry a "DM only" badge, and the filter bar has "Visibility" for them. Players don't see them anywhere, not in the book at the map table, in map markers or as references. Only revealing shows up in the log.

### Fixed
- **Making monsters known:** When the game master makes a monster from the monster collection known to the players, they now choose what goes into the bestiary: image, hit points, resistances/immunities/vulnerabilities and the description (the stat block with values, traits and actions). Only the image is selected at first. The game master's notes always stay out, and if the monster has a cover name, the texts use it instead of the real name.

## 1.109.0 – 2026-12-30

### New
- **Hidden quest boards and notices (DM):** An eye on a quest board's tab hides it from players or reveals it; when you create a board you can tick "Create hidden". In a notice, "Visible to players" toggles a single quest, and "Post now" makes it visible in one click. Hidden things look pale and carry a "DM only" badge; players don't see them on the board, on maps or in the log. Only revealing shows up in the log. Everyone can still create boards and notices.
- **Positive conditions:** Besides the negative ones there are now positive conditions like Blessed, Hasted, Inspired, Dodging, Hidden, Raging, Heroism, Shield of Faith, Sanctuary, Enlarged, Flying and Protection from Evil and Good; Invisible and Concentrating now count as positive. On the map, negative conditions sit on the left of a figure and positive ones on the right (with a golden rim). The combat board, the signs and the character sheet show both groups separately. When you type your own condition, you choose whether it is positive or negative. Existing D&D campaigns need the template update.
- **All spells in the template builder:** In the "Lists" step, "Show and edit spells" opens the whole spell list with search and filters by level and class. In your own templates you can change, add and delete spells there; built-in templates can only be viewed.
- **Spell overview for the game master:** The "Character" tab has a "Spells" sub-tab with every spell of the campaign to look up, own spells are marked. Players don't see it.
- **Unarmed strike:** Under "In combat → Anyone can do this → Attack" there are now attack and damage rolls for an unarmed strike, for every class. Monks roll their Martial Arts die (with Strength or Dexterity), Tavern Brawler and Dragon Hide 1d4, the Unarmed Fighting style 1d6, or 1d8 with free hands, everyone else 1 + Strength. In combat the roll counts like a weapon attack. Existing campaigns need the template update.
- **Own features and actions (game master):** Under "In combat", use "+" next to action, bonus action or reaction to add your own one directly; under features use "Own feature". Each can have up to four rolls: a roll from the sheet (e.g. Athletics) or your own dice like `1d6+{mod(str)}`. The dice buttons sit right on the entry.
- **"Anyone can do this" with rolls:** Hide, Search, Study, Influence and Help show the fitting skills as dice buttons, following the 2024 or 2014 rules. Opportunity attack and second light weapon highlight your fitting equipped weapons, even when collapsed. Existing campaigns need the template update.
- **Equip by dragging:** Drag an item from the inventory straight onto an equipment slot. While you drag, the slots it fits light up. Anything already there is unequipped.

### Improved
- **Versatile weapons:** If the other hand is in use, the two-handed attack no longer disappears but is greyed out. The question mark behind it tells you what is in that hand.
- **"Use" in combat:** The button stays clickable after use, and the action is no longer struck through or greyed out. Whether it is used up is shown next to it.
- **Tidier "In combat":** Each action is split into attacks, features, cantrips and spells, each with a count and collapsible on its own. Attacks, features and cantrips start open, spells closed. Empty parts are not shown. Applies to the sheet and the combat bar window.
- **Spell buttons in your design colour:** "Damage" and "Cast" on spells and the spell slot pips were always red; they now use the colour of your design like the other buttons.
- **Equipped items don't count towards the inventory:** Equipped items stay visible in the inventory (blue frame with a shield) but no longer count towards slots or carrying weight. Unequip them and they count again.

### Fixed
- **Progression with milestones:** Switching a track from XP to milestones in the template builder still showed XP on the sheet (or "0" if the XP value had been deleted). Now only what belongs to the chosen mode counts.
- **Dragging in the inventory:** Dropping shortly after starting a drag sometimes hit the slot next to it, and after a cancelled drag (e.g. with Esc) the "Move to …" fields at the top stayed open.

## 1.102.1 – 2026-12-29

### New
- **New game template "D&D 5e (2014)":** classes following the 2014 rules (e.g. the cleric picks a subclass at level 1, the wizard at level 2), races with subraces (hill dwarf, high elf …) that give the ability score increase, and backgrounds from the 2014 Player's Handbook. At levels 4, 8, 12, 16 and 19 you still choose between an ability score improvement and a feat. It also has all subclasses from the 2014 Player's Handbook, Xanathar and Tasha at their 2014 levels (e.g. the cleric's Divine Strike at level 8). Spells are the 2024 version. It also has the 2014 feats: all from the 2014 Player's Handbook, the racial feats from Xanathar (e.g. Orcish Fury only for half-orcs) and the feats from Tasha, without a level prerequisite, so the variant human can pick one at level 1.
- **Weapon and armor proficiencies:** The D&D sheet now knows weapon proficiencies (e.g. martial weapons, longbow) and armor training. They come automatically from class, subclass and feats; you can add more yourself. Without proficiency the proficiency bonus is not added to attacks, a shield gives no armor class, and armor shows a note. Unproficient equipment is marked yellow, with the reason in the tooltip. Existing campaigns need the template update.
- **Proficiency on items (game master):** In the system values you set when a character is proficient with an item, and whether modifiers only apply with or without proficiency. Weapons and armor already imported from the packages are converted.
- **D&D Beyond import:** also takes over weapon and armor proficiencies.
- **Sheet layout with bands (game master):** In the template builder the character sheet now consists of bands one below the other. Each band has its own columns: three equal ones, wide left and narrow right, the other way round, or one across the full width. This way all abilities fit in one row, or the saving throws take two thirds of the width. Existing sheets stay as they are.
- **Display and size per block (game master):** Every block has the sizes S, M and L. Value lists come as a table, tiles or compact (small pills side by side), lists such as saving throws and skills as a table or compact, abilities as tiles or in one row, and hit points large or compact in one row.
- **Spells and charges on items (game master):** In the system values of an item you set charges (e.g. 7, regaining 1d6+1 after a long rest) and which spells it grants. For each spell you choose whether it costs charges, costs nothing or uses one of the character's spell slots, at which level it is cast (or the spell's own), whether a higher level is possible for more charges, and whether DC and spell attack are fixed or come from the character.
- **Item spells on the sheet:** While the item is equipped, its spells appear below the spell list in their own group with the charges, and under "In combat" with the matching action. Casting removes the charges, "−" and "+" set them by hand (e.g. "at dawn"). The equipment slot shows how many charges are left.
- **Pick instead of typing:** In the bonus menu and in the modifiers of an item you pick languages, resistances, conditions, features, advantage/disadvantage, and spells and spell lists for spell access from a list instead of typing keys like "#feuerball".
- **Type on weapons and armor:** In the equipment slot and in the list when equipping, the kind (e.g. "Martial weapons (melee)", "Heavy armor") and the properties (e.g. "Finesse, Light" or "AC 16, Strength 13, disadvantage on Stealth") appear below the name. In the slot the text is shortened; hover to see all of it.
- **What an item changes:** Hover over an equipped item in the character sheet and every value it affects lights up, e.g. armor class, speed and Stealth for chain mail.

### Improved
- **Hint when 3D dice do not work:** If a device cannot show the 3D dice (e.g. without hardware acceleration), a hint with tips to expand appears above the dice button. Results still arrive. If new rolls cannot be loaded right now (e.g. without internet), a hint appears there as well.
- **Character import:** Below the skills there is a hint to check the proficiency bonus (proficiency and expertise only carry over for matched skills). The light crossbow ("Crossbow, Light") and fully listed armor groups are now recognised as proficiencies.
- **Derivation over several steps:** Hovering over a value now also shows the values it is made of and what changes them, e.g. "Armor class = AC base 16 (chain mail sets 16) + AC bonus 0".
- **Disadvantage visible:** If a skill rolls with disadvantage (e.g. Stealth in heavy armor), this is shown in front of the value, with the reason in the tooltip.

### Fixed
- **Dice with a wrong device clock:** If a device clock ran fast, it showed no dice. The age of a roll is now calculated from the server time.
- **List in two columns:** The "Two columns" switch for lists in the sheet layout now works as soon as the block is wide enough.
- **Versatile weapons:** The "Two-handed" attack (e.g. longsword, warhammer, quarterstaff) is only offered while the off hand is free. With a shield or a second weapon the one-handed attack remains.

## 1.97.0 – 2026-12-28

### New
- **Equipment by category (game master):** Which slot an item may go on now depends on its category: weapons in the main or off hand, shields in the off hand, rings on the ring slots, boots on the feet and so on. The game template brings this along; in the campaign settings under "Inventory" you can set your own categories or single items per slot. In the template builder the mapping is part of the equipment slots.
- **Values apply in every template:** Bonus, damage, armor class and weight of an item are stored once on the item and also apply in copied or custom game templates.
- **Help for JSON files (game master):** Next to every JSON import (own item package, game template, spells in the template builder and in the spell library) a small question mark explains the file format field by field and shows an example file you can copy or download and import right away.
- **Magic weapons and armor as single items (game master):** The item packages "Weapons" and "Armor & Shields" now contain every magic variant as its own item, e.g. "Longsword +1" to "+3", "Flame Tongue (Longsword)" or "Chain Mail of Resistance (Fire)". Bonus, extra damage, armor class and resistances are calculated on the character sheet. The generic entries like "Weapon +1" have been removed from the "Magic Items" package.
- **Larger item import (game master):** The import dialog in the grimoire is wider and the table much taller. You can search (English names too), filter by category, rarity and selection, sort by any column and select or deselect all shown items at once. New columns: rarity, base form, value and weight.
- **Collapse and expand bags:** Bags start collapsed and show only their name and how full they are. Click the name to expand. Expanded, you see two rows of slots, or up to the last item plus five free slots.
- **Table view per bag:** The icon on the right of an expanded bag switches between grid and table (name, quantity, rarity, weight in weight mode). In the table, right-click opens the same menu as in the grid.
- **NPC packages (DM):** The monster collection has two new packages to import: all 23 NPCs from "Volo's Guide to Monsters" (wizard schools, warlocks, archer, master thief, warlord …) and "Everyday NPCs & Animals" with innkeeper, merchant, smith, farmer, soldier, officer, dog, livestock and more. They have no pictures yet, but fitting icons.
- **Recipe exceptions for several players (DM):** Under "Grimoire & Players", "Set recipe exceptions" guides you in three steps: choose players, tick entries in a searchable, filterable table, choose the access level. The table shows which exceptions the chosen players already have. The exception takes precedence over the category and stays when you change the category later. The old exception list per player is gone.
- **Current date in the settings (DM):** Under "Calendar" you set the day, month and year of the campaign directly instead of stepping through days in the tracker.

### Fixed
- **Equipping weapons:** In campaigns with a copied game template, weapons and armor could not be equipped. They can now.
- **Character import:** The import from D&D Beyond no longer overwrites the character name. Only characters without a name get the name from the export.

## 1.91.1 – 2026-12-27

### New
- **Monster images:** Monsters from the D&D monster package now come with a picture when you import them into your collection (almost all). Monsters you imported earlier keep what they have.
- **Bags in the inventory:** Your inventory now consists of bags, for example General, Food and Keys. Each bag only takes what fits; your own items fit everywhere. Drag items between the bags.
- **Your own names:** Use the pencil to name your bags.
- **Set up bags (DM):** In the settings under "Inventory" you create bags for everyone: what goes in (everything, food, keys or certain categories), an own limit, and whether the bag counts towards the shared limit, counts as a flat amount or not at all. Under "Grimoire & Players" you change this for single players or give them their own bags.

### Improved
- **What is too much** stays in its place in the bag, marked red, instead of moving to a separate row.
- The collective fields for food and the key ring are gone; food and keys lie in their bags.

## 1.90.4 – 2026-12-21

### New
- **Light, rebuilt (DM):** In the new "Light" panel next to the fog you paint areas dark or bright again; everything else stays bright. A map can now have bright and dark parts.
- **Light sources:** Place one with a click on the map, drag it into place and set how far it shines bright and how far dim. Players do not see them; you switch them on and off.
- **Seeing in the dark:** In the dark, tokens with darkvision see in gray. A lit spot within their sight range is visible even beyond their darkvision, highlighted in warm gold. Dim light fades from gray to gold.
- **"Sees normally in the dark":** A switch on the player token (DM), e.g. for truesight or a torch.
- **Sliders for light sources:** Set bright and dim with a slider too; the circles on the map follow right away.

### Improved
- **Reset movement** in combat puts your token back where your turn began.

### Fixed
- On phones your name shows in the top bar again, and on small screens everything still fits.
- The book in the combat bar reliably opens "In combat" on phones too. Character sheet windows move back on screen when you rotate or shrink the screen.

### Changed
- Ambient light, light kinds like candle and torch, and carrying light on a token are gone. You now place light sources directly on the map instead of in the map editor.

## 1.89.0 – 2026-12-20

### New
- **Darkvision:** Comes from the character sheet (D&D: elves, dwarves and others after the template update) and the DM can override it per token.
- **Peeking:** When your token stands at a window or a low wall, an eye appears. One click shows what you see from there until you move the token. The DM decides in the editor where this works.
- **Wall heights count:** You can look over low walls and obstacles, the ground right behind them stays hidden. Large and flying tokens see more.
- **Take players along (DM):** One click brings everyone who has a map open to your map right away. The button replaces "Show to everyone".
- **Where is the DM?** If you open the maps and the DM is on another one, you are asked whether you want to go there too. The same applies when there is a fight somewhere.
- **Lock a map (DM):** A switch on the map takes it out of the players' sight. They see it in the list with a lock. Whoever is on it waits and returns automatically once it is unlocked.
- **Player view (DM):** A separate browser tab shows live what your group sees on the map, for viewing only.

### Improved
- **Rolling initiative:** The prompt only appears while you have the maps open.

## 1.87.0 – 2026-12-18

### New
- **Map list with folders:** One button shows the open map and unfolds all maps: one folder per questboard and one for maps without a questboard, plus a search. Closed folders also show who is there right now. There is no longer a maximum number of maps.
- **Line width as a slider:** When drawing on maps you set the thickness freely and see a sample right away.
- **Maps in their original size:** New maps are no longer shrunk. You can zoom in much further and read even small labels, and so can players under fog of war. Older maps need to be uploaded once more to get the full sharpness.
- **Statistics for DMs:** In the menu at your name you can see how much storage your campaigns use: in total, by type (maps, sounds, images) and per campaign, plus every single map and the largest files. The page looks like the tavern on the start page, light or dark.

### Improved
- **Smoother exploring:** While you drag your token, the fog clears much more often and fades softly instead of jumping. Short connection hiccups no longer interrupt the sight.
- **Faster exploring:** When a token uncovers new places, they appear much faster, even on very large maps. Only what you are looking at is loaded.
- **Symbols on the map match the token size:** Doors, speakers, the view arrow and the small pictures on selected tokens now grow and shrink with the tokens instead of covering them.
- **Character name instead of username:** If you have a character name in the campaign, only that name is shown.
- **Workbench:** "Almost" only shows recipes where at least half of the ingredients are there and just one is missing.
- **Show whole map:** The button on the map now has a map symbol.

### Fixed
- **Setting the stamp size:** The border of the sample token now scales along and no longer covers small tokens.
- **Volume at the map table:** The label could not be read in the light design. Instead of the checkbox there is now a "Turn sound off" button.
- **Sign-in page:** The info cards adapt to the length of the text, so it no longer runs out of the box.

## 1.81.0 – 2026-12-17

### New
- **"In combat" on the character sheet:** A new section shows what you can do with your action, bonus action and reaction: attacks with your equipped weapons, your features and feats, and your spells. Roll attack and damage with one click; spells you have not prepared are folded away below. "Anyone can do this" lists what is open to everyone, such as Dodge or Hide.
- **Open the page during combat:** The book symbol in the bar below the map opens "In combat" as its own window. You can move and resize it; a second click closes it.
- **Roll for your spells:** In the spell list and under "In combat", range, casting time and duration are shown right at the spell. If it needs an attack, roll "Hit" and then "Damage"; for a saving throw you see what the target has to roll. The first roll uses up the spell slot; on the right you pick the level beforehand, or "no slot". The more room there is, the more details you see.
- **Who reveals the map?** As DM you choose under "Fog" with one click: no fog, you reveal the map with the brush, or the players explore with their tokens. You can switch at any time.
- **Actions cross themselves off:** When you roll a weapon attack or cast a spell in combat, the matching action is used. For everything else there is the "Use" button. The bar keeps track of several attacks per action. Use "+" to give yourself an extra action, for example from Haste; for "Action Surge" you can do it right at the feature.
- **Game templates:** In the builder you set which action a feature costs and what anyone can do.
- **Artificer as the 13th class in D&D 5e** with four subclasses (Alchemist, Armorer, Artillerist, Battle Smith), its own spell list and 16 infusions to choose from.
- **48 more subclasses** from "Tasha's Cauldron of Everything", "Xanathar's Guide to Everything" and the 2014 "Player's Handbook", such as Samurai, Arcane Archer, Grave Domain and Shadow Magic. Every class gets at least one.
- **67 more feats** from the same books and the 2024 "Player's Handbook", such as Lucky, Sharpshooter, War Caster and Crusher. Some require a certain species. You can choose them when you level up.
- **Seven more fighting styles**, including Dueling, Protection and Unarmed Fighting.
- All texts are our own short summaries in German, with distances in metres. As before, each feature says whether the sheet calculates it or you apply it yourself.
- **For existing campaigns:** The game master takes over the changes with the update in the settings under "Game template".

### Improved
- Lists and highlights in the features of a class or subclass are now displayed properly in the detail window.
- On the character sheet, the explanation of how a value is made up, for example at "Movement", now appears above the text instead of behind it.

## 1.75.0 – 2026-12-16

### New
- **Own spells (game master):** The character sheet has a new "Spells" button. Search and filter all spells, create your own, and change or delete them. They can be chosen in every campaign of the grimoire that uses the same game template.
- **Take over spells from files:** Upload a spell file or character PDFs from D&D Beyond, several at once if you like. A PDF brings all values but no descriptions. Such spells are marked "Description missing".
- **Character import with a check (game master):** Before importing you see what does not fully fit in the D&D Beyond export: class, abilities, skills, background, species, feats, spells and languages. You also see what is still to be chosen in the sheet afterwards.
- **Import without the inventory:** You decide whether items, money and equipment come from the export or the current inventory stays.
- **More spells are recognised on import:** including names such as "Melf's Acid Arrow" or "Bigby's Hand". Spells that are not in the list yet are created as own spells when you import.
- **New tool bar at the map:** All tools now sit in a narrow bar on the left. A click opens only what you need right now: figures and symbols, pen, areas, eraser, fog or sound. On phones the bar sits above the map.
- **Everything at hand during combat:** Players can keep drawing and placing areas. The game master adds monsters, players or symbols at any time and decides for each new figure whether it joins the fight or just stands there. Click a figure to take it out of the fight or off the map.
- **Symbols for monsters without a picture:** Instead of the first letter, the figure shows a matching symbol, such as a dragon head, a spider or a wolf. Your own picture in the entry still comes first, and an alias gives nothing away through the symbol either.
- **Monster package for D&D 5e (game master):** The monster collection now has "Import monster package" with 330 ready-made monsters and animals, from the wolf to the tarrasque. The texts are in German, distances in meters. Attacks, damage and saving throws are rolled with one click as usual.
- **Pick what you need:** Search by German or English name, filter by type and challenge rating, and look at the stat block first. Monsters you already have are marked and stay as they are.
- Images are not included. Tokens show a symbol until you upload an image in the entry.

### Improved
- **Logo in the top bar:** The logo now sits next to the name.
- **The import recognises more items:** "Longsword, +1" becomes a longsword with its values and keeps its name. The sheet does not add the +1 bonus. "Rations (1 day)" and "Rope, Hempen" are matched too.
- **The import recognises more species, backgrounds and subclasses,** for example "Criminal / Spy" or "School of Divination". The flying speed is taken over as well.

### Fixed
- **Spells were missing when importing from D&D Beyond.** They are now taken over. For clerics, druids and paladins these are the cantrips and the prepared spells.
- Custom items arrived twice, and used-up items (quantity 0) as one piece.
- After the import, bards counted as proficient in every skill.
- A speed of 10 meters was read as 10 feet.

## 1.71.0 – 2026-12-15

### New
- **Combat on the map:** The game master clicks "Start combat", selects the figures on the map and gives each one a side (party, foes, others). Then everyone rolls **initiative**: players roll themselves with the bonus from their character sheet, foes can be rolled right away and hidden.
- **Order and rounds (game master):** A board next to the map lists everyone with initiative, hit points and conditions. "Next turn" moves on, one step back works too, and new figures can join at any time.
- **Order for players:** Signs above the map show everyone's picture and initiative. Whoever's turn it is appears larger, a pennant marks the next round. Foes in the fog are called "Unknown", and instead of numbers you only see how badly someone is hurt. On your turn, "It's your turn!" appears together with the "End turn" button.
- **"Your turn" bar:** At the bottom of the map you see whose turn it is, how far the figure has moved this turn (for example "6 / 9 m") and whether action, bonus action and reaction are still free. The app measures the distance by itself when the figure is moved during its turn (the map needs a scale for that); tick off actions with a click. A reaction can also be used on the turns of others. On your next turn everything is free again. The game template defines which actions there are.
- **Conditions at a glance:** If a figure is poisoned, prone or stunned during a fight, it wears a small round symbol on its edge. The same symbol appears in the turn order. Point at it with the mouse or click the figure to see the name.
- **Menu at the figure (game master):** Click a figure during combat for damage and healing, conditions, hiding, side, size, changing initiative or taking it out of the fight. Damage to players goes straight to their character sheet.
- **Monster collection (game master):** Monsters with picture, size, hit points, attacks and your own notes, visible only to the game master and usable in every campaign with the same grimoire. Open it from the bestiary or next to the map. Existing bestiary entries can be copied into it.
- **Paste stat blocks:** Copy a D&D 5e stat block and paste it; the app sorts in hit points, abilities, actions and everything else (2014 and 2024 editions, English and German, several at once too). Afterwards you roll attacks, damage and saving throws with one click, hidden if you like.
- **Monster tokens:** The game master drags monsters from the collection beside the map straight onto it, as often as needed. In combat a click opens the stat block in a window, and hit points can be fixed or rolled. Sizes from tiny to gargantuan also work for player tokens.
- **What players see of monsters:** only picture and name, or an alias such as "Hooded figure" if you like. "Make known to the players" adds a monster to the bestiary, without its values.
- **Quick figure:** For guards or wolves on the fly, a name and hit points are enough.
- **Notice while a fight is on:** If you are elsewhere in the campaign, a button at the bottom takes you to the map.

## 1.67.5 – 2026-12-14

### New
- **Doors on the map:** Doors from the map editor now appear on the map (before, only in the editor). Players open and close a door by clicking its icon when their token is at most 3 m away; locked doors stay shut. The game master opens, closes and locks any door and can make it a **secret door** that players don't see. Closed doors block automatic sight, open ones don't.
- **Select several markers:** Shift- or Ctrl-click adds tokens and markers to the selection; the new "Select several" tool (or Shift + drag) draws a frame. Drag one of them and all move along. Esc clears the selection; markers you placed can be deleted together.
- **Sight range on the token (game master):** Click a player token to see its current sight range and where it comes from. You can override it temporarily (e.g. mist, darkness) and reset it with one click.
- **Measuring tape for everyone:** With the ruler tool you drag a distance and see its length (and the number of squares if the map has a grid). Only you see the measurement.
- **Edit areas:** In move mode, click a painted area to select it, drag it elsewhere, delete it or **lock** it so nobody moves or erases it by accident. The game master and whoever painted it can lock it.
- **Automatic sight on maps (the game master turns it on in the fog section):** Player tokens reveal what they see – a cone in their view direction and a smaller circle around them. Walls from the map editor and closed doors block the view, windows and low walls do not. After moving, a token looks in its direction of travel; when selected, it can be turned with the small handle. What everyone sees together, everyone sees. The game master can **separate** single players – they then only see their own sight – and show the sight areas. The sight range comes from the character sheet (D&D: "Sight range", default 18 m).
- **Explored, visible, locked:** What was seen once stays **explored**: the map is visible there, markers are not. The game master paints with four brushes: **Visible** (players see everything), **Explored**, **Fog** and **Locked** (stays fog even when a token looks at it).
- **Draw areas:** Cone, circle, triangle and line in your color, dashed and semi-transparent – for spells and areas of effect. While dragging you see length and width (if the map has a scale); for the line you set the width.
- **Who selected what:** When someone selects or drags a marker or token, their small picture appears at its top right.
- **Soundboard and sounds on the map (game master):** With "Soundboard" on the map table you upload your own sounds (MP3, OGG, WAV, M4A, FLAC, up to 10 MB each) and play them for everyone, once or looped. Drag a sound onto the map and it becomes a **sound source**: a speaker icon you switch on and off, move and label, with adjustable reach and volume. Players see running sources with **sound waves** spreading out to their reach and hear them louder the closer their token is. "Stop all" ends everything at once.
- **Volume for everyone:** While a sound plays, a speaker button appears (at the top of the map table, otherwise at the bottom next to the dice). Set your volume or mute there. If the browser blocks sound, it says "Enable sound" – one click is enough.
- **Map editor (game master):** After uploading a map, the map editor can open right away; later you find it under "…" → "Map editor". Set the **scale** (drag along a known distance and enter its length, in meters or feet), show a **grid** (square size, shift, color, opacity; players see it too) and draw **walls, low walls, doors and windows**: as a polyline, curve or whole room, with a magnet on wall ends, 15° steps with Shift and snapping to the grid. Doors and windows drawn onto a wall cut it to fit. Doors can be open, closed, locked or secret, walls get a height. "Stamps and tokens = one square" fits the stamp size to the grid. Players do not see the walls – they are the basis for sight and movement on battle maps, coming next.
- **Tours for map and map editor:** The first time you open them, a short tour explains the map and the map editor; start it again any time with "?" (on the map table and at the top of the editor). Optional parts such as grid, walls, drawing, fog and soundboard are marked **"Optional"**, the scale **"Recommended"** – in the editor itself too.

### Improved
- **Game master drags tokens:** While the game master drags a token, its sight does not follow – only when it is dropped. Dropped into the fog, the token loses its sight cone; dropped on explored or visible ground, it sees from the new spot.
- **Show sight:** shows the new sight right after dropping instead of the previous one.
- **Doors:** Players can now open and close doors from up to 3 m away.
- **Dragged too fast:** If a token was dragged too fast, its sight stays put for the rest of that drag. Drop it outside the visible area and it reveals nothing there – the sight only follows once you drag it again at a normal pace.
- **Open doors:** now show only their icon, without the line.
- **Sight while dragging:** When you drag a player token, its automatic sight follows before you let go. Drag very fast and only the token moves – the sight catches up once you slow down or let go, so nothing can be revealed by sweeping across the map.
- **Shorter tool names:** The selection tool is now just called “Select”; the explanations appear when you hover.
- **Dragging live for everyone:** Everyone now sees tokens and markers being dragged, also on maps with fog.
- **Moving tokens:** All players can move player tokens on the map. The game master releases other markers one by one ("Players may move it"). Placing, changing and removing stays with the game master or whoever placed the marker.
- **Sound sources:** The reach changes immediately while you drag the slider, for everyone. One-time sounds stop by themselves when they end; if you switch off loop, the current pass still plays to the end. For players, the icon and sound waves lie under the fog – the waves come out of the fog.

### Fixed
- **Doors for players:** With a token right in front of a closed door, the map reported “Door not found” because the door lay exactly on the edge of the sight. A door now counts as seen as soon as it is visible from one side.
- **Fog in narrow corridors:** On large maps, revealed areas often still looked hazy for players and narrow corridors stayed fogged. Now everything revealed is clear; the soft edge lies over the covered area.

## 1.59.0 – 2026-12-13

### New
- **Import characters from D&D Beyond (game master):** The character tab has an "Import" button. Choose the source (for now the D&D Beyond PDF export), the player and the file, and preview what will be taken over: class, level, scores, features, feats, spells, inventory and money, plus notes on what does not fit exactly (e.g. homebrew species). If D&D Beyond calculates a value differently from the app, the difference becomes a visible "D&D Beyond" bonus. Note: the import completely replaces the player's character, including advancement history and main inventory; group inventories stay.
- **Meters or feet when importing:** When importing from D&D Beyond you choose whether lengths in the export are in feet or meters; "Detect automatically" shows what was detected. The speed in the preview updates right away.
- **Spells that fit your class:** When adding spells you now only see spells of your class – or those granted by your subclass, species or feats (e.g. Magic Initiate: cantrips and level 1 of the chosen list). A fighter without spell access gets a hint instead of the list. The game master can show all spells if needed.
- **Undo last advancement:** After an advancement, the progress block of your sheet offers “Undo advancement to …”. The sheet returns to the state before; XP and starting equipment you already took stay. If you advance again, the same rolled values apply. If the sheet was changed since the advancement, the confirmation tells you.
- **Expandable features:** Features and feats on the sheet expand in place (description, effect, choices) instead of opening a window. “Expand all” / “Collapse all” switches all of them at once and remembers your choice.
- **Features & feats that count:** All feats, fighting styles, Eldritch Invocations, Metamagic options and weapon masteries from the D&D core rules (SRD 5.2.1) are now in the app with descriptions. Where your class, species or background asks for a choice (fighting style, expertise, origin feat …), you pick from a list – and the effect goes straight into your values, e.g. “Alert” on initiative or “Defense” on Armor Class. Every feature shows whether the app **calculates** it, **partly calculates** it, or whether you **apply it yourself** (such as situational advantage). Click a feature on the sheet to expand its details.
- **Choices at a glance:** The “Choices” button in the “Features & feats” block shows what is still open, with the number as a hint. The DM can also grant feats freely there, e.g. as a reward.
- **Advancement with feat choice:** Instead of ability points you pick a feat from the list; feats whose prerequisites you don't meet are greyed out. What has to be chosen at the new level (e.g. the Paladin's fighting style at level 2) is highlighted and required; older open choices can be made later.
- **Template builder:** In the “Catalogs” step you create your own selection catalogs (e.g. feats) with categories, prerequisite, “can be chosen more than once” and the effect. On every feature you set whether the character chooses something or receives fixed entries.
- **Body size:** Every species now has a size from tiny to gargantuan. The character sheet shows it next to the picture; if a species allows several sizes (e.g. human: medium or small), you pick one while editing. Without a species, "Medium" applies. In the template builder's "Catalogs" step you choose which catalog the size comes from and set the sizes per entry there.
- **Flying and swimming:** If your character can fly or swim, e.g. a dragonborn from level 5 with Draconic Flight, the sheet shows a "Fly" or "Swim" switch with the speed. One click turns it on and off, even without editing the sheet. Characters who can't don't see a switch. Later the map will use the size for vision and space. For existing campaigns after updating the game template.

## 1.53.1 – 2026-12-12

### New
- **Live updates:** Whatever others change in the campaign now shows up for you right away, without reloading: notes, bestiary, quest boards, inventories, character sheets, rolls, the log, maps with markers, drawings and fog, time of day and weather. A small dot at the top left of your profile picture shows the connection (at the map table top right, next to light/dark): green = connected, yellow = connecting, red = disconnected; hover over it to see the session ID – everyone connected together shares the same one. If it drops, the page reconnects on its own and catches up on what you missed. If you are removed from a campaign, you are taken straight to the start page.
- **Who is here right now?** The top bar and the map table show the pictures of everyone currently in the campaign. Hover over one to see which map they are on; the game master also sees which tab or sheet. The pictures at the maps update right away too, and whoever closes the campaign disappears at once.
- **Markers glide along:** When someone drags a marker or player token across the map, you see it move while it is being dragged, not only when it is dropped.
- **Everyone rolls at once:** When several people roll at the same time, all rolls tumble together instead of one after another. Dice from different rolls do not bump into each other; each roll rolls on its own. In the dice window the other rolls are listed small in the top left.
- **Your own dice color:** In your profile you pick the color of your dice for each campaign with a color picker. Everyone sees your dice, your dot in the dice log and your player token on the map in that color. The arrow next to it switches back to the automatic color.
- **Fog clears while painting:** When the game master reveals or covers the fog of war, players see it while it is being painted, not only after the mouse button is released.
- **No more overwriting on the character sheet:** If two people edit the same sheet at the same time, their changes are merged. If both changed the same field, a window asks which value should apply.
- **Map table loads faster:** The map appears first; the table, 3D dice and the rest load afterwards.
- **Books at the map table:** Next to the table stand two side tables, each with a book: the blue one for notes & books, the green one for NPCs & monsters. A click opens a movable window with search; click an entry to see its picture and text. Whatever the game master hides in the campaign is not on the table either.
- **New game template "Basic Roleplaying (BRP)":** percentile system with seven characteristics, d100 skills (critical and special success, fumble), hit and power points and an experience phase where successful improvements add +1d6.

## 1.46.0 – 2026-12-10

### New
- **Level up with everything that is new:** When you level up, the window now lists every feature you gain at the new level, with its description. If a choice is due, such as your subclass at level 3, you make it right there. For an ability score improvement you decide whether to raise scores or take a feat instead (with suggestions). Fighters and rogues now get their extra improvements as well. Existing campaigns get this after the game template is updated.
- **Four more subclasses and a wild magic table:** D&D now also has the College of Swords (bard), Circle of Spores (druid), Hexblade (warlock) and Monster Slayer (ranger), each with its features per level. Wild magic sorcerers find their own table of 20 effects to roll on in their subclass description. Existing campaigns get this once the DM updates the game template.
- **Character sheet at the map table:** The sheet on the table now opens your real character sheet in a narrow window, one section at a time, such as abilities, skills or languages. Use the arrows to page through, click a value to roll. The small button at the top right turns the section into its own narrow window whose height follows its content. All windows can be resized at their corners; if the content is taller than the window, you scroll inside it. Double-clicking the title bar fits the height to the content again. Use − and + in the slim title bar (or Ctrl + mouse wheel) to zoom each window's content separately. Your browser remembers which windows are open and where. DMs pick whose sheet they see in the window.
- **A design for every class:** Besides tavern, barbarian, ranger and cleric there are now bard, druid, warlock, fighter, wizard, monk, paladin, rogue and sorcerer, each with its own colour, banner and furnishings. Pick it at the top right under "Design".
- **All subclasses and lineages:** Every D&D class now has four subclasses with their features per level. Also new: the Aasimar species and the "Lineage" field: dragon type, drow, high elf or wood elf, forest or rock gnome, the goliath's giant ancestry and the tiefling's legacy. Resistances and speed are filled in automatically.
- **Classes, species and backgrounds to choose from:** In D&D campaigns you now pick class, subclass, species and background from a list. There are all 12 classes with one subclass each, 9 species and 4 backgrounds. Subclasses always match the chosen class. The values take effect on the sheet right away: saving throws, skills, speed, armour class, resistances. Features appear automatically once your level is high enough. Your own entries still work.
- **Details with one click:** Clicking class, species or background on the sheet shows the description and all features, each with the level from which it applies.
- **Starting equipment:** One button puts the starting equipment of your class and background into your inventory, once each. If the grimoire has an item with the same name, that one is used.
- **Pendragon:** Culture and religion (in the 1988 edition also your class) are now chosen from a list. There are no species there.
- **For DMs: catalogs in the template builder:** A new step "Catalogs" defines which classes, species, cultures and so on exist, with description, symbol, bonuses, features per level and starting equipment. If a system does not use something, such as species, just switch it off.
- **For DMs: custom symbols:** Entries and sheet blocks get a symbol of your choice, from more than 2000 symbols, the class medallions or your own small image.

- **Custom symbols on maps:** Besides the fixed stamps there are now almost 190 fantasy symbols: castles, dragons, caves, treasure, taverns and much more. Search by name or browse the categories, pick a colour, and the symbol lands on the map as a round seal. Recently used symbols come first. The DM can allow custom symbols for players just like the other stamps.
- **Character sheet as a miniature:** The sheet on the map table now shows your character picture, your name and two values, such as level and hit points. It is sealed with red wax: one click breaks the seal and opens the window. Close it and it gets sealed again.
- **Class medallions:** In D&D campaigns the character sheet now shows a painted medallion of your class, from barbarian to wizard: next to the class and on the banner below your picture, in the colour of your design, plus small on the miniature on the map table. Existing campaigns get it as soon as the DM updates the game template.

### Improved
- **New logo:** Tavern Keeper has its own logo and a new icon in the browser tab, also on the home screen of iPhone and iPad.
- **Design for everyone at the top of the campaign:** The design picker now sits next to date and weather, for game masters and players, even if the character sheet is hidden. All designs have new, matching preview images.
- **No empty flag any more:** Without a class that has a symbol, no flag hangs below the character portrait.
- **New picture frame on the character sheet:** Your character picture now sits in a painted gold frame that is the same for all designs. The picture fills the frame neatly and never sticks out.

### Safer
- **Images protected:** Right-clicking an image no longer opens the browser menu, for example on maps, grimoire entries, banners and character pictures.

### Fixed
- **Template builder:** In catalogs (classes, species, backgrounds …) you could only type one letter into an entry's name or key before the field lost focus. You can now type normally.

## 1.38.0 – 2026-12-09

### New
- **Dice log for everyone:** Players can now open the dice log on the right edge too, in the campaign and at the map table. You see everyone's public rolls and your own. "?" rolls only show a question mark.
- **Time of day at the map table:** The top bar of the map table shows time of day, weather, date and region, as far as the DM shares them in the tracker settings.
- **Character sheet on the table:** The middle sheet at the bottom of the map table is now your character sheet. A click opens a slim window you can move and resize at its corners. The content is still to come. On a phone, use the button in the top bar.

### Improved
- **Temporary password in a window (DM):** The temporary password for a player now shows up in its own window instead of further down the page.

### Fixed
- **Lift a sign-in lock (DM):** If a player signed in with a wrong password too often, "Grimoire & players" now says so. "Lift lock" lets them try again right away. A new temporary password lifts the lock as well.

## 1.37.0 – 2026-12-08

### New
- **Campaigns with a new look:** All tabs now lie on parchment in a drawn parlour, from the character sheet to the log. Switch between light and dark just like on the start page.
- **Choose your design:** Tavern, barbarian, ranger or cleric. You find it in the character tab, as the DM at the top of the campaign. It only applies to you, whatever class your character has.
- **Notice board:** Quests now hang on a board with a roof and a town sign.
- **Tidier maps (Dungeon Master):** Edit, stamps for players and delete are now in the "…" menu of the map.
- **The map lies on the table:** Open a map in its own tab and it lies on your tavern table. Zoom out until you see the whole table, or much closer in than before. Light or dark like the start page, and the tools can be hidden.
- **Dice window:** The dice now roll in their own window at the bottom right. Move it by its bar, drag the corners to make it larger or smaller. Prefer the whole screen as before? Set it for yourself in your profile or at the dice button, separately for the campaign and the map table.
- **Roll just for yourself:** At the dice button or above your sheet, choose who sees your rolls: everyone, or only you and the Dungeon Master.
- **"?" roll:** Choose "?" in the same place. Dice full of question marks roll, and only the Dungeon Master sees the result in the dice log.
- **Backpack as an equipment slot:** You can now also equip it in your active equipment. When playing by weight, it raises your carrying capacity.
- **Backpack settings (Dungeon Master):** Choose in the inventory settings whether your group can equip backpacks. What a backpack adds is set in the metadata of the recipe, for example `{ "slots": 4, "carryWeight": 15 }`.
- **Table, grid or detail grid:** For the grimoire, bestiary and notes, choose between a sortable table, small tiles and the large cards you know. Click a row or tile to open the entry. Your choice is remembered.
- **Better filters:** Search, filters and sorting sit together above the list. Pick several values at once, for example two categories, and see how many entries match.
- **Search the campaign log:** Search sessions and notes. As the Dungeon Master you also find single events and can filter by person or session, as a timeline or a list: sessions on the left, content on the right.

### Fixed
- Opening some player inventories could crash the browser.
- Session notes are no longer lost when you switch tabs right after typing.
- On phones you can now swipe the campaign tabs sideways, so all of them are reachable.

## 1.31.0 – 2026-12-07

### New
- **Invite by link (Dungeon Masters):** Instead of typing usernames, you send your group a link. You decide how many days it is valid and can deactivate it at any time. Find it in the "…" menu at the table and in the campaign settings.
- **Join a campaign:** Open the link, sign in or create an account, and you have a seat at the table.
- **Remove players (Dungeon Masters):** In the campaign settings under "Grimoire & Players". Character and inventory are kept in case they return.
- **Items of former players (Dungeon Masters):** If a removed player still has something in their inventory, you find them in the "Character" tab in the selection under "Former players" and can hand their items to others.
- **Players on the map (Dungeon Masters):** Your players' pictures are now listed below the stamps. Drag them onto the map and move them around as you like. A player can have several tokens, for example for companions.
- **Fog of war (Dungeon Masters):** Cover a map with fog and wipe away what your group has already discovered. For players it drifts slowly across the map and also hides player tokens and your markers. Set its colour, direction and edge under "Appearance".
- **Map in its own tab:** "Open in new tab" shows the map in the whole window, with stamps, drawing and dice. Handy for a second screen.
- **Stamps that fit (Dungeon Masters):** When you upload or edit a map, a player token lies on the preview. Pull it to the right size, for example one square of the grid. Stamps then grow as you zoom in.
- **Dice log (Dungeon Masters):** Open and close the last 50 rolls of your group at the right edge, next to the map as well.
- **Nicer bestiary and notes:** Descriptions now have the same editor as the campaign log, with formatting, callout boxes and references to players, items, creatures and quests.
- **Delete your account:** At the very bottom of your profile. You confirm it with your password. Your character and items stay with your group, but without your username.
- **The home page is now a tavern:** The innkeeper greets you, and every campaign is a table with your group sitting around it. Each player has a fixed figure. Large groups get a long table.
- **Light or dark:** The home page and the template builder follow your device. Click the sun or moon in the top bar to switch.
- **Library (Dungeon Masters):** Grimoires are books on a shelf, and the one you pick lies open below. You choose the colour, symbol and text of the cover.
- **Item packages (Dungeon Masters):** When importing, you pick the packages as scrolls.
- **Workshop (Dungeon Masters):** Game templates hang on the wall as sheets, and the built-in ones carry a seal. The template builder now looks like a workshop, too.
- **Welcome to the tavern:** A small tavern with lit windows now stands next to the camp. When you sign in, the door opens and you step inside.

### Improved
- The name of the campaign is now above the table.
- Fog of war: the Dungeon Master sees a clear line where the fog ends.
- You can zoom into maps twice as far as before.
- If a campaign is missing your character name, the yellow exclamation mark now also shows in the menu and in your profile, right where you enter it.
- Copying and deleting a campaign is now in the "…" menu at the table.
- The light when you enter the tavern is darker and no longer dazzling.
- Unsaved changes in the campaign settings are no longer lost when you briefly switch tabs.
- **Sections for players (Dungeon Masters):** Sub-tabs can now be hidden one by one: sheet, inventory, workbench, questboards and maps. If "Character" was hidden before, only the sheet is hidden now.

### Safer
- Nobody can add you to a campaign without your consent any more.

### Fixed
- Your own dice now always start rolling right away, not sometimes a few seconds late.
- A wrong current password in your profile no longer signs you out, you just see the message.
- On maps with their own stamp size, labels now grow and shrink as well.
- Markers you move on a map no longer jump back to their old place for a moment.
- Recipes with quantities like "1/2" or "Some" can be saved again. The workbench now counts them: whole pieces are used up, so two potions with "1/2" herb each need one herb. "Some" counts as one piece.
- If no carrying capacity is set, the inventory slots of the campaign apply again, and the inventory shows the slots in use.
- Groups of nine or more (including the Dungeon Master) now sit at the long table.
- Player pictures at the tables now sit right behind the figures.
- If you have no campaign yet, you find an abandoned table, cobwebs included.

## 1.21.0 – 2026-12-06

### New
- **Below the ground:** Scroll down on the sign-in page, there is treasure to be found. Below it, and at the end of every page, you now find the links to the legal notice and privacy policy.
- Fonts now come from our own server instead of Google.
- **More to discover on the sign-in page:** Symbols next to the characters show where there is something to see. Point at or tap them for a small preview. And there are now two small d20s next to the wolf.
- **New sign-in page:** An adventuring party has set up camp at dawn. They forge, draw, dig through the backpack and gear up. Move your mouse over the characters to see what they stand for.
- You also see the camp when you sign up or reset your password.

### Improved
- **Sign-up:** A question mark next to the role explains why players and Dungeon Masters need separate accounts.

## 1.16.0 – 2026-12-02

### New
- **Rolls everyone can see:** Dice now roll right across the screen – for everyone who has the campaign open. Several rolls play one after another. Below the dice you see who rolled what, with the result.
- **Dice button** at the bottom left: tap dice (d4 to d100) or type freely, e.g. "2d6+3" or "4d6kh3". The DM can roll hidden – then only the DM sees the roll.
- Rolls from the character sheet and the equipment also appear on the screen.
- **"Recent rolls" show the math:** e.g. "7 (1d12) + 6 (1d10) = 13" or "19 (2d20kh1: 19+11) + 5 = 24" – dropped dice (advantage/disadvantage) are struck through.
- **3D dice** in your player color: they tumble across the screen with real physics, everyone sees the same roll – and the server's result always ends up on top.
- **Draw on maps:** Above the map you now find tools: **Draw** (freehand, seven colors, three line widths), **Eraser** (wipes away whole lines) and **Move map**. Everyone in the campaign sees the drawings, and everyone may draw and erase.
- **Undo** takes back your last line. The DM can clear all drawings of a map at once.
- You can still zoom with two fingers while drawing.
- **Tidier navigation:** Questboards and maps now share one tab, **"Quests & Maps"** (with sub-tabs).
- **Sections for players:** In the campaign settings under "Sections for players" the DM chooses which tabs each player sees – for everyone at once or for single players. The DM always sees all tabs; a crossed-out eye shows which tabs are hidden.

## 1.13.1 – 2026-12-01

### New
- **Connect maps and questboards:** The DM links a map to one or more questboards (when adding/editing the map or directly on the board via "Link maps"). A board can be on several maps.
- Below a linked map you find the **quests of its boards**. Drag a quest onto the map to mark where it takes place – the marker then links to the quest. Marked quests jump to their marker with a click.
- **Log:** Changes to maps and markers appear in the campaign log (not for hidden maps and "DM only" markers).
- **From the board to the map:** The questboard lists its linked maps, and a notice shows "Show on map" when the quest is marked. The other way round, a quest marker opens the notice on the questboard.
- **Maps:** New "Map" tab in the campaign. The DM uploads as many maps as needed (e.g. world map, city map) and everyone chooses which one to look at. Zoom with the mouse wheel, two fingers or the buttons, drag to move.
- **Show to everyone:** The DM can highlight a map for everyone – whoever has the tab open jumps there. Maps can also be hidden from players for now.
- **Stamps:** Mark places by dragging a stamp (flag, city, castle, camp, danger, battle, treasure, mystery, cave, ship, tower, important) onto the map. Every marker has a text, a color and optionally a link to a questboard, quest, item, creature, document or player. Markers can be moved.
- **Who is where?** Every map shows who is looking at it right now.
- The DM decides which stamps players may place (flag and mystery to start with). Players only change their own markers; the DM can make markers visible to themselves only.

### Fixed
- DM view in the character tab: after switching to another player the inventory sometimes stayed empty.

## 1.11.0 – 2026-11-30

### New
- **Magic items:** All 278 magic items of SRD 5.2 in German as their own package, with rarity (common to artifact) and value. Where it is unambiguous they work right on the sheet (e.g. Cloak of Protection, Belt of Giant Strength, armor and shield +1 to +3).
- **Choose items:** Every item in the preview has a checkbox. Unchecked items are not imported. Items with the same name as an existing one start unchecked, items already imported are locked.
- **Map categories:** When importing, choose for every category of the package whether it is created or maps to an existing one (e.g. "Ammunition" becomes "Arrows").
- **Import items:** In grimoire management every grimoire has an import button. Choose a prepared package – **weapons**, **armor & shields**, **adventuring gear** and **tools** for D&D 5e (SRD 5.2, in German, weight in kg) – or upload your own JSON file. Beforehand you see how many items there are, in which categories, and a list. Map rarities to existing ones or create them. Items that already exist are skipped.
- Weapons and armor come with their **system values**: attack and damage are rolled right on the sheet, armor and shields set the AC.
- **Carrying capacity:** The game template decides whether inventories are limited by **slots** or by **weight**. D&D 5e now uses weight: in the campaign settings you set a default carrying capacity and, if needed, one per player. Anything beyond it is "too heavy" (counts as temporary) but stays in place and can be dropped or passed on. The status bar shows the carried weight. Existing campaigns switch only after updating the game template.
- **Game template in the campaign settings:** switching templates, updates, advancement approval and item exceptions are now in the new "Game template" tab of the campaign settings instead of the character tab.
- **Character tab:** New "Character" tab in every campaign with **sheet**, **inventory** and **workbench** in one place (the former "Inventories" tab is now part of it). The last part you opened is remembered. As DM you choose a player or the group inventories at the top – the choice applies to sheet and inventory.
- **Character sheet:** New "Character" tab in every campaign. The sheet comes from the campaign's **game template** – existing campaigns use D&D 5e.
  - Clicking a value, skill or trait **rolls** (on the server, with advantage/disadvantage and target number). The whole group sees the latest rolls, the DM can roll hidden.
  - Hit points, spell slots and hit dice right on the sheet, **rests** with one click.
  - **Equipment:** equip items from your inventory; armor, shields and rings change the values automatically. Hover an underlined value to see how it is made up. For everything else there are **other bonuses**.
  - Add **spells** from the template's spell list and mark them as prepared. The D&D template contains all 339 SRD 5.2 spells (in German, distances in meters).
  - Additional template **"Pendragon (German edition 1988)"** following the layout of the German 1988 character sheet.
  - **Progression:** the DM awards XP or milestones; once the threshold is reached, **advancement** guides you through every step (roll or take the average for hit points, ability points …). The DM can require approval. For Pendragon: experience checks and the **winter phase**.
- **Game templates** (for DMs, new tab on the start page): build your own systems step by step – values, formulas, checks, lists, resources, equipment slots, progression, advancement and sheet layout – with a test character, preview and validation. Export and import as JSON. Built in: D&D 5e, Pendragon and an empty template.
- **System values in the grimoire:** in the recipe dialog you set per template which slot an item belongs to, what it changes and which actions (e.g. attack) it has. Campaigns can add exceptions.
- When creating a campaign you choose its game template; the DM applies template updates with one click.
- **Quiver:** name and number of slots come from the game template. In the campaign settings you only choose the allowed categories and, if needed, a different number per player.
- New **tours** for the character sheet and the template builder.

### Fixed
- **Create campaign:** If the grimoire or description is missing, the hint now appears right in the form. **Add grimoire:** If the data source is invalid or unreachable, the message appears in the dialog instead of nothing.

## 1.9.2 – 2026-11-29

### New
- **Quiver (ammunition):** arrows and other ammunition get their own slots below the inventory and no longer count towards the inventory size. One item per slot, any amount.
- Put them in by **drag & drop** or via the context menu (**“Put in Quiver”**); take them out the same way or with **“Back to inventory”**.
- In the campaign settings (inventory) the DM chooses the name of the area, which categories fit and how many slots each player has. With 0 the area is hidden.
- Equipment slots are still in progress (“Coming soon”).
- **References in the campaign log:** items, creatures/NPCs, documents and quests are highlighted. Click one to open its details, no matter which tab you are on. Player names are highlighted.
- **References in session notes:** the DM inserts an entry with the **“Reference”** button in the toolbar (filter by kind, search by name). **“Preview”** shows the note the way players see it.
- If you do not know an entry (missing permission), you only see its name, **highlighted in red**. Deleted entries appear as plain text.
- Applies to new entries; older logs and notes stay as they are.
- **Workbench with group inventories:** If you are missing an ingredient but it is in a group inventory, you can still craft. Your own inventory is always used first; only the missing rest comes from the group inventory.
- You can see it in advance: recipes that need ingredients from a group inventory show a group icon in the list, and each ingredient shows how much comes from which inventory.
- When crafting, you choose which group inventory the missing ingredients are taken from.

### Fixed
- **Inventory size per player** (campaign settings → Grimoire & Players → expand a player, only with limited inventory) is now saved and applied. Empty = the campaign's default size.
- **Inventory drag & drop:** an item now lands on the slot under the mouse pointer or finger. Before, depending on the window size, you had to aim slightly above and to the left.
- Session notes: the **“Insert reference”** button now sits clearly above the editor (it was cut off at the edge).
- Toolbar tooltips and menus are no longer hidden.
- **Admonitions** (info, tip, warning …), **images** and **tables** in the editor work again; players see admonitions as coloured boxes.

## 1.3.0 – 2026-11-17

### New
- **Forgot your password?** When you sign up, you choose how to get back into your account: **via your DM** (no email – they create a one-time password for you) or **via email** (you reset your password yourself with a link). You can change this any time in your profile.
- **For DMs:** in the campaign settings (tab "Grimoire & Players") you can create one-time passwords for your players. After signing in with one, they choose a new password right away.
- DMs now need an email address so they can reset their password themselves.

### Safer
- After several wrong passwords, signing in is slowed down for a while. Groups playing on the same Wi-Fi are not locked out by this.
- After a password change, all other signed-in devices are signed out.

## 1.2.0 – 2026-11-15

### New
- **Workbench:** crafting redesigned. All recipes on the left, sorted by whether you can craft them (filters "Craftable", "Almost", "All"), ingredients as slots with your stock on the right. Craft several at once; if an ingredient is missing that you can craft yourself, "Craft first" takes you there.
- **Quest board:** one board per town as tabs, notices as parchment with a seal (type) and a stamp (status). Click a notice to open it – accept, complete, give back, edit and delete now also work on phones.
- **My quests:** your accepted quests across all boards, and each notice shows who accepted it.
- **Guided tours:** the start page, campaigns and the inventory explain themselves on your first visit. Use the **?** in the top bar to restart the tour of the current page at any time.
- **What's new?** This window shows what changed since your last visit. A dot on the icon means there is something new.
- **For sale:** items can be marked as for sale (green frame and price tag in the inventory).
- **Character image per campaign:** set it in your profile; shown on campaign cards, in the top bar, in the inventory and in the campaign log.
- **Player permissions (DM):** exceptions for single recipes, e.g. relics hidden but one specific relic partially visible.
- Players with **"Edit tracking"** can advance time, weather and region; with **"Edit bestiary"** they can also edit entries of others.

### Improved
- Images load much faster (small previews in the inventory, crafting and on cards).
- The campaign log shows character names instead of usernames.
- Food and keys share one slot each in the inventory.

### Fixed
- Accepted quests could not be marked as done.
- Permissions in the settings dialog could not be saved.
- Group inventories did not show items on high slots.
- Edited grimoire items accidentally became free items.
