<!--
  User changelog ("What's new?" in the top bar). Newest version first.
  Format per version: "## <version> – <date>", followed by Markdown.
  Keep the same versions as de.md.
-->

## 1.8.1 – 2026-11-29

### Fixed
- Session notes: the **“Insert reference”** button now sits clearly above the editor (it was cut off at the edge).
- Toolbar tooltips and menus are no longer hidden.
- **Admonitions** (info, tip, warning …), **images** and **tables** in the editor work again; players see admonitions as coloured boxes.

## 1.8.0 – 2026-11-29

### New
- **References in the campaign log:** items, creatures/NPCs, documents and quests are highlighted. Click one to open its details, no matter which tab you are on. Player names are highlighted.
- **References in session notes:** the DM inserts an entry with the **“Reference”** button in the toolbar (filter by kind, search by name). **“Preview”** shows the note the way players see it.
- If you do not know an entry (missing permission), you only see its name, **highlighted in red**. Deleted entries appear as plain text.
- Applies to new entries; older logs and notes stay as they are.

## 1.5.0 – 2026-11-29

### New
- **Workbench with group inventories:** If you are missing an ingredient but it is in a group inventory, you can still craft. Your own inventory is always used first; only the missing rest comes from the group inventory.
- You can see it in advance: recipes that need ingredients from a group inventory show a group icon in the list, and each ingredient shows how much comes from which inventory.
- When crafting, you choose which group inventory the missing ingredients are taken from.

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

### Fixed
- Accepted quests could not be marked as done.

## 1.1.0 – 2026-11-15

### New
- **Guided tours:** the start page, campaigns and the inventory explain themselves on your first visit. Use the **?** in the top bar to restart the tour of the current page at any time.
- **What's new?** This window shows what changed since your last visit. A dot on the icon means there is something new.

## 1.0.0 – 2026-11-15

### New
- **For sale:** items can be marked as for sale (green frame and price tag in the inventory).
- **Character image per campaign:** set it in your profile; shown on campaign cards, in the top bar, in the inventory and in the campaign log.
- **Player permissions (DM):** exceptions for single recipes, e.g. relics hidden but one specific relic partially visible.
- Players with **"Edit tracking"** can advance time, weather and region; with **"Edit bestiary"** they can also edit entries of others.

### Improved
- Images load much faster (small previews in the inventory, crafting and on cards).
- The campaign log shows character names instead of usernames.
- Food and keys share one slot each in the inventory.

### Fixed
- Permissions in the settings dialog could not be saved.
- Group inventories did not show items on high slots.
- Edited grimoire items accidentally became free items.
