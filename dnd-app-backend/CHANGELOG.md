# Backend-Changelog (für das Frontend)

Dieses Changelog beschreibt Änderungen am Backend, die das **Frontend** betreffen: Endpunkte, Rechte,
Antwort- und Fehlerformate, neues Verhalten. Reine Interna stehen nur, wenn sie sichtbare Folgen haben.

- Neueste Version oben. Versionsnummer = `version` aus `package.json` des Backends.
- Pro Eintrag: **Was** hat sich geändert, **Auswirkung aufs Frontend**, ggf. **Aktion nötig**.
- Kennzeichnung: 🔴 Breaking (Frontend muss angepasst werden) · 🟡 Verhalten geändert · 🟢 neu/abwärtskompatibel

---

## 3.80.0 – 2027-01-01

🟢 **Dokumente der Spieler** (Grimoire-Migration 049: `Documents`, `DocumentVersions`; vorher Grimoire-DB sichern)
- Gemeinsame Dokumente (`kind: shared`, alle Spieler schreiben gleichzeitig) und je Spieler eine private Notiz (`kind: private`, nur der Besitzer, nie der DM). Regeln in Shared (`canUseDocument`, `canManageDocument`, `canCreateDocument`).
- `GET …/documents` (DM: nur `dmVisible`), `POST …/documents` (nur Spieler, `dmVisible` Standard `true`, höchstens 200, sonst 409), `GET/PATCH/DELETE …/documents/:docId` (Ändern/Löschen nur Spieler, nur gemeinsame), `GET …/documents/private` (legt die Notiz beim ersten Aufruf an, DM 404).
- Inhalt als Yjs-Stand: `POST …/documents/:docId/sync` `{ generation, update?, stateVector?, client }` → `{ generation, update, stateVector }` (Base64). Passt `generation` nicht (Version zurückgeholt), wird nichts übernommen und die neue Generation gemeldet. `POST …/awareness` (Cursor, 204).
- Live: flüchtige Ereignisse `doc-update`, `doc-awareness`, `doc-reload` nur an Berechtigte; Bereich `documents` (gemeinsame Dokumente mit neuem Flag `playersOnly` in `liveBus`, wenn der DM sie nicht sehen darf).
- Versionen: nach 10 Minuten Schreiben oder 10 Minuten Ruhe nach einer Änderung, behalten werden alle Versionen der letzten 3 Tage mit Versionen (Zeitzone Europe/Berlin). `GET …/versions`, `GET …/versions/:versionId`, `POST …/versions/:versionId/restore` (sichert vorher den jetzigen Stand, erhöht `generation`, schickt `doc-reload`).
- `POST /campaigns/:id/refs/resolve` löst Verweise aus Dokumenten je Betrachter auf (wie im Protokoll).
- Beim Herunterfahren werden offene Dokumente gespeichert. Der Speicher im Prozess setzt **einen** Backend-Prozess voraus.

## 3.79.0 – 2026-12-31

🟢 **Verborgene Notizen** (Grimoire-Migration 048: `Notes.hidden`; vorher Grimoire-DB sichern)
- `POST`/`PUT …/notes[/:noteId]` nehmen `hidden` (nur DM, Spieler 403 beim Ändern). Fehlt es beim Ändern, bleibt der Wert; neue Notizen sind ohne Angabe sichtbar.
- `GET …/notes` liefert `hidden` (Boolean). Spieler bekommen verborgene Notizen nicht; `PUT`/`DELETE` darauf → 404.
- Verweise auf verborgene Notizen lösen für Spieler wie gelöschte auf; Kartenmarkierungen mit Verweis darauf fehlen für Spieler (auch in `markerCount`).
- Protokoll: Anlegen, Ändern, Verbergen und Löschen von Verborgenem nicht, Aufdecken schon („Note … revealed“). Live-Signale zu Verborgenem nur an den DM; Verbergen/Aufdecken schickt zusätzlich `maps`.

## 3.78.0 – 2026-12-31

🟡 **`POST …/creatures/:creatureId/reveal` mit Auswahl `include`**
- Neues Feld `include: { image, hitPoints, damage, description }` (Booleans). Fehlt es oder ein Punkt darin, gilt der Standard: nur `image`. `damage` = Resistenzen/Immunitäten/Verwundbarkeiten, `description` = Wertekasten als Markdown. Die Notizen des DM werden nie übernommen.
- **Aktion nötig:** Wer alles übernehmen will, muss `include` mitschicken (das Frontend ab 1.110.0 tut es aus dem Auswahlfeld). Schema `creatureRevealIncludeSchema`, Typ `CreatureRevealInclude` in Shared.

## 3.77.1 – 2026-12-31

🟡 **`POST /campaigns/:id/creatures/:creatureId/reveal` übernimmt die Werte**
- Der neue Bestiariumseintrag bekommt `hitPoints`, `resistances`/`immunities`/`vulnerabilities` (IDs aus `DamageTypes`, gelesen aus den Kopfwerten „Resistenzen“, „Immunitäten“, „Verwundbarkeiten“ bzw. englisch; Zustandsimmunitäten zählen nicht) und als `description` den Wertekasten als Markdown (Art, Kopfwerte, Attribute, Abschnitte). Die Notizen des DM werden nicht übernommen. Weicht der Name für die Spieler vom echten ab, wird der echte Name in der Beschreibung ersetzt.
- Regel in Shared: `revealedMonster`, `damageTypesIn`, `damageGroupOf`. Keine Aktion nötig.

## 3.77.0 – 2026-12-30

🟢 **Verborgene Questbretter und Aufträge** (Grimoire-Migration 047: `QuestBoards.hidden`, `Quests.hidden`; vorher Grimoire-DB sichern)
- `POST /campaigns/:id/questboards` und `POST …/questboards/:boardId/quests` nehmen `hidden` (nur DM, sonst 403). Fehlt es, ist der Eintrag sichtbar.
- Neu: `PATCH /campaigns/:id/questboards/:boardId` `{ hidden }` (nur DM) verbirgt bzw. deckt ein Brett auf und antwortet mit dem Brett samt Aufträgen.
- `PUT …/quests/:questId`: `hidden` ändert nur der DM (Spieler 403); fehlt es, bleibt der Wert.
- `GET …/questboards` liefert an jedem Brett und Auftrag `hidden` (Boolean). Spieler bekommen verborgene Bretter, deren Aufträge und verborgene Aufträge nicht; Zugriff darauf → 404.
- Karten: Für Spieler fehlen verborgene Bretter in `questBoardIds`, verborgene Aufträge in `questIds` und Markierungen mit Verweis darauf (auch in `markerCount`). Verweise auf verborgene Aufträge (Protokoll, Notizen) lösen für Spieler wie gelöschte auf.
- Protokoll: Anlegen, Ändern und Löschen von Verborgenem wird nicht protokolliert, Verbergen auch nicht. Aufdecken schon („Questboard … revealed“, „Quest … posted at questboard …“). Live-Signale zu Verborgenem gehen nur an den DM.
- **Aktion nötig:** keine (umgesetzt in Frontend 1.109.0).

## 3.76.0 – 2026-12-30

🟢 **Positive Zustände in den D&D-Vorlagen:** `dnd5e.json` und `dnd5e-2014.json` haben in der Liste `zustaende` 13 weitere Einträge (`konzentriert`, `gesegnet`, `beschleunigt`, `inspiriert`, `ausweichend`, `versteckt`, `kampfrausch`, `heldenmut`, `schild_des_glaubens`, `zuflucht`, `vergroessert`, `fliegend`, `schutz_vor_gut_und_boese`), dadurch neue Vorlagenversionen. Positiv/negativ steht nicht in der Vorlage, das entscheidet das Frontend (`condition-badges.tsx`). Kampfzustände bleiben freier Text; selbst eingetippte positive speichert das Frontend mit `+` vorn (passt ins bestehende Schema). Keine Migration, keine API-Änderung. **Aktion nötig:** bestehende Kampagnen brauchen das Vorlagen-Update.

## 3.75.1 – 2026-12-30

🟡 **Fortschritt je Art:** Eine Spur nutzt ihren Punktewert (`value`) nur bei `xp`/`thresholds` und ihren Stufenwert (`level`) nur bei `xp`/`milestone` (Shared 0.92.1 `trackValueKey`/`trackLevelKey`). Übrig gebliebene Felder nach dem Umstellen im Builder wirken nicht mehr (z. B. EP bei Meilensteinen, auch nicht mehr in `progressionControlledValues`). `trackStatus` liefert `points`/`level` nur, wenn der Wert in der Vorlage existiert.
- **Auswirkung aufs Frontend:** keine Anpassung nötig.

## 3.75.0 – 2026-12-30

🟢 **Waffenloser Schlag unter „Kann jeder“ (Wunsch des Users):** Optionen in `combat.actions[].options[]` dürfen `strikes` tragen (Shared 0.92.0 `TurnOptionStrike`: `if`, `label`, `check`, `bonus`, `damage`, `damageType`; die erste mit passender Bedingung gilt). `turnGroups` liefert je Option `strike` (`label`, `bonus`, aufgelöster `damage`, `damageType`). Neue Wurfquelle `POST /rolls` → `source: { type: 'option', action, option, part: 'attack' | 'damage' }`; der Trefferwurf hakt im Kampf wie ein Waffenangriff ab (mehrere Angriffe je Aktion, außerhalb des Zugs die Reaktion), Schaden nie. Option ohne `strikes` → 400.
- **Vorlagen:** D&D 5e (2024 und 2014): „Angriff“ = waffenloser Schlag (Mönch mit Kampfkunst-Würfel und STR/GES, 2024 Kampfstil Waffenloser Kampf 1W6/1W8, Kneipenschläger und Drachenhaut 1W4, sonst 1 + STR, Wucht). **Bestehende Kampagnen brauchen das Vorlagen-Update.**
- 🟡 **Gesperrte Angriffe:** `turnGroups` lässt Angriffe mit belegtem `requiresFree` nicht mehr weg, sondern liefert sie mit `blocked: { slots, items }` (Namen der Plätze laut Vorlage und der Items dort; Shared `actionBlockers`). Würfeln lehnt der Server weiterhin ab.
- **Auswirkung aufs Frontend:** Angriffe mit `blocked` ausgegraut anzeigen, nicht würfeln lassen (ab Frontend 1.105.0).

## 3.74.0 – 2026-12-30

🟢 **Eigene Merkmale/Aktionen am Bogen (Wunsch des Users):** `CharacterData.customFeatures` (Shared 0.91.0: `CharacterCustomFeature` mit `id`, `label`, `description`, `turn` = Aktion aus `combat.actions`, `rolls` = höchstens 4 Würfe, je `ref` (`value:<wert>` bzw. `entry:<liste>:<eintrag>`) oder `dice` (Formeln in `{…}`)). **Nur der DM** ändert sie: `PUT /characters/:username` übernimmt sie von Spielern nicht (alter Stand bleibt), bereinigt per `sanitizeCustomFeatures`. Der berechnete Bogen hat `customFeatures`, sie stehen in der Merkmalsliste (`customFeatureList`, Chip mit `custom`) und mit `turn` unter „Im Kampf“ (`ComputedTurnFeature.custom`).
- Neue Wurfquelle `POST /rolls` → `source: { type: 'custom', id, index }`; der Server löst sie aus dem gespeicherten Charakter auf (Bogenwurf mit Probe bzw. Würfel). Hakt keine Aktion ab.
- 🟢 **„Kann jeder“ mit Würfen:** `combat.actions[].options[].rolls` (Verweise wie oben) und `attacks` (`match`/`exclude` = Wörter in den Textfeldern ausgerüsteter Items, nur Hinweis). `turnGroups` liefert je Option `rolls` (`RollButton`: Quelle, Beschriftung, Bonus/Würfel) und `attacks` (passende ausgerüstete Items). `validateTemplate` warnt bei unbekannten Verweisen.
- **Vorlagen:** D&D 5e (2024): Verstecken, Suchen, Studieren, Beeinflussen, Helfen mit Fertigkeiten; D&D 5e (2014): Verstecken, Suchen (Wahrnehmung/Nachforschungen). Beide: Gelegenheitsangriff → Waffen ohne „Geschosse/Munition“, Zweite leichte Waffe → „Leicht“. **Bestehende Kampagnen brauchen das Vorlagen-Update.**
- **Auswirkung aufs Frontend:** ab Frontend 1.104.0.

## 3.73.0 – 2026-12-30

🟡 **Ausgerüstetes zählt nicht zum Inventar (Wunsch des Users):** Items mit `equipSlot` bleiben in ihrem Beutel, zählen aber weder zur Größe des Beutels noch zur Gesamtgrenze (Plätze oder Gewicht) und sind nie „zu viel“ (`isTemporary`). Im Platzmodus hat ein Beutel je ausgerüstetem Item darin einen Platz mehr (Shared 0.90.0: `BagItem.equipped`, `BagState.equipped`, `bagSlotLimit`, `freeBagSlot(…, equipped)`). Wird etwas abgelegt, zählt es wieder und kann dann zu viel sein.
- Inventarlisten liefern `equipSlot` jetzt dokumentiert (stand schon in der Antwort), `GET …/inventory/players/:username/capacity` liefert je Beutel `equipped` (Anzahl, fehlt bei 0).
- **Auswirkung aufs Frontend:** Beutel-Raster zeichnet `size + equipped` Plätze, ausgerüstete Items werden markiert (ab Frontend 1.103.0).

## 3.72.0 – 2026-12-29

🟢 **Serverzeit im Würfel-Feed:** `GET /campaigns/:id/rolls/feed` liefert zusätzlich `now` (Serverzeit in ms, Shared 0.89.0 `rollFeedResponseSchema`). Das Frontend rechnet damit das Alter der Würfe; eine vorgehende Geräteuhr hat bisher alle Würfe als „älter als 60 s“ verworfen.
- **Auswirkung aufs Frontend:** genutzt ab Frontend 1.102.0; ältere Frontends ignorieren das Feld.

## 3.71.1 – 2026-12-29

🟡 **Charakter-Import: Übungen aus D&D Beyond.** „Crossbow, Light“ (auch Hand/Heavy) wurde am Komma in „Crossbow“ und „Light“ getrennt und nur als Text übernommen; jetzt ein Eintrag, zugeordnet zu „Leichte Armbrust“. Einzeln aufgezählte Rüstungen werden zur Gruppe, wenn alle Rüstungen der Gruppe dastehen (Gepolstert, Leder, Beschlagenes Leder = leichte Rüstung); einzelne übrige (z. B. Fell) bleiben Text.
- **Auswirkung aufs Frontend:** keine Code-Änderung.

## 3.71.0 – 2026-12-29

🟢 **„D&D 5e (2014)“, Teil 3: Talente nach 2014** (72 statt 1): alle 42 Talente aus dem Spielerhandbuch 2014 als eigene Kurzfassungen mit den Regeln von 2014, die 15 Volkstalente aus Xanathar (Voraussetzung mit den Völkern von 2014, Kategorie `volk`) und die 15 Talente aus Tasha. Keine Stufenvoraussetzung (der Variante-Mensch wählt auf Stufe 1). Rüstungsvoraussetzungen prüfen die Rüstungsübungen (`has(ruestungsuebung, …)`), Werte wie Wachsam (+5 Initiative), Zäh, Flink, Aufmerksam, Waffenmeister und Magie-Eingeweihter (Zauberzugang der gewählten Klasse) werden gerechnet. „Kampfstil-Eingeweihter“ wählt aus dem Katalog `kampfstile` und öffnet ihn für jede Klasse.
- **Auswirkung aufs Frontend:** keine Code-Änderung.

## 3.70.0 – 2026-12-29

🟢 **„D&D 5e (2014)“, Teil 2: alle Unterklassen nach 2014** (101 statt 16): Spielerhandbuch 2014, Xanathar und Tasha als eigene Kurzfassungen mit den Stufen und Merkmalen von 2014 (Kleriker-Domänen mit Göttlichem Schlag bzw. Mächtigem Zauberwirken auf Stufe 8, Göttliche Macht ab Stufe 2; Ki statt Fokus; erweiterte Zauberlisten des Hexenmeisters zur Auswahl statt vorbereitet). Zauber aus Unterklassen-Listen sind im Zauberzugang, Arkaner Ritter und Arkaner Betrüger erhalten die Magierliste. Neuer Pool-Katalog `runen` (Runenritter). Die 2024-Vorlage bleibt unverändert.
- **Auswirkung aufs Frontend:** keine Code-Änderung.

## 3.69.0 – 2026-12-29

🟢 **Neue mitgelieferte Vorlage „D&D 5e (2014)“** (`builtin-dnd5e-2014`, Datei `templates/dnd5e-2014.json`): Kopie der D&D-Vorlage (Werte, Bogen, Kampf, Licht, Übungen) mit Inhalten nach 2014: 12 Klassen nach SRD 5.1 (Unterklasse ab Stufe 1/2/3 wie 2014) plus Magieschmied, 9 Völker mit 21 Untervölkern (Attributserhöhung vom Volk), 13 Hintergründe ohne Attributserhöhung, Kampfstile, Paktgaben, 32 Anrufungen, 8 Metamagie-Optionen, Infusionen. Halbe Zauberwirker ab Stufe 2. Zauberliste wie 2024 (Hinweis in der Beschreibung). Noch nicht enthalten: Unterklassen außerhalb des SRD und Talente nach 2014 (folgen).
- **Auswirkung aufs Frontend:** keine Code-Änderung; die Vorlage erscheint in der Vorlagenauswahl. Item-Pakete passen ohne Änderung (Waffenmeisterschaften wirken in dieser Vorlage nicht).

## 3.68.0 – 2026-12-29 (Frontend 1.101.0, Shared 0.88.0)

🟢 **Waffen- und Rüstungsübungen:** Systemwerte eines Items kennen `proficient` (Formel, wahr = geübt; leer = immer geübt) und `unproficientNote` (Hinweis ohne Übung). In Formeln des Items steht `item.proficient` (1/0, sonst 1). Modifikatoren am Item nehmen `proficiency: 'proficient'|'unproficient'` (wirken nur mit bzw. ohne Übung). `assertValidItemData` prüft `proficient`.
- 🟢 Shared: `itemProficient(sheet, item)`, `itemScope(template, sheet, item)`, `ComputedSheet.itemProficiency` (je Item-ID), `TurnAttack.proficient` und `unproficientNote`. `has()`/`count()` sehen jetzt auch per `append` angehängte Chips.
- 🟡 D&D-Vorlage: neue Listen `waffenuebung` (Gruppen + einzelne Waffen) und `ruestungsuebung`, gefüllt aus Klassen, Unterklassen, Talenten; Pakete `waffen-dnd5e`, `ruestungen-dnd5e`, `magische-gegenstaende-dnd5e`: Angriffsbonus `ueb * item.proficient + …`, Schilde geben RK nur mit Übung, Rüstungen ohne Übung nur Hinweis. Bestehende Kampagnen brauchen das Vorlagen-Update.
- 🟡 **Grimoire-Migration 046** setzt `proficient`/`unproficientNote` an schon importierten Paket-Items und stellt deren Angriffsbonus um → vorher Grimoire-DB sichern.
- 🟢 Charakter-Import: `IMPORT_CHECK_KEYS` hat `weapons` und `armor` (Übungen aus D&D Beyond).

## 3.67.0 – 2026-12-29 (Frontend 1.100.0, Shared 0.87.0)

🟢 **Bogen-Layout mit Bändern:** `layout` einer Vorlage nimmt `bands: [{ split: '1-1-1'|'2-1'|'1-2'|'3', columns: LayoutBlock[][] }]` (Spaltenzahl = Teile von `split`). Alte Vorlagen mit `layout.columns` bleiben gültig (= ein Band `1-1-1`); lesen immer über `layoutBands(layout)` bzw. `layoutBlocks(layout)` (Shared, mit Pfad für Prüfmeldungen `layout.bands[i].columns[c][b]`). Blöcke tragen optional `variant` (`BLOCK_VARIANTS`: grid `tiles|line`, valueList `rows|tiles|compact`, list `rows|compact`, bar `full|compact`; `blockVariant` liest auch das alte `style: 'tiles'`) und `size` (`sm|md|lg`). `validateTemplate` meldet falsche Spaltenzahl und unbekannte Varianten. `generateDefaultLayout` liefert Bänder.

## 3.66.0 – 2026-12-29 (Frontend 1.99.0, Shared 0.86.0)

🟢 **Zauber und Ladungen an Items:** Systemwerte kennen zwei neue Felder (wirken nur, solange das Item ausgerüstet ist):
- `charges = { max: <formel>, recharge?: [{ event, amount }] }` – Ladungen; `event` = Ereignis der Vorlage (z. B. `lange_rast`), `amount` = `max`, Zahl/Formel (`current`, `max`) oder Würfel (`1d6+1`, würfelt der Server).
- `spells = [{ spell, use: 'charges'|'free'|'slot', cost?, level?, upcast?, dc?, attack? }]` – Zauber des Items. `level` leer = Grad des Zaubers, `upcast` = höherer Grad für je eine Ladung mehr, `dc`/`attack` leer = Werte des Charakters.
- 🟢 Der Ladungsstand liegt am Gegenstand im Inventar (**Grimoire-Migration 045** `InventoryItems.chargesUsed` → vorher Grimoire-DB sichern). `equipped[]` in Charakter-Antworten trägt bei Items mit Ladungen `chargesUsed`.
- 🟢 `POST …/characters/:username/cast` nimmt `itemId` und `level`: Zauber eines ausgerüsteten Items, auch ohne Zauberliste. Ladungen werden abgezogen (409 bei zu wenigen), `free` kostet nichts, `slot` nimmt wie bisher `slot`. 400, wenn das Item nicht ausgerüstet ist oder den Zauber nicht hat.
- 🟢 `source.type = spell` bei `POST /rolls` nimmt `itemId` (fester SG/Angriff und Grad laut Item).
- 🟢 Neu `PUT …/characters/:username/items/:itemId/charges` `{ current }` – Ladungen von Hand setzen (eigener Charakter oder DM; 404 ohne Ladungen).
- 🟡 `POST …/characters/:username/events` lädt zusätzlich alle Items des Hauptinventars mit passender `charges.recharge` auf (auch nicht ausgerüstete) und sendet dann zusätzlich `inventory`.
- 🟢 Shared: `itemChargeState`, `itemSpellsOf`, `itemSpellLevel`, `itemSpellCost`, `itemRechargeUsed`; `spellCast` nimmt das Item als 6. Parameter; `turnGroups` führt Item-Zauber nach Zeitaufwand (`TurnSpell.item`).

## 3.65.0 – 2026-12-29 (Frontend 1.98.0, Shared 0.85.0)

🟡 **Vielseitige Waffen zweihändig nur mit freier Nebenhand:** Neues Feld an Item-Aktionen `requiresFree: string[]` (Plätze, die von **anderen** ausgerüsteten Items frei sein müssen; Plätze, die die Vorlage nicht kennt, gelten als frei). Regel `actionAvailable` in Shared; `turnGroups` lässt solche Angriffe weg, Würfe darauf (`POST /rolls` mit `source.type = action`) antworten 400. Pakete `waffen-dnd5e` und `magische-gegenstaende-dnd5e`: jeder Angriff „Zweihändig …“ einer vielseitigen Waffe trägt `requiresFree: ["nebenhand"]`. **Grimoire-Migration 044** ergänzt das an schon importierten Items (Items mit „Einhändig …“ und „Zweihändig …“) → vorher Grimoire-DB sichern.
- 🟢 `GET /campaigns/:id/item-data` liefert je Rezept zusätzlich `categories` (Namen der Grimoire-Kategorien, für die Anzeige des Typs). Wie `equipSlots` nur Ausgabe, beim Speichern verworfen.
- 🟢 Shared: `computeSheet` liefert `deps` (was jeder Wert beim Rechnen gelesen hat) und `variantSources` (Varianten wie Nachteil mit Quelle); dazu `affectedTargets(sheet, quelle)`, `isModified(sheet, ziel)`, `itemOccupiedSlots`.

## 3.64.0 – 2026-12-28 (Frontend 1.97.0, Shared 0.84.0)

🟡 **Systemwerte am Item, Ausrüstungsplatz aus der Kategorie:** Systemwerte (Modifikatoren, Aktionen, Felder, `occupies`) liegen jetzt **einmal je Item** und gelten für jede Spielvorlage (Grimoire-Tabelle `RecipeItemData`, **Grimoire-Migrationen 042–043** → vorher Grimoire-DB sichern). Die Migration übernimmt die Fassung für `builtin-dnd5e`, sonst die zuletzt geänderte; `RecipeTemplateData` bleibt als Sicherung liegen und wird nicht mehr gelesen. Damit funktionieren Items auch in kopierten oder eigenen Vorlagen (vorher waren die Werte dort leer, Waffen ließen sich nicht ausrüsten).
- 🟡 **Platz = Zuordnung Kategorie → Platz:** `slot` in den Systemwerten wird nicht mehr genutzt (wird beim Speichern verworfen). Die Vorlage nennt je Platz erlaubte Kategorie-**Namen** (`slots[].categories`, Groß-/Kleinschreibung egal; D&D: Waffenarten → Haupt- und Nebenhand, Schilde → Nebenhand, Rüstungsarten → Rüstung, Ringe, Amulette, Umhänge, Stiefel, Handschuhe, Gürtel, Kopfbedeckungen, Zepter/Stäbe/Zauberstäbe → Haupthand). Die Kampagne kann je Platz abweichen: `inventorySettings.equipSlots = { <platz>: { categories: [<kategorie-id>], items: [<rezept-id>] } }` ersetzt für diesen Platz den Standard (bereinigt beim Speichern). Ein Item darf auf mehrere Plätze.
- 🟡 `GET /campaigns/:id/item-data` liefert je Rezept zusätzlich `equipSlots` (erlaubte Plätze), auch für Rezepte ohne Werte, sofern sie einen Platz haben.
- 🟡 `POST …/inventory/items/:itemId/equip` prüft den Platz gegen `equipSlots` (400), belegte Plätze = gewählter Platz + `occupies`. Zweihänder belegen `haupthand` und `nebenhand` (Pakete und Migration 043).
- 🟢 Neue Grimoire-Routen `GET /grimoires/:id/item-data`, `PUT|DELETE /grimoires/:id/recipes/:recipeId/item-data`. Die alten `…/template-data`-Routen bleiben als **veraltete Aliase** (die Vorlage wird ignoriert). Geprüft werden nur noch Formeln (keine Plätze/Proben, weil die Werte für jede Vorlage gelten).
- 🟡 **Item-Pakete:** Import ohne Vorlagenprüfung, `meta.templateId` ist nur noch Information. `magische-gegenstaende-dnd5e` hat feinere Kategorien („Kopfbedeckungen“, „Amulette“, „Umhänge“, „Gürtel“, „Handschuhe“, „Stiefel“); die Migration hängt sie auch an schon importierte Items mit dem alten Platz. In allen Paketen steht kein `slot` mehr.
- 🟡 **Charakter-Import:** rüstet über `equipSlots` aus (erster freier erlaubter Platz, z. B. zweite Waffe → Nebenhand).
- **Aktion nötig (Frontend, erledigt in 1.97.0):** Ausrüstungsauswahl über `itemData[recipeId].equipSlots`, neue Grimoire-Routen, Kampagnen-Einstellung `equipSlots`, Builder-Feld „Kategorien“ je Platz.

## 3.63.1 – 2026-12-28

🟡 **Charakter-Import überschreibt den Charakternamen nicht mehr:** `POST …/characters/:username/import` setzt den Namen aus dem PDF nur noch, wenn der Spieler in der Kampagne noch keinen Charakternamen hat. `preview.characterName` zeigt weiterhin den Namen aus dem Export.

## 3.63.0 – 2026-12-28

🟡 **Magische Waffen und Rüstungen je Grundform:** Die Pakete `waffen-dnd5e` (jetzt 510 Items) und `ruestungen-dnd5e` (260) enthalten zusätzlich alle magischen Waffen, Munition, Rüstungen und Schilde aus dem SRD 5.2.1 als eigene Items je Grundform, z. B. „Langschwert +1“ bis „+3“, „Flammenzunge (Langschwert)“, „Kettenhemd der Resistenz (Feuer)“, „Drachenschuppenpanzer (Rot)“. Bonus auf Angriff/Schaden, Zusatzschaden (immer bzw. als eigener Angriff unter Bedingung, „Bei einer 20“), RK und Resistenzen sind als Systemwerte berechnet. Neue Seltenheiten (ungewöhnlich bis legendär) und Kategorien („Magische Waffen“, „Magische Rüstungen“, „Munition“) im Paket. Magische Munition +N wird nicht gerechnet (nur Text).
- 🟡 `magische-gegenstaende-dnd5e` hat nur noch 219 Items: die allgemeinen Einträge („Waffe +1“, „Rüstung +1“, „Flammenzunge“ …) sind entfernt. Schon importierte Items bleiben im Grimoire; ein erneuter Import der Waffen-/Rüstungspakete ergänzt die neuen Varianten (vorhandene werden übersprungen).
- 🟡 **Charakter-Import:** Gegenstände aus D&D Beyond werden zuerst als genaue Variante gesucht („Longsword, +1“ → „Langschwert +1“), sonst über die Grundform (letzte Wörter, Teil vor „of“; Ergebnis „Grundform“ in `preview.checks`).
- **Auswirkung aufs Frontend:** keine Aktion nötig; `GET /item-packages` liefert die neuen Anzahlen.

## 3.62.0 – 2026-12-28 (Frontend 1.93.2, Shared 0.83.0)

🟢 **Zwei neue Monster-Pakete:** `npc-volo-dnd5e` (23 NPCs aus Volo's Guide to Monsters, eigene Kurztexte, Lizenztext nennt „nicht unter CC BY 4.0“) und `npc-alltag-dnd5e` (33 eigene NPCs und Tiere). Beide ohne Bilder. `GET /creature-packages` liefert jetzt drei Pakete; Import wie gehabt über `POST /campaigns/:id/creatures/import`.
- **Auswirkung aufs Frontend:** keine Aktion nötig; der Import-Dialog zeigt die Paketauswahl, sobald es mehr als ein Paket gibt. Neue Symbol-Regeln in `creatureIcon` (Shared 0.83.0) für Wirt, Schmied, Händler, Hexenmeister usw.

## 3.61.0 – 2026-12-27 (Frontend 1.91.1)

- 🟢 **Monsterbilder im Paket:** `POST …/creatures/import` übernimmt das Bild, wenn das Paket eins mitbringt (`monster-packages/<paket>/<monster>.webp`, höchstens 640 px). Das D&D-Paket hat Bilder für 316 der 330 Monster (Quelle: dnd5eapi.co, SRD 2014; Varianten wie Goblin-Boss tragen das Bild des Grundmonsters). Schon importierte Monster bekommen nichts nachträglich. Keine Frontend-Änderung nötig, `image` ist wie bei eigenen Monstern gesetzt.

## 3.60.0 – 2026-12-27 (Shared 0.82.0, Frontend 1.91.0)

Beutel im Hauptinventar der Spieler (Konzept und Antworten des Users 2026-12-21). Ersetzt die Sonderregel „Essen und Schlüssel teilen sich je einen Platz“.

- 🔴 **Essen/Schlüssel-Platz entfernt:** `normalizeBags`, `bagKindOf`, `bagItems`, `countUsedSlots` gibt es nicht mehr. Im Hauptinventar eines Spielers liegt jedes Item in einem Beutel (`InventoryItem.bagId`), `slotNumber` ist der Platz **im Beutel**. Gruppeninventare, Munition (negative Slots), Geld und der getragene Rucksack bleiben wie bisher.
- 🟢 **Beutel einstellen:** `inventorySettings.bags` (Liste `BagDef`: `id`, `name`, `accepts` = `all|food|key|categories`, `categoryIds`, `size` = eigene Grenze oder null, `count` = `yes|no|flat`, `flat`) und `inventorySettings.playerBags` (Username → `{ rules?: { <bagId>: { size, count, flat } }, extra?: BagDef[] }`). Der Server bereinigt beides (`sanitizeBagList`/`sanitizePlayerBags` in Shared). Ohne `bags` gelten die Standard-Beutel `general`/`food`/`keys` (`defaultBags`): im Platzmodus zählen Nahrung und Schlüssel pauschal je 1 Platz (wie früher), im Gewichtsmodus mit ihrem Gewicht.
- 🟡 **Was zu viel ist, rechnet der Server beim Lesen:** `isTemporary` im Hauptinventar = passt nicht in seinen Beutel, über dessen eigene Grenze oder über die gemeinsame Grenze (Plätze bzw. Tragegewicht inkl. Rucksack). Gespeichert wird es nicht mehr. Im Gewichtsmodus zählt, was noch passt (ein schweres Item macht leichtere dahinter nicht mehr temporär).
- 🟡 **Einsortieren:** Items ohne gültigen Beutel (Altdaten, gelöschter/geänderter Beutel) sortiert der Server beim ersten Lesen ein: passendster Beutel mit Platz, sonst der für alles, sonst zu viel. Neue Items (anlegen, herstellen, teilen, senden, Munition zurück, Rucksack ablegen) ebenso; `bagId` beim Anlegen = Wunsch-Beutel.
- 🟡 **Senden an einen Spieler** antwortet nicht mehr mit 403, wenn sein Inventar voll ist; das Item ist dann zu viel. Gruppeninventare behalten die 403.
- 🟢 **Verschieben:** `POST …/move` nimmt im Hauptinventar `bagId` (Standard: bisheriger Beutel); `slot` darf fehlen (erster freier Platz). 400 `This bag does not take this item.`, `Unknown bag.`, `This slot is outside the bag.`; Tausch nur, wenn beide in den anderen Beutel passen. Antwort enthält `bagId`.
- 🟢 **`GET …/capacity`** liefert `bags` (je Beutel Regel, `ownName`, `used`, `counted`, `free` (null = unbegrenzt), `extent`). `usedSlots` = angerechnete Plätze, im Gewichtsmodus `weight.total` = angerechnetes Gewicht.
- 🟢 **`PUT /inventory/players/:username/bags/:bagId`** `{ name }` = eigener Name des Beutels (Spieler selbst oder DM, `null` = Name aus den Einstellungen; 404 bei unbekanntem Beutel). Gespeichert in `Users.bagNames`.
- ⚙️ **Grimoire-Migration 041** (`InventoryItems.bagId`, `Users.bagNames`) → vorher Grimoire-DB sichern.

## 3.59.0 – 2026-12-21 (Frontend 1.90.2)

- 🟡 **Bewegung zurücksetzen stellt die Figur zurück:** `PATCH /combat/participants/:id/turn` mit `resetMovement: true` setzt den Weg auf 0 und die Figur an die Stelle, an der ihr gezählter Weg in diesem Zug begann (Wunsch des Users). Spähen endet, eine eingefrorene/abgeschaltete Sicht gilt wieder normal, die Sicht wird neu gerechnet; Signal `mapMarkers` (bei verborgenen Karten/„nur DM“ nur an den DM). Keine Frontend-Änderung nötig.
- ⚙️ **Grimoire-Migration 040** (`CombatParticipants.startX/startY`) → vorher sichern.

## 3.58.0 – 2026-12-21 (Shared 0.81.0, Frontend 1.90.0)

Licht neu gebaut (Vorgaben des Users). Ersetzt das Licht aus 3.57.0, das nie deployt wurde.

- 🔴 **Umgebungslicht und Lichtarten entfernt:** `ambient` in der Szene, `POST /maps/:mapId/lighting`, `MAP_AMBIENTS`, `LIGHT_KINDS`, `LIGHTS_M` und das getragene Licht `light` an Markierungen gibt es nicht mehr (`light` wird in POST/PATCH abgelehnt bzw. ignoriert, fehlt in der Antwort).
- 🟢 **Hell und dunkel malen:** neue Nebel-Pinsel `dark` und `bright` (`MAP_FOG_MODES`) über `POST /maps/:mapId/fog` (auch `all: true`). Sie ändern nur die neue Ebene `dark`, nie Nebel, Erkundetes oder Gesperrtes. Nicht Bemaltes ist hell. Der DM bekommt `dark` in `GET …/fog` und in jeder Antwort des Pinsels.
- 🟢 **Lichtquellen** (nur DM): `GET /maps/:mapId/lighting` → `{ lights, lit }` (`lit` = WebP-Data-URI: wo Licht im Dunkeln wirkt, oder null). `PUT /maps/:mapId/lights/:lightId` (`{ x, y, bright, dim, on }`, legt an oder ersetzt, `dim ≥ bright`, Radien in Einheiten der Karte, höchstens `MAX_MAP_LIGHTS`) und `DELETE /maps/:mapId/lights/:lightId` (404 ohne die Lichtquelle). Antwort wie GET. Signal `maps` nur an den DM, nicht im Protokoll. `PUT …/scene` lässt die Lichtquellen unverändert (`lights` darin wird ignoriert). Spieler sehen Lichtquellen nie.
- 🟢 **Markierungen:** `seesDark` (bool, nur DM, nur Spielerfiguren) = „sieht im Dunkeln normal“ (Wahre Sicht, Fackel). Antwort: `seesDark` für alle. `darkvisionOverride` bleibt.
- 🟡 **Sicht:** Licht wirkt nur mit Nebel (beide Arten des Aufdeckens). Im Dunkeln sieht eine Figur nur mit `seesDark`, in ihrer Dunkelsicht (höchstens bis zur Sichtweite) oder in beleuchteten Stellen innerhalb ihrer Sichtweite. Licht reicht hell bis `bright` und wird bis `dim` schwächer; Wände und geschlossene Türen halten es auf.
- 🟢 **Spieler:** `GET …/fog` und die Live-Nachricht `map-fog` tragen `gray` (Dunkelsicht ohne Licht: grau zeigen) und `gold` (im Licht: warm hervorheben), beides PNG-Data-URIs mit Deckkraft = Anteil, oder null. `dim` (Erkundetes) bleibt.
- ⚙️ **Grimoire-Migration 039** (`MapFog.dark`, `MapMarkers.seesDark`, entfernt `MapMarkers.light`) → vorher sichern.

## 3.57.0 – 2026-12-20 (Shared 0.80.0, Frontend 1.89.0)

> Umgebungslicht, Lichtarten, getragenes Licht und Lichter im Editor sind mit 3.58.0 ersetzt. Spähen, Wandhöhen und Dunkelsicht gelten weiter.

- 🟢 **Licht:** Szene (`GET/PUT /maps/:mapId/scene`) mit `ambient` (`bright|dim|dark`, fehlt = hell) und `lights` (`{ id, x, y, bright, dim, on }`, Radien in Einheiten der Karte, höchstens `MAX_MAP_LIGHTS`). Fehlen die Felder beim Speichern, gelten die Standards. Neu `GET /maps/:mapId/lighting` und `POST /maps/:mapId/lighting` (`{ ambient?, lightId?, on? }`, nur DM, Signal `maps` nur an den DM, nicht im Protokoll).
- 🟢 **Getragenes Licht und Dunkelsicht an Markierungen:** `light` (`candle|torch|lantern|daylight` oder null) in POST/PATCH; Spieler dürfen nur `light` allein an der eigenen Spielerfigur ändern. `darkvisionOverride` (`{ distance, unit }` oder null, nur DM) wie `sightOverride`. Antwort: `light` für alle, `darkvision` (wie `sight`) nur für den DM.
- 🟢 **Spähen:** Wände tragen `peek` (`players|dm|off`, fehlt = alle) für Fenster und Halbwände. Markierungen liefern `peeks: [{ wallId, x, y, active }]` (Spieler nur an der eigenen Figur, DM an allen Spielerfiguren; leer ohne automatische Sicht). `POST /maps/:mapId/markers/:markerId/peek` mit `{ wallId | null }`; endet, sobald die Figur bewegt wird.
- 🟡 **Wandhöhen zählen für die Sicht:** Wände und geschlossene Türen ohne Höhe reichen bis zur Decke. Halbwände, Fenster und alles mit eingetragener Höhe werfen einen Schatten je nach Augenhöhe (Körpergröße, Fliegen). Gilt auch für schon gezeichnete Karten.
- 🟢 `GET /maps/:mapId/vision` und die Live-Nachricht `map-fog` für den DM tragen `seen` (WebP-Data-URI, Deckkraft = wie gut zu sehen, null = die Flächen genügen). Schwach Beleuchtetes erscheint für Spieler abgedunkelt.
- 🟢 **Vorlagen:** `body.darkvision { value, unit }` (wie `body.sight`); D&D 5e hat den Wert `dunkelsicht`. Bestehende Kampagnen brauchen das Vorlagen-Update.
- ⚙️ **Grimoire-Migration 038** (`MapMarkers.light`, `darkvision`, `peekWall`) → vorher sichern.

## 3.56.0 – 2026-12-20 (Shared 0.79.0, Frontend 1.88.0)

- 🔴 **Hervorgehobene Karte entfernt:** `highlightedMapId` gibt es in `GET /maps` und `PATCH /maps/settings` nicht mehr. Ersatz ist das Mitnehmen.
- 🟢 **Spieler mitnehmen:** `POST /campaigns/:id/maps/:mapId/bring` (nur DM). Jede Spieler-Verbindung mit offener Karte bekommt `event: transient` mit `kind: map-bring` und `mapId`; die Antwort nennt die Mitgenommenen. Steht im Protokoll. Verborgene und gesperrte Karten: 400.
- 🟢 **Karte sperren:** Feld `locked` an Karten (`PATCH /maps/:mapId`, nur DM). Spieler bekommen von gesperrten Karten nur Name und Questbretter (`image` und `tiles` sind `null`), alles Weitere antwortet wie bei verborgenen Karten mit 404. Nicht im Protokoll.
- 🟢 **Spielersicht:** Mit dem Header `X-View-As: player` antwortet der Server dem DM wie einem Spieler. Schreiben ist damit verboten (403, außer `/live/presence`), die Live-Verbindung zählt nicht als anwesend. Für Spieler ist der Header ohne Wirkung.
- ⚙️ **Grimoire-Migration 037** (`Maps.locked`) → vorher sichern.

## 3.55.0 – 2026-12-18 (Shared 0.78.0, Frontend 1.87.0)

- 🟡 **Keine Höchstzahl an Karten je Kampagne mehr** (vorher 50, `POST /campaigns/:id/maps` antwortete dann mit 400). `MAX_MAPS_PER_CAMPAIGN` ist aus `@tavern/shared` entfernt. Keine Migration.

## 3.54.0 – 2026-12-18 (Shared 0.77.0, Frontend 1.86.0)

- 🟢 **Nebel direkt über die Live-Verbindung:** Nach jeder Änderung an Sicht oder Nebel bekommt jede Verbindung, die die Karte offen hat (Präsenz `mapId`), `event: transient` mit `kind: map-fog`: Spieler `image` (nur bei neuem Nebel) und `dim`, der DM `tokens` (Sichtflächen) und `explored`, dazu `version` und `sightKey`. Abrufen muss man `GET …/fog` nur noch beim Öffnen der Karte oder wenn etwas fehlt.
- 🟡 **Signal `mapFog`** trägt jetzt `id` = `<Version>:<sightKey>` (Vergleich mit dem eigenen Stand). Es bedeutet nur noch „Nebel neu“. Erscheint oder verschwindet dadurch etwas, kommen eigene Signale `mapMarkers`, `mapStrokes` und neu **`mapDoors`**. `maps` (Kartenliste) kommt beim Erkunden nicht mehr, außer bei Karten ohne Kacheln. Eine Tür meldet `mapDoors` statt `maps`.
- 🟡 **Strichstärke stufenlos:** `width` von Zeichnungen ist eine Zahl (Anteil der Kartenbreite, 0,001–0,04). Die früheren Werte `thin`/`medium`/`thick` werden weiter angenommen, geliefert wird immer die Zahl.
- 🟢 Ziehen: optionales Feld `at` (Uhrzeit beim Absender). Das Tempo zählt danach; nach einem Netzhänger gilt das Ziehen nicht mehr als zu schnell.
- 🟡 Die Sicht rechnet beim Ziehen mit jeder Meldung (rund alle 100 ms) und ohne Datenbankabfragen. Erkundetes steht sofort im Speicher und wird höchstens 1 s später gespeichert (bei einem Absturz ginge so viel verloren). Eine gezogene Figur gilt für andere dort als sichtbar, wo sie gerade ist. Keine Migration.

## 3.53.0 – 2026-12-18 (Shared 0.76.0, Frontend 1.85.0)

- 🟢 **Karten in Originalgröße:** `POST /campaigns/:id/maps/upload` nimmt die Bilddatei direkt als Body (nur DM, höchstens `MAP_UPLOAD_MB`, Standard 100) und liefert eine `uploadId` für `POST /maps` und `PATCH /maps/:mapId`. `image` als Data-URI geht weiterhin (dann höchstens 4096 px).
- 🟢 **Kacheln:** Karten haben das Feld `tiles` (`width`, `height`, `size`, `levels`, `fogged`, `url` mit Platzhaltern) oder `null`, solange sie noch geschnitten werden. Ältere Karten bekommen sie beim ersten Abruf im Hintergrund. Auslieferung `GET /images/t/…` (signiert).
- 🟡 **Nebel:** Mit Kacheln ist `image` für Spieler nur noch eine kleine Vorschau, die kurz nach der letzten Änderung nachkommt. Verdeckte Kacheln gibt es nicht (404), am Rand ist der Nebel eingerechnet. `GET …/fog` liefert für Spieler zusätzlich `sightKey`.
- 🟡 Beim Ziehen rechnet der Server die Sicht jetzt alle 200 ms statt 350 ms.
- ⚙️ **Grimoire-Migration 036** (`Maps.tiles`) → vorher sichern. Neuer optionaler `.env`-Wert `MAP_UPLOAD_MB`; nginx muss so viel durchlassen (`client_max_body_size`). `UPLOAD_DIR` braucht mehr Platz (Original + Kacheln).

## 3.52.0 – 2026-12-18 (Shared 0.75.0, Frontend 1.83.0)

- 🟢 **Speicherstatistik:** `GET /me/storage` (nur Rolle `dm`, sonst 403). Belegte Bytes der eigenen Kampagnen und Grimoires nach Art (`STORAGE_KINDS`: `maps`, `sounds`, `recipes`, `monsters`, `notes`, `portraits`), Anzahlen je Kampagne, jede Karte einzeln, die zehn größten Dateien und die geschätzte Größe der eigenen Grimoire-Datenbanken. Wird bei jedem Abruf an den Dateien gemessen. Ist ein Grimoire nicht erreichbar, steht dort `available: false`. Profilbilder zählen nicht. Keine Migration.

## 3.51.0 – 2026-12-18 (Shared 0.74.0, Frontend 1.82.0)

- 🟢 Monster und Notizen liefern zusätzlich `creatorName` (Charaktername in dieser Kampagne, sonst Username). `creatorUsername` bleibt für Rechteprüfungen. Keine Migration.

## 3.50.0 – 2026-12-17 (Shared 0.73.0, Frontend 1.80.0)

- 🟢 Wurfquelle `spell` kennt `cast: true`: Der Wurf gehört zu einem schon gewirkten Zauber (`POST …/cast`) und verbraucht keine Aktion mehr. Ohne `cast` bleibt alles wie in 3.49.0. Keine Migration.

## 3.49.0 – 2026-12-17 (Shared 0.72.0, Frontend 1.79.0)

- 🟢 **Zauber wirken:** `POST /campaigns/:id/characters/:username/cast` `{ spell, slot? }` (eigener Charakter oder DM). `slot` = Ressource des Zauberplatzes, davon geht einer ab; ohne `slot` kostet es nichts. 400 bei zu niedrigem Grad oder wenn der Zauber nicht auf der Liste steht, 409 ohne freien Platz. Antwort = Charakter.
- 🟢 **Zauber würfeln:** neue Wurfquelle `{ type: 'spell', spell, part: 'attack' | 'effect', level? }` in `POST /rolls`. Werte rechnet der Server (`spellCast` in `@tavern/shared`).
- 🟡 **Aktionen haken sich selbst ab** (laufender Kampf, Signal `combat`): Waffenangriff, gewirkter Zauber, Angriffswurf eines Zaubertricks (ohne Angriff sein Wirkungswurf). Außerhalb des eigenen Zugs zählt ein Waffenangriff als Reaktion. Schaden zählt nie. Ein Wurf wird deswegen nie abgelehnt.
- 🟡 **`budget` im Kampf** hat zusätzlich `uses: { key, used, max, attacks, attacksMax }[]`. `used` enthält nur noch **ganz** verbrauchte Aktionen.
- 🟢 `PATCH …/combat/participants/:id/turn` kennt `extra: 1 | -1` (zusätzliche Aktion in diesem Zug, höchstens drei). `used: false` macht eine Aktion ganz frei.
- 🟢 **Vorlage D&D 5e** (neue Version beim Start, keine Migration): Zauberfelder `angriff`, `rettung`, `wirkung`, `wirkungsart`, `steigerung`, Wert `angriffe` (Angriffe je Aktion). Neue optionale Vorlagenfelder: `combat.attacks`, weitere Felder in `combat.spells`, `extraTurn` an Merkmalen. Bestehende Kampagnen brauchen das Vorlagen-Update.
- 🟢 Zauber aus PDFs übernehmen Rettungswurf und Zauberangriff, aber keine Würfel (stehen nicht im PDF).

## 3.48.0 – 2026-12-17 (Shared 0.71.0, Frontend 1.78.0)

- 🟢 **Bereich „Im Kampf“** (neue Vorlagenversion von D&D 5e beim Start, keine Migration, keine neuen Endpunkte). Neue optionale Felder in Vorlagen: `turn: string[]` an Katalog-Einträgen und Merkmalen (Schlüssel aus `combat.actions`), `combat.actions[].options` (was jeder tun kann), `combat.spells = { time, prepared?, level? }`, Bogen-Block `actions`.
- 🟢 Systemwerte von Items: `actions[].turn` = Aktion, die der Angriff kostet (fehlt = erste Aktion der Vorlage).
- 🟢 Sortiert wird in der Engine (`turnGroups` in `@tavern/shared`), das Backend liefert dazu nichts Neues. Bestehende Kampagnen bekommen den Bereich erst mit dem Vorlagen-Update.

## 3.47.0 – 2026-12-17 (Shared 0.70.0, Frontend 1.77.0)

- 🟢 **Vorlage D&D 5e erweitert** (neue Vorlagenversion beim Start, keine Migration, keine neuen Endpunkte): 31 weitere Unterklassen (24 Xanathar, 7 Spielerhandbuch 2014; jetzt 104), 52 Talente (jetzt 95 Einträge in `talente`) und 7 Kampfstile, alles eigene Kurzfassungen. Talente mit Spezies-Voraussetzung prüfen `spezies` bzw. `abstammung`.
- 🟡 `kollegium_schwerter`: Der Kampfstil ist jetzt eine Auswahl (bisher nur Text). Bestehende Kampagnen bekommen alles erst mit dem Vorlagen-Update.

## 3.46.0 – 2026-12-17 (Shared 0.70.0, Frontend 1.76.0)

- 🟢 **Vorlage D&D 5e erweitert** (neue Vorlagenversion beim Start, keine Migration, keine neuen Endpunkte): Klasse `magieschmied` mit vier Unterklassen, 17 weitere Unterklassen und 15 Talente (Tasha, eigene Kurzfassungen). Neue Auswahl-Kataloge `infusionen` (16) und `runen` (6).
- 🟡 Die Zauber der Vorlage führen bei `klassen` jetzt auch `magieschmied`. Bestehende Kampagnen bekommen alles erst mit dem Vorlagen-Update.

## 3.45.0 – 2026-12-16 (Shared 0.70.0, Frontend 1.75.0)

- 🟢 **Eigene Zauber** (nur DM, Live-Bereich `spells`, keine Migration): `POST /campaigns/:id/spells` und `PUT …/spells/:key` mit `{ label, data }`, `DELETE …/spells/:key`. Zauber der Vorlage sind geschützt (409), doppelte Namen ebenso. Eigene Zauber gelten in allen Kampagnen des Grimoires mit derselben Vorlage.
- 🟢 **Zauber übernehmen:** `POST …/spells/import` `{ spells: [{ key?, label, …Felder }] }` (höchstens 3000) und `POST …/spells/import-pdf` `{ file }` (Charakter-PDF von D&D Beyond, auch nicht vorbereitete Zauber der Klassenliste). Antwort `{ created, updated, skipped, incomplete }`. Vorhandene (Schlüssel oder Name in einer Sprache) bleiben unverändert.
- 🟢 `data.incomplete: true` = eigener Zauber ohne Beschreibung (PDF). Nur solche füllt ein späterer Import auf: Der Schlüssel bleibt, die Klassen werden vereint.
- 🟡 **Charakter-Import:** Zauber, die es noch nicht gibt, werden beim Übernehmen als eigene Zauber angelegt. In `preview.checks` steht dafür das neue Ergebnis `created` statt `missing`; `preview.spells[].matched` ist dann gesetzt. Eigene Zauber werden beim Abgleich erkannt.

## 3.44.1 – 2026-12-16 (Shared 0.69.0, Frontend 1.74.1)

- 🟡 **Charakter-Import (D&D Beyond), Fehler aus dem Test mit echten Exporten behoben:**
  - Zauber wurden nie gelesen (Felder heißen `spellName<n>`/`spellPrepared<n>`). Vorbereitet ergibt sich aus der Markierung `P` und der Reihenfolge je Grad; bei Kleriker, Druide und Paladin kommen nur Zaubertricks und Vorbereitetes mit (neuer Hinweis `unpreparedSpells` mit `n`).
  - Doppelt ausgegebene eigene Gegenstände zählen einmal (neuer Hinweis `repeatedItems` mit `n`), Menge 0 fällt weg.
  - Übung `H` (Hansdampf) ist keine Übung mehr, sondern ein Bonus.
  - Einheit automatisch: Meter, wenn keine Bewegungsart 20 erreicht. Fliegen/Schwimmen gehen in die Werte aus `body.movement`.
- 🟢 Mehr Treffer: Mehrzahl und Teile bei Spezies/Hintergrund („Waldelfen“, „Criminal / Spy“), Unterklasse über ihre Merkmale, Expertise aus den Fertigkeiten, Items über die Grundform („Longsword, +1“). Dann bleibt der Name des Exports, `preview.items[].recipeName` nennt das Rezept.

## 3.44.0 – 2026-12-16 (Shared 0.69.0, Frontend 1.74.0)

- 🟢 **Charakter-Import ohne Inventar:** `POST /campaigns/:id/characters/:username/import` nimmt `inventory` (Standard `true` wie bisher). Mit `false` bleiben Hauptinventar, Geld, Ausrüstung und der Vermerk über übernommene Startausrüstung unverändert; die Rüstungsklasse wird dann nicht per Bonus angeglichen (Hinweis `acFromGear`).
- 🟢 **Abgleich in der Vorschau:** `preview.checks` je Bereich (`class`, `abilities`, `skills`, `background`, `species`, `feats`, `spells`, `languages`, `resistances`) mit `total`, `ok` und `issues` (`missing` | `text` | `approx` | `notInExport`), `preview.openChoices` = danach noch offene Auswahlen, `preview.inventory`.
- 🟡 Die Hinweise `unknownClass`, `approxSpecies`, `customSpecies`, `customLanguage`, `customResistance`, `unknownFeat` und `unmatchedSpells` entfallen, sie stehen in `checks`. Fehlende Attribute im Export gelten nicht mehr still als 10, sondern werden gemeldet.
- 🟢 Zauber mit Erfindernamen („Melf's Acid Arrow“) und Zusatz „[R]“ werden erkannt, nicht gefundene stehen in den Notizen.

## 3.43.0 – 2026-12-16 (Shared 0.68.0, Frontend 1.73.0)

- 🟢 **Symbol für Monster ohne Bild** (keine Migration): `icon` (Schlüssel aus `public/map-icons`) ist jetzt auch bei `monster`-Markierungen ohne Bild gesetzt, ebenso neu bei Kampfteilnehmern; sonst `null`. Abgeleitet beim Lesen mit `creatureIcon` (Shared) aus Name und Art, nicht gespeichert. Spieler bekommen das Symbol nur aus der sichtbaren Beschriftung (`creatureIconForPlayers`), ein Deckname verrät also nichts.

## 3.42.0 – 2026-12-16 (Shared 0.67.0, Frontend 1.72.0)

- 🟢 **Monster-Pakete** (`monster-packages/<key>.json`, mitgeliefert: `monster-dnd5e` mit 330 Monstern aus dem SRD 5.2.1, Deutsch, Meter; keine Migration):
  - `GET /creature-packages` (Kopfdaten), `GET /creature-packages/:packageKey` (Liste mit Name, englischem Namen, Art, Herausforderungsgrad), `GET …/creatures/:creatureKey` (Wertekasten für die Vorschau)
  - `POST /campaigns/:id/creatures/import` mit `{ packageKey, creatureKeys? }` → `{ created, skipped }` (nur DM). Übersprungen wird, was schon importiert ist (ID `<paket>--<monster>`) oder denselben Namen trägt; im Frontend dieselbe Regel über `packageCreaturePresence` (Shared).

## 3.41.0 – 2026-12-15 (Shared 0.66.0, Frontend 1.71.0)

- 🟢 **Monstersammlung je Grimoire** (nur DM, sonst 403; **Grimoire-Migration 035**: Tabelle `Creatures`, `MapMarkers.hitPoints`; vorher Grimoire-DB sichern). Gilt in allen Kampagnen des Grimoires:
  - `GET|POST /campaigns/:id/creatures` (Liste ohne Wertekasten), `GET|PUT|DELETE …/creatures/:creatureId`
  - `POST …/creatures/from-monster` mit `{ monsterId }` (Eintrag aus dem Bestiarium kopieren)
  - `POST …/creatures/:creatureId/reveal` → `{ monsterId, name }`: legt einen Bestiariumseintrag nur mit Name und Bild an
  - Wertekästen als Text liest das Frontend mit `parseStatBlocks` (Shared), der Server bekommt fertige Felder.
- 🟢 **Figuren:** Verweistyp `creature` für `monster`-Markierungen. Der DM bekommt echten Namen und ID, Spieler nur Beschriftung und Bild (`id: ''`). Neu `hitPoints` je Figur (nur DM, für Spieler `null`). Eine Monsterfigur ohne Verweis geht jetzt auch, braucht dann aber eine Beschriftung („schnelle Figur“). Echte Namen aus der Sammlung stehen nie im Protokoll.
- 🟢 **Kampf:** `rollHitPoints` beim Starten und Hinzufügen würfelt die Trefferpunkte aus den Trefferwürfeln. Reihenfolge der Trefferpunkte: Angabe → Figur → Sammlung → Bestiarium. Initiative-Bonus und Bewegung je Zug kommen aus der Sammlung. Teilnehmer tragen `creature: { id, name } | null` (nur DM).
- 🟢 Live-Bereich `creatures`.

## 3.40.0 – 2026-12-15 (Shared 0.65.0, Frontend 1.69.0)

- 🟢 **Was im Zug verbraucht ist** (**Grimoire-Migration 034**: `CombatParticipants.moved`/`spent`): `CombatState.combat.actions` = Aktionen aus der Spielvorlage (`key`, `label`, `icon`, `anytime`), je Teilnehmer `budget` `{ moved, speed, unit, used }` (Spieler: nur Gruppe und eigene Figur, sonst `null`).
  - Den Weg zählt der Server beim Verschieben (`PATCH …/markers/:markerId` mit `x`/`y`), wenn die Figur gerade am Zug ist und die Karte einen Maßstab hat – gerade Strecke je Loslassen. Ohne Maßstab ist `moved` `null`, dann lässt sich `move` abhaken.
  - `PATCH /campaigns/:id/combat/participants/:pid/turn` mit `{ action, used }` oder `{ resetMovement: true }` (Spieler nur für sich, auch außerhalb ihres Zugs; DM für alle). Mit Beginn des eigenen Zugs wird alles zurückgesetzt, „einen Zug zurück“ lässt den Stand stehen.
- 🟢 **Spielvorlagen:** neuer optionaler Teil `combat` `{ speed: { value, unit }, actions }`. Vorlagen ohne ihn (auch ältere Versionen in Kampagnen) nutzen Aktion, Bonusaktion, Reaktion und einen Wert `bewegung`/`speed` mit „(m)“/„(ft)“ in der Beschriftung (`turnRulesOf`).

## 3.39.0 – 2026-12-15 (Shared 0.64.0, Frontend 1.68.0)

- 🟢 **Kampf mit Initiative und Runden** (höchstens einer je Kampagne, gehört zu einer Karte; **Grimoire-Migration 033**, vorher Grimoire-DB sichern). Jede Antwort ist der ganze Stand für den Betrachter (`CombatState` = `{ combat | null }`):
  - `GET /campaigns/:id/combat` · `POST …/combat` (DM: Markierungen, Seiten, Würfel-Optionen) · `DELETE …/combat` (DM, 204)
  - `POST …/combat/participants`, `PATCH|DELETE …/combat/participants/:pid` (DM: Seite, Initiative, Bonus, Trefferpunkte, Zustände, besiegt)
  - `POST …/combat/participants/:pid/roll` (Spieler einmal für sich, DM für jeden) · `POST …/combat/begin` (DM, würfelt Fehlende aus)
  - `POST …/combat/turn` (DM; Spieler nur „weiter“ in ihrem eigenen Zug). `currentId`/`round` schützen vor doppeltem Weiterschalten.
  - Spieler sehen bei anderen keine Zahlen (nur `health`), Initiative der Gegner erst nach Beginn, Gegner im Nebel als `known: false`, „nur DM“-Figuren gar nicht.
  - Initiative und Trefferpunkte kommen aus der Spielvorlage (Wert `ini`/`initiative` oder Beschriftung „Initiative“; erste Balken-Ressource), Schaden an Spielerfiguren geht auf den Charakterbogen. Protokolliert werden nur Beginn und Ende.
- 🟢 **Monsterfiguren:** Markierungsart `monster` (nur DM, Verweis `monster` Pflicht, Bild aus dem Bestiarium) und **Größe** `size` je Spieler-/Monsterfigur (`MapMarkers.size`).
- 🟢 Live-Bereich `combat`.

## 3.38.0 – 2026-12-14 (Shared 0.63.2, Frontend 1.67.5)

- 🟡 **DM verschiebt Spielerfiguren (ersetzt 3.37.2):** Beim Ziehen keine Live-Sicht; beim Loslassen entscheidet die Zielstelle (aus Sicht des Spielers der Figur): **im Nebel** → die Figur verliert ihre Sicht (`MapMarkers.sightOff`, kein Sichtkegel, bis der DM sie auf Erkundetes/Sichtbares stellt oder der Spieler sie normal zieht); **auf Erkundetem oder Sichtbarem** → Sicht von der neuen Stelle. **Grimoire-Migration 032.**

## 3.37.2 – 2026-12-14 (Shared 0.63.2, Frontend 1.67.4)

- 🟡 **DM deckt nichts auf:** Verschiebt der DM eine Spielerfigur (`PATCH` mit `x`/`y`), bleibt ihre Sicht immer an der bisherigen Stelle stehen (`sightX`/`sightY`/`sightFacing`), auch beim Loslassen. Erst wenn ein Spieler sie wieder normal zieht, folgt die Sicht der Figur.

## 3.37.1 – 2026-12-14 (Shared 0.63.2, Frontend 1.67.3)

- 🟡 **Türreichweite verdoppelt:** `DOOR_REACH_M` = 3 m (ohne Maßstab `DOOR_REACH_FALLBACK` = 0,06 der Kartenbreite).
- 🟡 **DM zieht ohne Sicht:** Zieht der DM eine Spielerfigur, rechnet die Drag-Route keine Sicht; beim Loslassen (PATCH) wie immer.
- 🟡 **Sicht nicht mehr einen Schritt hinterher:** Zwischenmeldungen, die nach dem Speichern ankommen (eigene Anfragen), setzten die alte Zwischenlage wieder – Kartenliste/`sightKey` und `GET …/vision` rechneten bis zu 5 s mit dem vorletzten Stand. Sie werden 1,5 s nach dem Speichern ignoriert.

## 3.37.0 – 2026-12-14 (Shared 0.63.1, Frontend 1.67.2)

- 🟡 **Zu schnell gezogen = Sicht bleibt stehen:** War eine Spielerfigur beim Ziehen einmal zu schnell (`SIGHT_DRAG_MAX_SPEED_M`), rechnet der Rest dieses Ziehens keine Sicht mehr. Liegt die Stelle beim Loslassen (`PATCH` mit `x`/`y`) nicht im Sichtbaren ihres Spielers, bleibt die Sicht an der zuletzt angenommenen Lage (neue Spalten `MapMarkers.sightX`/`sightY`/`sightFacing`, nur intern, nicht in der Ausgabe) – bis die Figur wieder normal gezogen wird. **Grimoire-Migration 031** (vorher Grimoire-DB sichern).

## 3.36.0 – 2026-12-14 (Shared 0.63.1, Frontend 1.67.1)

- 🟡 **Sicht beim Ziehen:** `POST /maps/:mapId/markers/:markerId/drag` rechnet bei Spielerfiguren (auch in `others`) auf Karten mit Nebel und automatischer Sicht die Sicht an der Zwischenlage – im Hintergrund, höchstens alle `SIGHT_DRAG_INTERVAL_MS` (350 ms) je Karte, und **nicht**, solange eine Figur schneller als `SIGHT_DRAG_MAX_SPEED_M` (12 m/s; ohne Maßstab `SIGHT_DRAG_MAX_SPEED_FALLBACK` = 0,2 Kartenbreiten/s) gezogen wird. Blickrichtung = Bewegungsrichtung. Danach kommen wie beim Speichern die Signale `maps` (und `mapFog`, wenn Neues erkundet wurde); Kartenliste, Nebel und sichtbare Markierungen nutzen die Zwischenlage, bis das PATCH beim Loslassen sie speichert (oder 5 s nichts kam). **Aktion nötig:** keine, die vorhandenen Signale reichen.
- 🟡 **Türen sichtbar für Spieler:** Eine geschlossene Tür begrenzt die Sicht und lag damit genau auf deren Rand – die Mitte galt als Nebel, `GET …/doors` ließ sie weg und `POST …/doors/:wallId` antwortete 404. Jetzt wird an Punkten auf und neben der Tür geprüft (`doorSamples` in Shared).

## 3.35.0 – 2026-12-14 (Shared 0.63.0, Frontend 1.67.0)

- 🟢 **Türen auf der Karte:** `GET /maps/:mapId/doors` → `MapDoor[]` `{ id (= Wand-ID), a, b, c | null, state: open|closed|locked, secret }`. DM: alle Türen; Spieler: keine geheimen und nur Türen, deren Mitte nicht im Nebel liegt. Wände selbst gehen weiterhin nie an Spieler.
- 🟢 `POST /maps/:mapId/doors/:wallId` `{ state, secret? }` → `MapDoor`. DM: jeder Zustand und `secret`. Spieler: nur `open`/`closed` (`locked` oder `secret` → 403), nur sichtbare Türen (sonst 404), verschlossene → 403, und nur, wenn eine eigene Spielerfigur höchstens 1,5 m entfernt ist (ohne Maßstab 0,03 der Kartenbreite, plus halbe Stempelgröße; sonst 403). Ändert die Szene und rechnet danach die automatische Sicht neu. Live-Signal `maps`.
- 🟢 **Mehrfachauswahl live:** `POST /maps/:mapId/select` nimmt zusätzlich `markerIds` (bis 50) und reicht sie im `marker-select` weiter; `POST …/markers/:markerId/drag` nimmt `others: [{ markerId, x, y }]` (gemeinsam gezogene Markierungen, jede wird wie die Hauptmarkierung geprüft) und reicht sie im `marker-drag` weiter. „Nur DM“, sobald eine der Markierungen nicht für alle sichtbar ist.
- Keine Migration.

## 3.34.0 – 2026-12-14 (Shared 0.62.0, Frontend 1.66.0)

- 🟢 **Sichtweite am Token (DM):** Markierungen haben das Feld `sight` – nur für den DM und nur an Spielerfiguren, sonst null: `{ distance, unit, source: template|default|override, base: { distance, unit, source } }` (Einheit = Maßstab der Karte bei Überschreibung). `PATCH …/markers/:id` mit `sightOverride: { distance, unit } | null` überschreibt sie vorübergehend bzw. setzt sie zurück (nur DM → sonst 403, nur Spielerfiguren → sonst 400); die automatische Sicht nutzt die Überschreibung sofort.
- 🟢 **Flächen verschieben und sperren:** `PATCH /maps/:mapId/strokes/:strokeId` `{ points?, locked? }` → `MapStroke`. Verschieben: jedes Mitglied, gleiche Punktzahl (sonst 400), gesperrt → 409. Sperren/Entsperren: Ersteller oder DM (sonst 403). Striche haben das neue Feld `locked`.
- 🟡 `POST /strokes/erase` überspringt gesperrte Striche; „Alles löschen“ (DM) entfernt auch sie.
- **Aktion nötig:** Grimoire-Migration 030 (`MapMarkers.sightOverride`, `MapStrokes.locked`) – vor dem Deployment Grimoire-DB(s) sichern.

## 3.33.0 – 2026-12-14 (Shared 0.61.0, Frontend 1.65.0)

- 🟢 **Automatische Sicht:** neues Kartenfeld `vision: { enabled, separated: string[] }` (PATCH `/maps/:mapId` nur DM, `normalizeMapVision`; Spieler sehen in `separated` nur sich selbst) und `sightKey` (ändert sich, sobald sich die Sicht ändert). Ist sie an, sieht jede Spielerfigur (`type: player`, Sichtbarkeit alle) einen Kegel von 120° in Blickrichtung bis zur Sichtweite und rundum ein Drittel davon; Wände (`wall`, geschlossene Türen) versperren, Halbwände/Fenster/offene Türen nicht. Sichtweite aus der Vorlage (`body.sight = { value, unit }`, Engine `characterSight`), sonst 18 m; ohne Maßstab 0,2 der Kartenbreite. Spieler sehen die Vereinigung der Sicht aller nicht abgetrennten Spieler, abgetrennte nur die eigene. Gerechnet wird beim Speichern (Figur anlegen/verschieben/drehen/löschen, Szene, Sicht-Einstellung), nicht beim Ziehen.
- 🟢 **Drei Zustände im Nebel:** Nebel · **Erkundet** (Karte sichtbar, Markierungen/DM-Zeichnungen nicht) · **Sichtbar**. Erkundet wächst automatisch aus der Sicht (gemeinsam für alle). `POST /fog` kennt zusätzlich `mode: explore` (als erkundet markieren) und `mode: lock` (Nebel, den die Sicht nicht aufdeckt); `reveal` = immer sichtbar, `cover` = Nebel (Sicht deckt ihn auf).
- 🟡 **`GET /fog`:** DM bekommt `{ version, image, explored, locked }` (je PNG-Data-URI, Deckkraft = gesetzt, `explored`/`locked` ggf. null), Spieler `{ version, image, dim }` (`image` = Nebelmaske inkl. Erkundetem/Gesperrtem, `dim` = Abdunkelung des Erkundeten oder null). Markierungen und DM-Zeichnungen sind für Spieler nur noch im **sichtbaren** Bereich enthalten.
- 🟢 `GET /maps/:mapId/vision` (nur DM): Sichtflächen `{ enabled, tokens: [{ markerId, username, separated, polygon }] }` (Polygon flach x,y in 0–1).
- 🟢 Markierungen: Feld `facing` (Grad, 0 = rechts, 90 = unten; nur an Spielerfiguren ausgegeben, sonst null). Spieler dürfen beim Verschieben `x`, `y` und `facing` senden.
- 🟢 Zeichnungen: Flächen `shape: cone|circle|triangle|line` mit genau 4 Punkten (Start, Ende), beim Strich `breadth` (Anteil der Kartenbreite). Ausgabe `shape`/`breadth` (sonst null).
- 🟢 `POST /maps/:mapId/select` `{ connectionId, markerId | null }` → Live-`transient` `marker-select` an die anderen (ungedrosselt; wiederholen alle 20 s, verfällt nach 45 s).
- 🟡 Zwischenstände beim Ziehen gehen jetzt **an alle**, auch auf Karten mit Nebel (außer verborgene Karten, „nur DM“-Markierungen). Loslassen und Auswahl werden nicht gedrosselt.
- **Aktion nötig:** Grimoire-Migration 029 (`MapFog.explored/locked`, `Maps.vision`, `MapMarkers.facing`, `MapStrokes.shape/breadth`) – vor dem Deployment Grimoire-DB(s) sichern. Bestehende D&D-Kampagnen bekommen die Sichtweite erst mit dem Vorlagen-Update.

## 3.32.0 – 2026-12-14 (Shared 0.60.0, Frontend 1.64.0)

- 🟡 **Verschieben für Spieler neu geregelt:** Spielerfiguren (`type: player`) darf **jeder** Spieler verschieben (nicht mehr nur die eigene). Andere Markierungen nur, wenn der DM sie freigibt: neues Feld `playersMove` (Eingabe nur vom DM bei POST/PATCH, von Spielern ignoriert; Ausgabe an jeder Markierung, bei Spielerfiguren immer `true`). `movable` = DM, Ersteller oder `playersMove`. Spieler senden dabei nur `x`/`y` (sonst 403).
- 🟢 Zwischenstände beim Ziehen auf Karten mit Nebel gehen nur an den DM, außer bei Markierungen, die ein Spieler selbst gesetzt hat (die liegen über dem Nebel).
- 🟢 Geräuschquelle: `loop: false` bei einer laufenden Schleife verschiebt `startedAt` auf den Beginn des aktuellen Durchgangs → er spielt zu Ende, danach gilt die Quelle als aus.
- **Aktion nötig:** Grimoire-Migration 028 (`MapMarkers.playersMove`) – vor dem Deployment Grimoire-DB(s) sichern.

## 3.31.0 – 2026-12-14 (Shared 0.59.0, Frontend 1.63.0)

- 🟡 **Eigene Spielerfigur verschieben:** Markierungen haben das neue Feld `movable` (DM, Ersteller und jeder Spieler bei seiner eigenen Spielerfigur, d. h. `type: player` mit Verweis auf seinen Username). Ziehen im Frontend bitte an `movable` statt `editable` hängen. Spieler dürfen ihre Figur nur verschieben: `PATCH …/markers/:id` mit ausschließlich `x`/`y` → 200, andere Felder → 403; `POST …/drag` erlaubt, Löschen weiter 403.
- 🟢 Die eigene Spielerfigur sieht ihr Spieler auch unter Nebel. Zwischenstände beim Ziehen von Spielerfiguren auf Karten mit Nebel gehen nur an den DM (Position könnte Verdecktes verraten).

## 3.30.0 – 2026-12-14 (Shared 0.57.0, Frontend 1.61.0)

- 🟢 **Soundboard & Geräuschquellen:** `GET /campaigns/:id/sounds` → `SoundState` `{ now, sounds, usedBytes, playbacks, emitters }` (`now` = Server-Zeit in ms; abspielen ab `now − startedAt`, Schleifen modulo Länge). DM: Bibliothek (`sounds` mit signierter `url`, `mime`, `sizeBytes`, `durationMs`, `volume`, `loop`), alle Wiedergaben und Geräuschquellen. Spieler: `sounds` leer, `usedBytes` 0, Wiedergaben ohne Namen, nur **laufende** Quellen auf **sichtbaren** Karten (`soundName` null). Abgelaufene einmalige Wiedergaben verschwinden beim Lesen, abgelaufene einmalige Quellen gelten als aus (`playing: false`).
- 🟢 Nur DM (sonst 403): `POST /sounds` (`{ name, file: Data-URI, durationMs?, volume?, loop? }`, MP3/OGG/WAV/WebM/M4A/FLAC, Typ an den ersten Bytes erkannt, höchstens 10 MB je Datei, 100 Sounds und 250 MB je Kampagne → sonst 400; großes Body-Limit), `PATCH /sounds/:soundId`, `DELETE /sounds/:soundId` (entfernt auch Wiedergaben und Quellen), `POST /sounds/:soundId/play` (`{ volume?, loop? }`, höchstens 20 gleichzeitig), `POST /sounds/stop` (`{ playbackId? }` sonst alle Wiedergaben, `all: true` schaltet zusätzlich alle Quellen aus), `POST /maps/:mapId/sound-emitters` (`{ soundId, x, y, label?, radius?, volume?, loop?, playing? }`, `radius` = Reichweite als Anteil der Kartenbreite 0,02–2, Standard 0,25; Schleife Standard an; höchstens 100 je Karte), `PATCH …/sound-emitters/:emitterId` (`playing: true` startet neu), `DELETE …/sound-emitters/:emitterId`. Antworten (außer DELETE) = neuer `SoundState`.
- 🟢 **Audiodateien:** `GET /api/sounds/f/<schlüssel>.<endung>?exp=&sig=` ohne Token (signiert wie Bilder, gilt 24–48 h), mit Range-Anfragen (206).
- 🟢 Live-Signal `sounds` (Änderungen an ausgeschalteten Quellen, an Quellen auf verborgenen Karten und an der Bibliothek nur an den DM). Karte löschen entfernt ihre Quellen und meldet `sounds`. Kein Eintrag im Kampagnenprotokoll.
- Shared: `emitterGain(distance, radius)` (Lautstärke nach Abstand: voll bis ¼ der Reichweite, dann weich bis 0), `soundStillPlaying`, `sniffSoundMime`, Grenzen `MAX_SOUND_*`, Schemas `sound*Schema`, Typen `SoundState`, `SoundEmitter`, `SoundPlayback`, `SoundInfo`.
- **Aktion nötig:** vor dem Deployment Grimoire-DB(s) sichern (Grimoire-Migration 027: `CampaignSounds`, `SoundPlaybacks`, `MapSoundEmitters`). Dateien liegen unter `UPLOAD_DIR/sounds` (mitsichern). Der Proxy muss Uploads bis ca. 14 MB durchlassen (10 MB als Base64).

## 3.29.0 – 2026-12-14 (Shared 0.56.0, Frontend 1.60.0)

- 🟢 **Karteneditor (Maßstab, Raster, Wände):** neue Routen `GET /campaigns/:id/maps/:mapId/scene` und `PUT …/scene` (nur DM, sonst 403; PUT ersetzt alles, großes Body-Limit). Szene = `{ scale: { unit: 'm'|'ft', widthUnits, aspect } | null, grid: { show, size, offsetX, offsetY, color, opacity } | null, walls: MapWall[] }` (Schema `mapSceneSchema`, Typen `MapScene`/`MapWall` in Shared). Wände: `kind` `wall|low|door|window`, Punkte `a`/`b` relativ zur Karte (0–1), optional `c` (Kontrollpunkt einer Kurve, −1…2), `height`, bei Fenstern `sill`, bei Türen `door: { state: closed|open|locked, secret }` (fehlt → geschlossen). Höchstens 4000 Wände, IDs eindeutig, Raster nur mit Maßstab (sonst 400). Nicht im Protokoll; Live-Signal `maps` (bei verborgenen Karten nur an den DM).
- 🟡 **Kartenliste:** `GET /maps` liefert je Karte zusätzlich `scale`, `grid` (für alle Mitglieder, damit Spieler das Raster sehen) und `wallCount` (für Spieler immer 0; Wände bekommen sie nicht).
- Shared: `mapDistance`, `gridCell`, `defaultWallHeight`, `MAP_WALL_KINDS`, `MAP_UNITS`, `EMPTY_MAP_SCENE`.
- **Aktion nötig:** vor dem Deployment Grimoire-DB(s) sichern (Grimoire-Migration 026 `Maps.scene`).

## 3.28.0 – 2026-12-13 (Shared 0.55.0, Frontend 1.59.0)

- 🟢 **Charakter-Import: Längeneinheit:** `POST /characters/:username/import` nimmt `units: 'auto' | 'ft' | 'm'` (Standard `auto`). D&D Beyond schreibt bei metrischer Einstellung Meter, beschriftet sie aber teils mit „ft.“; `auto` wertet „m“ im Text als Meter, sonst eine Gehen-Bewegung unter 10 als Meter. Die Vorschau meldet die verwendete Einheit in `preview.units` (`ft`/`m`) und zeigt die Bewegung jetzt immer (vorher bei Werten unter 10 Fuß übersprungen, Hinweis `speedSkipped` nur noch bei 0). Kommazahlen („7,5 m“) werden gelesen.
- **Aktion nötig:** keine.

## 3.27.0 – 2026-12-13 (Shared 0.54.0, Frontend 1.58.0)

- 🟢 **Charakter-Import (nur DM):** `POST /campaigns/:campaignId/characters/:username/import` mit `{ source: 'dndbeyond-pdf', file, apply }` (`file` = PDF-Export eines Charakters von D&D Beyond als Base64 oder Data-URI, großes Body-Limit). `apply: false` → `{ preview, character: null }` (nichts gespeichert); `apply: true` **ersetzt** Charakterbogen, Aufstiegs-Historie (`CharacterAdvancements`) und das komplette Hauptinventar des Spielers (inkl. Geld, Köcher, Ausrüstung), setzt den Charakternamen und protokolliert; Antwort mit `character`. Gruppeninventare und Würfe bleiben. `preview`: `fields` (Status `ok|approx|custom|missing`), `items` (Grimoire-Treffer über Name/Alias, sonst freies Item; `equipped` = Platz), `money`, `spells`, `choices`, `bonuses` (Differenzen zu den Gesamtwerten von D&D Beyond als Boni mit Grund „D&D Beyond“), `notices` (`code` + `params`: `multiclass`, `unknownClass`, `approxSpecies`, `customSpecies`, `customLanguage`, `customResistance`, `unknownFeat`, `speedSkipped`, `sizeMismatch`, `moneyConverted`, `freeItems`, `unmatchedSpells`). 400 bei kaputter/verschlüsselter Datei, fremdem PDF oder einer Vorlage ohne `klasse`/`stufe`/Attribute.
- 🟡 **Zauberzugang:** Listen mit `spellAccess: { field, list }` (Vorlage) begrenzen, welche Zauber ein Charakter hinzufügen kann: Einträge der Chips-Liste `list` (`<klasse>`, `<klasse>:<höchster Grad>`, `#<zauber>`) gegen das Feld `field` der Zauber. Shared: `spellAccessFor(template, sheet, listKey)` (null = keine Begrenzung), `spellAllowed`. D&D 5e: Liste `zauberzugang` (nur DM bearbeitbar), gefüllt von Klassen, Unterklassen (Arkaner Ritter/Betrüger → Magier), Magie-Eingeweihter (Zaubertricks + Grad 1 der Liste), Spezies-/Abstammungs-Merkmalen mit festen Zaubern. Kämpfer ohne Zugang sehen keine Zauber mehr. Das Backend prüft beim Speichern nicht (DM darf alles).
- **Aktion nötig:** keine Migration. Bestehende Kampagnen bekommen den Zauberzugang mit dem Vorlagen-Update.

## 3.26.0 – 2026-12-13 (Shared 0.53.0, Frontend 1.57.0)

- 🟢 **Letzten Aufstieg rückgängig:** Jeder Aufstieg speichert vorher einen Schnappschuss (Grimoire-Migration 025 `CharacterAdvancements`, die letzten 20 je Charakter). `GET /characters/:username` (und alle Antworten mit einem Charakter) liefern `lastAdvance: { id, track, trackLabel, fromLevel, toLevel, at, by, changedSince } | null`; `changedSince` = der Bogen wurde nach dem Aufstieg geändert (diese Änderungen gehen beim Rückgängigmachen verloren). Neu `POST /characters/:username/undo-advance` mit `{ id }` (eigener Charakter oder DM): stellt den Stand vor dem Aufstieg her, **Punkte (z. B. EP), gewährte Meilensteine und übernommene Startausrüstung bleiben**; mehrfach möglich (Stufe für Stufe); 409, wenn `id` nicht mehr der letzte Aufstieg ist, 404 ohne Aufstieg. Protokolliert.
- 🟡 **Kein Neu-Würfeln per Rückgängig:** Steigt der Charakter danach wieder auf dieselbe Stufe, nutzt der Server die damals gewürfelten Werte (z. B. TP) erneut.
- **Aktion nötig:** vor dem Deployment Grimoire-DB(s) sichern (Migration 025).

## 3.25.0 – 2026-12-13 (Shared 0.52.0, Frontend 1.56.0)

- 🟢 **Merkmale & Talente mit Auswahlen:** Kataloge können `pool: true` sein (Auswahl-Katalog ohne eigenen Bogenwert, z. B. Talente) und `categories` tragen. Einträge haben `category`, `requires` (Formel), `repeatable`, `effect` (`auto|partial|manual`, sonst aus den Modifikatoren abgeleitet: `featureEffect()`). Merkmale können `choose` (Optionen aus einem Auswahl-Katalog, optional nur bestimmte Kategorien, oder eigene `options`; `count` als Formel, `maxPer`, `optional`) oder `grant` (feste Einträge, z. B. Hintergrund → Herkunftstalent) haben – auch verschachtelt (Talent mit eigener Auswahl). Gewähltes steht in `CharacterData.choices[<Auswahl-ID>]` (IDs: `<katalog>:<eintrag>:<merkmal>`, verschachtelt `<id>#<i>><merkmal>`, Aufstieg `adv:<track>:<stufe>:<katalog>`, frei vom DM `free:<katalog>`). Formeln kennen `<auswahlkatalog>.<eintrag>` (Anzahl gewählt) und `slot.<platz>` (1, wenn etwas ausgerüstet ist).
- 🟢 **`computeSheet`** liefert zusätzlich `choices` (Auswahlen mit Optionen, Verfügbarkeit `available`/`reason` taken|requires|max, `missing`), `picks` (gewählte/vergebene Einträge mit Teilmerkmalen und Wirkung), `pendingChoices`, `pickCounts`, `slots`. Chips haben `description`, `effect`, `choiceIds`; Katalog-Merkmale `effect` und `choiceId`. Gewählte Talente erscheinen als Chips in der `featureList` ihres Katalogs, Modifikatoren wirken. Alte Talent-Chips mit gleichem Schlüssel zählen als gewählt.
- 🟡 **Aufstieg:** Punkte-Schritt mit `orCatalog` (statt `orList`): `{ feat: "<eintrag>" }` (Voraussetzungen auf der neuen Stufe geprüft; der Name geht auch). Auswahlen an Merkmalen im selben Aufruf: `"choice:<auswahl-id>": { entries: [...] }`. **Mit dieser Stufe neu fällige Auswahlen sind Pflicht** (400 `Missing choice: …`), ältere offene dürfen offen bleiben. `advancementPreview(…, choicePicks)` liefert `choices` mit `required`/`left` und `feats` (Talent-Optionen je Punkte-Schritt).
- 🟡 **`sanitizeCharacterData`:** `choices` nur mit gültigen Auswahl-IDs; `adv:`/`free:` darf nur der DM setzen.
- 🟢 **D&D 5e:** Auswahl-Kataloge `talente` (alle 17 SRD-Talente, Magie-Eingeweihter je Liste, dazu Gesegneter/Druidischer Krieger), `anrufungen` (28), `metamagie` (10), `waffenmeisterschaften` (38 Waffen) mit deutschen Texten. Auswahlen an Kampfstil, Göttlicher/Ursprünglicher Ordnung, Expertise, Gelehrter, Urwissen, Metamagie, Anrufungen, Waffenmeisterschaft, Bonus-Fertigkeiten (Kollegium des Wissens), Beute des Jägers, Defensive Taktik, Elementare Affinität, Mensch (Geschickt, Vielseitig), Elf (Scharfe Sinne); Hintergründe vergeben ihr Herkunftstalent. Gerechnet u. a.: Wachsam (Initiative + ÜB), Verteidigung (+1 RK mit Rüstung), Bogenschießen (neuer Wert `fernkampf_bonus`), Expertise/Übung, Thaumaturg/Magier (+WEI auf Arkane Kunde usw.), Wilder Instinkt und Bemerkenswerter Athlet (Vorteil), Gabe der Tiefe (Schwimmen), Attributserhöhungen aus Talenten. Was die App nicht rechnen kann, ist `manual` markiert. Aufstieg: „Attributswerterhöhung oder Talent“ nutzt `orCatalog: talente`, der Schritt „Weiteres gewähltes Merkmal“ entfällt.
- 🟡 **Item-Paket `waffen-dnd5e`:** Fernkampfwaffen addieren `fernkampf_bonus` zum Angriff. Gilt für neue Importe; schon importierte Waffen behalten ihre Formel (Systemwerte bei Bedarf anpassen). Kampagnen mit einer älteren Vorlagenversion ohne `fernkampf_bonus` erst die Vorlage aktualisieren.
- **Aktion nötig:** keine. Bestehende Kampagnen nach dem Vorlagen-Update; bestehende Charaktere sehen offene Auswahlen als Hinweis, der Aufstieg verlangt nur neu fällige.

## 3.24.0 – 2026-12-13 (Shared 0.51.0, Frontend 1.55.0)

- 🟡 **Körpergröße nur aus einem Katalog:** neue Vorlagen-Angabe `body.sizeCatalog` (z. B. `spezies`). Nur Einträge dieses Katalogs geben die Größe vor; `sizes` an anderen Katalogen (z. B. Klassen) wirken nicht. Ohne `sizeCatalog` gilt Mittelgroß, frei wählbar. `validateTemplate` meldet einen unbekannten Katalog.
- 🟢 **Fliegen/Schwimmen als Schalter:** `body.movement: [{ mode: 'fly'|'swim', value: '<Zahlenwert>' }]` (`MOVEMENT_MODES`). `computeSheet` liefert `movement: [{ mode, value, speed, active }]` – nur Arten, deren berechneter Wert > 0 ist (Spezies-Merkmal, Bonus …). Eingeschaltete Arten stehen in `CharacterData.movement` (bleiben bei `sanitizeCharacterData` erhalten, ungültige werden verworfen; wirken nur, solange die Fähigkeit besteht). D&D 5e: neue Werte `flug`/`schwimmen` (abgeleitet, Standard 0); Drachenflug (Drachenblütiger ab Stufe 5) und Himmlische Offenbarung (Aasimar ab Stufe 3) setzen `flug` = Bewegung. Keine SRD-Spezies kann schwimmen.
- **Aktion nötig:** keine. Bestehende Kampagnen nach dem Vorlagen-Update.

 (Shared 0.50.0, Frontend 1.54.0)

- 🟢 **Körpergröße:** Katalog-Einträge einer Vorlage dürfen `sizes` tragen (`tiny|small|medium|large|huge|gargantuan`, `BODY_SIZES`; erste = Standard, mehrere = der Charakter wählt). Charakterdaten haben optional `size` (bleibt bei `sanitizeCharacterData` erhalten, wenn gültig). `computeSheet` liefert `size: { size, options, source }` (`characterSize()`): letzter gewählter Katalog-Eintrag mit Größen gewinnt, sonst Standard `medium` und alle sechs wählbar. D&D 5e: alle Spezies mit Größe (Mensch, Aasimar, Tiefling: mittelgroß oder klein; Gnom, Halbling: klein). Pendragon/BRP/leer ohne Spezies → Standard. Für Kampfkarten (Augenhöhe, Fläche) vorgesehen, die Karte nutzt es noch nicht.
- **Aktion nötig:** keine. Bestehende Kampagnen bekommen die Größen erst nach dem Vorlagen-Update.

## 3.22.0 – 2026-12-12 (Shared 0.49.0, Frontend 1.53.0)

- 🟢 **Sitzungs-ID im Live-Stream:** `hello` enthält zusätzlich `sessionId` (8 Hex-Zeichen): gleich für alle, die gerade mit derselben Kampagne verbunden sind, neu nach jedem Serverstart (Zeile „Live: Sitzung gestartet“ im Log). `connectionId` bleibt je Verbindung.
- **Aktion nötig:** keine, das Frontend zeigt sie ab 1.53.0 im Tooltip des Live-Symbols.

## 3.21.0 – 2026-12-12 (Shared 0.48.0, Frontend 1.52.0)

- 🟢 **Eigene Würfelfarbe je Kampagne:** `PUT /campaigns/:id/dice-color` mit `{ diceColor: "#rrggbb" | null }` (nur für sich selbst, `null` = automatisch aus dem Username; Schema `campaignDiceColorSchema`, ungültige Farbe → 400). Gespeichert in `Users.diceColor` der Grimoire-DB (**Grimoire-Migration 024**). Ausgabe in `invitedUsernames[].diceColor` (Kampagne und Kampagnenliste) und in `GET /me/characters` (`diceColor`). Live-Signal `campaign`.
- **Aktion nötig:** keine, das Frontend nutzt sie ab 1.52.0. Vor dem Deployment die Grimoire-DB sichern (Migration 024).

## 3.20.1 – 2026-12-12 (Frontend 1.51.0)

- 🟡 **Kriegsnebel schneller bei den Spielern:** `POST /maps/:mapId/fog` rechnet das Kartenbild mit Nebel für Spieler gleich nach der Antwort (vorher erst beim nächsten `GET /maps`). Läuft gerade eine Berechnung für einen älteren Nebelstand, wird danach mit dem neuen Stand gerechnet – vorher bekam ein Spieler, der während des Malens abfragte, unter Umständen das veraltete Bild, und nach dem letzten Pinselstrich kam nichts mehr. Keine API-Änderung. Das Frontend schickt einen Pinselstrich jetzt stückweise, während der DM malt.

## 3.20.0 – 2026-12-12 (Shared 0.47.0, Frontend 1.50.0)

🔴 **Präsenz über die Live-Verbindung, alte Präsenz-API entfernt** (Grimoire-Migration 023 `DROP TABLE MapPresence` → vorher Grimoire-DB sichern):
- **Entfernt:** `PUT /campaigns/:id/maps/presence` und `GET /campaigns/:id/maps/presence` (404), Bereich `mapPresence`, Shared `mapPresenceSchema`, `mapPresenceResponseSchema`, `MapPresenceEntry`, `MAP_PRESENCE_HEARTBEAT_SECONDS`, `MAP_PRESENCE_TTL_SECONDS`. Nur alte, noch offene Browser-Tabs rufen sie auf (Fehler werden dort verschluckt).
- **Neu:** `PUT /campaigns/:id/live/presence` `{ connectionId, where: { tab?, section?, mapId?, sheet?, book? } }` meldet den Ort der Live-Verbindung (bei jedem Wechsel, ohne Takt; 404 = Verbindung unbekannt). Online = mindestens eine Live-Verbindung; bei mehreren Tabs gilt der zuletzt geänderte Ort. Nichts wird gespeichert oder protokolliert.
- **Neu:** `GET /campaigns/:id/live/presence` → `[{ username, name, image, isDm, mapId, where? }]`. Spieler sehen von anderen nur `mapId` (nie eine verborgene Karte, Entscheidung des Users 2026-12-12), der DM zusätzlich `where`.
- Bereich `presence` (statt `mapPresence`): beim Online-/Offline-Gehen und bei Kartenwechsel an alle, sonst (Reiter, Bogen, Buch) nur an den DM.

🟢 **Flüssiges Ziehen von Markierungen:** `POST /campaigns/:id/maps/:mapId/markers/:markerId/drag` `{ connectionId, x, y, end? }` (DM oder Ersteller, 204) speichert nichts, sondern schickt über den Stream das neue Ereignis `transient` `{ kind: 'marker-drag', mapId, markerId, x, y, end?, by }` an alle anderen Verbindungen (nicht an die eigene). Nicht gepuffert, nicht nachgeliefert; schneller als alle ~80 ms wird verworfen (außer `end`). Nur an den DM: verborgene Karten, „nur DM“-Markierungen, Markierungen des DM auf Karten mit Nebel. Das Loslassen speichert wie bisher per `PATCH`.

🟢 **Konfliktschutz am Charakterbogen:** `PUT /campaigns/:id/characters/:username` nimmt optional `baseUpdatedAt` (Stand, auf dem die Änderung beruht). Wurde inzwischen anders gespeichert → **409** `{ error, conflict: true, current, requestId }` mit dem aktuellen Charakter, nichts gespeichert. Ohne `baseUpdatedAt` wie bisher. Shared: `threeWayMerge()` (Felder zusammenführen, Konflikte melden).
- **Aktion nötig (Frontend):** Präsenz und Ziehen über die neuen Routen, Bogen mit `baseUpdatedAt` speichern (umgesetzt in Frontend 1.50.0).

## 3.19.0 – 2026-12-12 (Shared 0.46.0, Frontend 1.49.0)

🟢 **Live-Updates (Paket B1/B2 aus `docs/live-updates.md`)**, keine Migration:
- `GET /campaigns/:id/live` (Mitglieder, Bearer-Token, nur Kampagnen mit Grimoire): Server-Sent Events. Ereignisse `hello` (`boot`, `seq`, `connectionId`, `resumed`), `change` (Signal `{ seq, topic, id?, scope?, by?, at }`, ohne Inhalte), `resync` (Signale verpasst → alles neu laden), `bye` (`reason`: `removed` | `deleted` | `signed-out`). Lebenszeichen `: ping` alle 25 s, `retry: 3000`. Wiederaufnahme mit Header `Last-Event-ID` (`<boot>.<seq>`, Puffer 500 Signale je Kampagne). Höchstens 8 Verbindungen je Nutzer (sonst 429). `connectionId` im `hello` = Request-ID des Streams (`X-Request-Id`, Zeile im Request-Log beim Schließen).
- Bereiche (`LIVE_TOPICS` in Shared): `campaign`, `members`, `grimoire`, `itemOverrides`, `inventory`, `characters` (`id` = Username), `progression`, `rolls` (`id` = Wurf), `rollAnimation`, `notes`, `monsters`, `questboards`, `sessions`, `log`, `maps`, `mapMarkers`/`mapStrokes`/`mapFog` (`scope` = Karte), `mapPresence`, `spells`.
- Jede schreibende Route unter `/campaigns/:id` und `/grimoires/:id` meldet nach Erfolg ihren Bereich (`live` in `documentedRouter`, ein Test erzwingt die Angabe). Grimoire-Änderungen gehen an alle Kampagnen des Grimoires. Signale zu verborgenen Karten und „nur DM“-Markierungen bekommt nur der DM. Jeder Protokolleintrag meldet `log`.
- Spieler entfernt / Kampagne gelöscht → `bye` an die Betroffenen. Username- oder Passwortwechsel, Einmal-Passwort ersetzt, Konto gelöscht → `bye` `signed-out` an alle Streams des Nutzers (mit neuem Token neu verbinden).
- CORS erlaubt zusätzlich den Header `Last-Event-ID`.
- **Aktion nötig (Frontend):** Stream lesen und Bereiche neu laden; Polling nur als Rückfall (umgesetzt in Frontend 1.49.0).

## 3.18.0 – 2026-12-12

🟢 **Diagnose für Live-Updates:** `GET /api/health/stream?ticks=<0–120>&quiet=<0–300>` (ohne Anmeldung, keine Daten) sendet Server-Sent Events: `hello`, je Sekunde `tick` mit `pid`, Uhrzeit und Anzahl offener Streams, danach `quiet` Sekunden nichts, dann `end`. Header `X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`. Höchstens 20 gleichzeitig (sonst 429). Dient nur dem Test auf Plesk (Pufferung, Leerlauf-Timeouts, Anzahl Node-Prozesse), das Frontend nutzt ihn nicht. Keine Migration.

## 3.17.0 – 2026-12-12 (Shared 0.45.0, Frontend 1.47.0)

🟢 **Neue mitgelieferte Vorlage `builtin-brp` „Basic Roleplaying (BRP)“** (`templates/brp.json`, beim Start eingespielt, keine Migration, keine API-Änderung): sieben Charakteristika, Charakteristik-Würfe (×5), Fertigkeiten/Waffen/Kräfte als W100 ≤ Wert mit kritischem (1/20), speziellem (1/5) Erfolg und Patzer, Trefferpunkte, Magiepunkte, Schadensbonus aus ST + GR, Erfahrungsphase (Häkchen, Wurf > Wert → +1W6). Shared: Zuwachs einer Häkchen-Spur (`progression[].gain`) darf jetzt ein Würfelausdruck sein (`1d6`).

## 3.16.0 – 2026-12-10 (Shared 0.44.0, Frontend 1.46.0)

🟢 **Aufstieg mit Katalog-Auswahl und Talent statt Punkte** (abwärtskompatibel, keine Migration):
- `POST /campaigns/:id/characters/:username/advance` nimmt zusätzlich `choices["catalog:<katalog>"] = { value: "<eintrag>" }` an. Erlaubt nur, wenn die Wahl fällig ist (ein geltendes Merkmal trägt den Schlüssel des Katalogs, z. B. `unterklasse`, und der Wert ist leer) und der Eintrag zum Elterneintrag passt, sonst 400. Wird protokolliert.
- Punkte-Schritte mit neuem Feld `orList` (Chips-Liste) nehmen statt `{ alloc }` auch `{ feat: "Name" }`: Eintrag in die Liste (Listenschlüssel, wenn der Name einem Eintrag entspricht), keine Punkte.
- `when` von Aufstiegsschritten kennt jetzt alle Werte des Bogens (z. B. `klasse == "kaempfer" and level in [6, 14]`).
- Shared: `advancementPreview()` liefert neue Merkmale der Stufe und fällige Katalog-Auswahlen; `advancementStepsFor()` hat einen optionalen `scope`.
- **D&D-Vorlage** (`dnd5e.json` → neue Version beim Start): Attributswerterhöhung auch für Kämpfer (6, 14) und Schurke (10), mit Talent-Alternative (`orList: merkmale`), Talentnamen aus SRD 5.2.1 als Einträge von `merkmale`; Notiz-Schritt „Unterklasse“ entfernt (Wahl über den Katalog), „Klassenmerkmale dieser Stufe“ → `addEntry` in `merkmale`. `docs/openapi.json` neu exportiert.

## 3.15.0 – 2026-12-10 (Shared 0.43.0, Frontend 1.45.6)

🟢 **D&D-Vorlage: vier weitere Unterklassen** (`dnd5e.json` → neue Version beim Start, Kampagnen per Vorlagen-Update, keine Migration): `kollegium_schwerter` (Barde), `zirkel_sporen` (Druide), `hexklinge` (Hexenmeister), `monsterjaeger` (Waldläufer) als eigene Kurzfassungen aus Xanathars Ratgeber/Tashas Kessel, an die Stufen von 2024 angepasst (Merkmale nur Text). `wilde_magie` hat eine selbst geschriebene W20-Tabelle in der Beschreibung (Markdown-Liste). Lizenztext ergänzt. Keine API-Änderung.

## 3.14.1 – 2026-12-10 (Shared 0.43.0, Frontend 1.43.0)

🟢 **Weitere Kampagnen-Designs:** `CAMPAIGN_DESIGNS` (Shared) enthält jetzt alle zwölf Klassen plus Taverne: `tavern`, `barbar`, `bard`, `druid`, `warlock`, `fighter`, `cleric`, `wizard`, `monk`, `paladin`, `rogue`, `ranger`, `sorcerer`. `PUT /campaigns/:id/design` nimmt sie an (Spalte `Users.design` VARCHAR(20) reicht, keine Migration); `docs/openapi.json` neu exportiert.

## 3.14.0 – 2026-12-10 (Shared 0.42.0, Frontend 1.42.1)

🟡 **D&D-Vorlage erweitert** (`dnd5e.json` → neue Version beim Start, Kampagnen per Vorlagen-Update, keine Migration): je Klasse jetzt 4 Unterklassen (SRD + 3 aus dem Spielerhandbuch 2024 als eigene Kurzfassungen mit Merkmalen je Stufe, Werte nur wo eindeutig, z. B. Resistenzen der Aura der Ahnen, Bewegung der Aura der Eile, Initiative des Düsterpirschers), Spezies Aasimar und neuer Eingabewert **`abstammung`** (Typ `choice`, Katalog mit `parent: spezies`, 24 Einträge aus SRD 5.2.1: Drachenarten, Drow/Hochelf/Waldelf, Wald-/Felsgnom, Riesenabstammungen, Tiefling-Vermächtnisse; Resistenzen und Bewegung wirken automatisch). Waldelf und Goliath: Bewegung jetzt `add 1.5` statt `min 10.5` (Boni der Klasse kommen dazu). Lizenztext der Vorlage nennt die Inhalte, die nicht aus dem SRD stammen.

## 3.13.0 – 2026-12-10 (Shared 0.42.0, Frontend 1.42.0)

🟢 **Kataloge in Vorlagen** (`GameTemplate.catalogs`, Typen `TemplateCatalog`/`CatalogEntry`/`CatalogFeature`/`CatalogItem` in `@tavern/shared`): ein Katalog gehört zum Eingabewert gleichen Schlüssels (Typ `choice`, Optionen kommen dann aus `valueOptions(template, def)`). Einträge haben Beschreibung, Symbol, Elterneintrag (Unterkatalog, z. B. Unterklasse → Klasse), Modifikatoren, Merkmale mit Bedingung (`if`, z. B. `stufe >= 3`, eigene Modifikatoren) und Startgegenstände. Katalog-Schalter: `disabled` (Wert ausgeblendet, wirkt nicht), `allowCustom` (eigener Text; alte Freitexte bleiben, ein passender Name wird beim Speichern zum Schlüssel), `featureList` (aktive Merkmale als Chips mit Quelle). Modifikatoren dürfen jetzt auch Felder von Listeneinträgen treffen (`<liste>.<eintrag>.<feld>`, z. B. `fertigkeiten.religion.uebung`). `computeSheet` liefert `catalogs` (gewählter Eintrag, Merkmale aktiv/inaktiv mit Bedingung, Startgegenstände). `append`-Modifikatoren nutzen einen vorhandenen Listeneintrag gleichen Namens.

🟢 **Symbole in Vorlagen:** Optionen, Katalog-Einträge und Layout-Blöcke (`LayoutBlock.icon`) nehmen `icon` als `lucide:<name>`, `emblem:<key>` (bzw. nur der Schlüssel wie bisher) oder kleines Bild als Data-URI (WebP/PNG/JPEG, höchstens `TEMPLATE_ICON_MAX` = 60 000 Zeichen). Prüfung `parseIcon()`.

🟢 **Startausrüstung übernehmen:** `POST /campaigns/:id/characters/:username/start-items` mit `{ id: "<katalog>:<eintrag>" }` (eigener Charakter oder DM). Legt die Startgegenstände einmal ins Hauptinventar (Grimoire-Item gleichen Namens ohne Groß/klein, sonst freies Item), merkt sich das in `CharacterData.startItems` und protokolliert. 400, wenn der Eintrag nicht gewählt ist, keine Gegenstände hat oder schon übernommen wurde. Offene Einträge: `pendingStartItems()`.

🟡 **Mitgelieferte Vorlagen:** `dnd5e.json` hat Kataloge für Klasse (12, mit Rettungswurf-Übung, Merkmalen je Stufe, z. B. Ungerüstete Verteidigung, Schnelle Bewegung), Unterklasse (12 SRD-Unterklassen), Spezies (9) und Hintergrund (4, mit Fertigkeiten und Ausrüstung), alles aus SRD 5.2.1. Unterklasse, Spezies, Hintergrund sind jetzt `choice` statt Text (eigener Text erlaubt). Beide Pendragon-Vorlagen: Kultur und Religion als Kataloge (1988 zusätzlich Stand), nur Namen, keine Regeltexte; keine Spezies. → beim Start neue Versionen, bestehende Kampagnen per Vorlagen-Update. Keine Migration.

## 3.12.1 – 2026-12-10 (Shared 0.41.0, Frontend 1.40.0)

🟢 **Symbole an Auswahl-Optionen:** Optionen eines Auswahlwerts in Vorlagen dürfen `icon` tragen (Schlüssel aus `TEMPLATE_EMBLEMS` in `@tavern/shared`, Bilder liefert das Frontend unter `/classes/<key>.webp`; unbekannte Schlüssel werden ignoriert, `optionEmblem()`). `dnd5e.json` gibt jeder Klasse ihr Medaillon → beim Start neue Version von `builtin-dnd5e`; bestehende Kampagnen bekommen es per Vorlagen-Update. Keine Migration, keine neuen Endpunkte.

## 3.12.0 – 2026-12-10 (Shared 0.40.0, Frontend 1.39.0)

🟢 **Eigene Symbole auf Karten** (Grimoire-Migration 022: `MapMarkers.icon`, vorher die Grimoire-DB(s) sichern): neue Stempelart `icon` in `MAP_STAMPS` (auch in `playerStamps` freigebbar). `POST`/`PATCH …/markers` nehmen `icon` (Schlüssel `^[a-z0-9-]{1,64}$`); bei `type: icon` Pflicht, sonst 400. Markierungen liefern `icon` (nur bei `type: icon`, sonst null). Der Server kennt den Katalog nicht, das Frontend zeigt unbekannte Schlüssel als leeres Siegel.

## 3.11.0 – 2026-12-09 (Shared 0.39.0, Frontend 1.38.0)

🟢 **Anmeldesperre aufheben:** `GET /campaigns/:id/account-recovery` liefert je Spieler zusätzlich `loginLocked` (zu viele Fehlversuche: 5 je IP+Username oder 20 je IP in 15 min). `DELETE /campaigns/:id/players/:username/login-lock` (nur DM, 204, Rate-Limit 20) setzt die Zähler für diesen Username auf allen IPs zurück, von denen Fehlversuche kamen, und die IP-Zähler dieser IPs. Ein Einmal-Passwort (`POST …/temporary-password`) hebt die Sperre ebenfalls auf. Keine Migration (Zähler im Speicher).

## 3.10.0 – 2026-12-08 (Shared 0.38.0, Frontend 1.37.0)

🟢 **Verdeckt würfeln für alle:** `POST /campaigns/:id/rolls` mit `hidden: true` geht jetzt auch für Spieler (bisher 403). Den Wurf sehen nur der Würfelnde und der DM, kein Protokolleintrag.

🔴 **Würfel-Ansicht entfernt** (war nie deployt): `PUT /campaigns/:id/rolls/view` und `view` in `GET /rolls/feed` gibt es nicht mehr, auch `mapSettings.diceView` nicht. Fenster oder ganzer Bildschirm stellt jeder im Browser ein.

## 3.9.1 – 2026-12-08 (Shared 0.37.0, Frontend 1.36.0)

🟢 Keine API-Änderung. `npm run dev:seed` legt zusätzlich Aufträge, Kreaturen, Notizen und Sessions an. Shared: `markdownPlainText` (Markdown als reiner Text, für Kurzbeschreibungen).

## 3.9.0 – 2026-12-08 (Shared 0.36.0, Frontend 1.35.0)

🟢 **Design der Kampagnenseiten** (Grimoire-Migration 021: `Users.design`, vorher die Grimoire-DB(s) sichern): `PUT /campaigns/:id/design` `{ design }` setzt das eigene Design (`tavern`, `barbar`, `ranger`, `cleric`), 204. `invitedUsernames[]` enthält `design` (nicht gewählt = `tavern`).

## 3.8.0 – 2026-12-08 (Shared 0.35.0, Frontend 1.34.0)

🟢 **Würfelfenster:** `GET /rolls/feed` liefert zusätzlich `view` (`window` = Standard, `screen` = ganzer Bildschirm). `PUT /rolls/view` `{ view }` stellt für die ganze Kampagne um (nur DM, 204). Keine Migration (`Campaigns.mapSettings`).

## 3.7.0 – 2026-12-08 (Shared 0.34.0, Frontend 1.33.0)

🟢 **„?“-Wurf:** `POST /rolls` nimmt `secret: true` an. Alle bekommen den Wurf, das Ergebnis nur der DM. 🟡 Wurf-Antworten enthalten `secret`; `total` ist dann für alle außer dem DM `null` (auch für den Würfelnden), ebenso `outcome` und `detail`, `faces` nennt nur die Würfelart. Keine Migration (`Rolls.hidden = 2`).

🟢 **Rucksack im Gewichtsmodus:** `carryWeight` in den Rezept-Metadaten erhöht `weight.limit`; `GET …/capacity` liefert zusätzlich `backpackWeight`.

🟢 `inventorySettings.backpack: false` schaltet Rucksäcke für alle ab (anlegen → 403, getragene wandern beim Speichern ins Inventar). 🟡 `PUT /inventory/items/:itemId` ändert `isCurrentBackpack` nicht mehr.

## 3.6.1 – 2026-12-08 (Frontend 1.32.0)

🟡 **Absturz beim Öffnen eines Spielerinventars behoben** (Grimoire-Migration 020, vorher die Grimoire-DB(s) sichern): Das „+“ im Essens-/Schlüsselbeutel schickte Platz 99999. Ohne Platzgrenze nimmt `POST /inventory/items` jetzt höchstens Platz 999 an, sonst den nächsten freien. Die Migration holt vorhandene Items zurück.

## 3.6.0 – 2026-12-07 (Shared 0.33.0, Frontend 1.31.0)

🟢 **Aussehen des Kriegsnebels** (Grimoire-Migration 019: `Maps.fogStyle`). Vor dem Deployment die Grimoire-DB(s) sichern. `PATCH /maps/:mapId` nimmt `fogStyle` an (`hue`, `saturation`, `lightness`, `direction` in 45°-Schritten, `softness`), Karten-Antworten enthalten es immer.

🟢 `GET /maps/:mapId/fog` jetzt für alle Mitglieder (nur die Form des Nebels, für die Animation). Malen weiter nur DM.

🟡 Spielerfiguren, die ganz im Nebel stehen, bekommen Spieler nicht mehr. Markierungen enthalten `underFog` (für Spieler unter dem Nebel zeichnen); Markierungen von Spielern bleiben sichtbar.

## 3.5.0 – 2026-12-07 (Shared 0.32.0, Frontend 1.30.0)

🟡 **Falsches aktuelles Passwort → 403 statt 401** bei `PATCH /me` und `PATCH /me/recovery`. 401 heißt nur noch „Sitzung ungültig“ (das Frontend meldet dabei ab).

🟢 **Verweise in Bestiarium und Notizen:** `description` (Monster/NPC) und `content` (Notizen) sind jetzt Markdown wie Session-Notizen; Antworten enthalten `refs` (Schlüssel `<typ>:<id>`, für den Betrachter aufgelöst). Keine Migration, alte Texte bleiben lesbar.

🟡 Username-Änderung und Konto löschen ziehen Spieler-Verweise in Monster-, Notiz- und Session-Texten nach.

## 3.4.0 – 2026-12-07 (Shared 0.31.0, Frontend 1.29.0)

🟢 **Kriegsnebel** (Grimoire-Migration 018: `Maps.fog`, Tabelle `MapFog`). Vor dem Deployment die Grimoire-DB(s) sichern.
- `POST /maps` und `PATCH /maps/:mapId` nehmen `fog` an (beim ersten Einschalten ist alles verdeckt, später gilt der letzte Stand). Karten-Antworten enthalten `fog` und `fogVersion` (steigt mit jeder Änderung).
- Nur DM: `GET /maps/:mapId/fog` und `POST /maps/:mapId/fog` mit `{ mode: 'cover' | 'reveal', width, points }` oder `{ mode, all: true }` → `{ version, image }` (PNG, Deckkraft = Nebel).
- 🟡 Spieler bekommen auf Karten mit Nebel statt des Originals ein Bild mit eingerechnetem Nebel (neue URL nach jeder Änderung, `null`, wenn es sich nicht erzeugen lässt). Markierungen und Zeichnungen des DM unter dem Nebel fehlen in ihren Antworten, auch in `markerCount` und `questIds`. Spielerfiguren und alles von Spielern bleiben sichtbar. Änderungen unter dem Nebel stehen nicht im Kampagnenprotokoll.

🟢 **Konto löschen:** `POST /me/delete` `{ currentPassword }` → 204. Falsches Passwort → 403 (nicht 401, sonst meldet das Frontend ab), eigene Kampagnen oder Grimoires → 409 mit deren Namen, Datenbank einer aktuellen Kampagne nicht erreichbar → 503 (nichts geändert). In den Grimoire-DBs wird der Username durch `deleted-<hex>` ersetzt.

🟡 Registrierung setzt `passwordChangedAt`: Ein altes Token eines gelöschten Kontos gilt nicht für ein neues mit demselben Namen.

## 3.3.0 – 2026-12-07 (Shared 0.30.0, Frontend 1.28.0)

🟢 **Stempelgröße je Karte** (Grimoire-Migration 017: `Maps.stampSize`). Vor dem Deployment die Grimoire-DB(s) sichern. `POST /maps` und `PATCH /maps/:mapId` nehmen `stampSize` an (Anteil der Kartenbreite, 0,005 bis 0,5; `null` = feste Größe am Bildschirm, wie bisher), Karten-Antworten enthalten es.

🟢 **Spielerfiguren:** Markierungsart `player` (`MAP_MARKER_TYPES`). Nur der DM (Spieler → 403), `ref` muss `{ type: 'user', id: <username> }` eines Spielers der Kampagne sein (sonst 400). `playerStamps` nimmt `player` nicht an.

🟡 Eine Username-Änderung zieht jetzt auch Verweise auf Spieler in Karten-Markierungen nach.

## 3.2.0 – 2026-12-07 (Shared 0.29.0, Frontend 1.27.0)

🟢 **Inventare entfernter Spieler:** `GET /campaigns/:id/inventory/former-players` (nur DM) → `[{ username, characterName, items, money }]`, nur Spieler mit Items oder Geld. Items lesen und verschieben über die vorhandenen Routen; ein getragener Rucksack muss vorher abgelegt werden (`PUT …/players/:username/backpack` mit `itemId: null`).

## 3.1.0 – 2026-12-07 (Shared 0.28.0, Frontend 1.26.0)

🟡 **`tabSettings` je Unterreiter** (keine Migration): Schlüssel sind jetzt `recipes`, `sheet`, `inventory`, `crafting`, `quests`, `maps`, `bestiary`, `notes`, `log` (`TAB_SECTIONS`). Antworten enthalten `character` und `world` nicht mehr; beim Schreiben werden sie noch angenommen. Gespeicherte Altwerte werden beim Lesen übersetzt: `character` blendet nur noch den Bogen aus (Inventar und Werkbank sind wieder sichtbar), `world` Questbretter und Karten.

🟡 **Plätze statt Gewicht, wenn kein Tragegewicht gesetzt ist:** Begrenzt die Spielvorlage nach Gewicht, hat ein Spieler aber weder Standard- noch eigenes Tragegewicht und ist das Inventar auf Plätze begrenzt (`type: 'limited'`, Größe > 0), gelten die Plätze. `GET …/capacity` liefert dann `mode: 'slots'` ohne `weight`. Ohne beides weiter Gewicht ohne Limit.

## 3.0.0 – 2026-12-07 (Shared 0.27.0, Frontend 1.25.1)

🔴 **Einladungslink statt Usernames** (Main-Migration 007: `CampaignInvites`). Vor dem Deployment die Main-DB sichern, Frontend und Backend zusammen ausliefern.
- `POST /campaigns` und `PUT /campaigns/:id` ignorieren `invitedUsernames`: Spieler kommen nur noch per Einladung dazu, `PUT` ändert die Spielerliste nicht mehr. In Antworten bleibt das Feld. Grund: Ein DM konnte fremde Spieler ungefragt eintragen und ihnen danach ein Einmal-Passwort erzeugen.
- Nur DM: `GET /campaigns/:id/invite` → `{ invite: { token, expiresAt } | null }`, `POST …/invite` `{ days }` (1–30, Standard 7; ersetzt den bisherigen Link), `DELETE …/invite`. Ein Link je Kampagne, mehrfach nutzbar.
- Angemeldet: `POST /invites/lookup` und `POST /invites/accept`, jeweils `{ token }` im Body (nicht in der URL, damit er nicht im Log steht). Ungültig/abgelaufen → 404, höchstens 60 Aufrufe je Account und Stunde.
- Nur DM: `DELETE /campaigns/:id/players/:username` entfernt einen Spieler und macht den aktiven Link ungültig. Daten in der Grimoire-DB bleiben und gelten nach erneutem Beitritt wieder.
- 🟡 `GET /characters` (DM) und neue Prüfphasen enthalten entfernte Spieler nicht mehr.

🟡 **Zutatenmengen als Text:** `components[].quantity` nimmt Zahlen, Brüche („1/2“, „1 1/2“) und Text („Etwas“) an und wird als Text gespeichert; leer, 0, negativ oder „/0“ → 400. `POST /inventory/craft` rechnet mit `ingredientTotal()` aus `@tavern/shared`: erst mal Anzahl, dann auf ganze Stücke aufrunden, Text ohne Zahl = 1 Stück. Vorher ließen sich solche Rezepte ohne Zutat herstellen.

🟡 **Routen nur für den DM** (`PUT`/`DELETE /campaigns/:id`, Kopieren, Einladung, Passwort-Hilfe): Mitglieder ohne DM-Rolle bekommen 403 statt 404, Fremde weiter 404.

## 2.28.0 – 2026-12-07 (Shared 0.25.0, Frontend 1.23.0)

🟢 **Aussehen eines Grimoires** (Main-Migration 006: `Grimoires.color`, `Grimoires.symbol`). Vor dem Deployment die Main-DB sichern.
- `POST /grimoires` und `PUT /grimoires/:id` nehmen optional `color` (Schlüssel aus `GRIMOIRE_COLORS`) und `symbol` (`GRIMOIRE_SYMBOLS`) an. Bei `PUT`: fehlt = unverändert, `null` = automatisch. Unbekannte Werte → 400.
- Alle Grimoire-Antworten (Liste, Einzelansicht, Kampagnensicht) enthalten `color` und `symbol` (`null` = nicht gewählt). `grimoireLook()` aus `@tavern/shared` leitet dann eine feste Kombination aus der ID ab.

## 2.27.0 – 2026-12-02 (Shared 0.24.0, Frontend 1.16.0)

🟢 **Würfel-Warteschlange für alle** (Grimoire-Migration 015: `Rolls.seq` laufende Nummer, `Rolls.seed`).
- Würfe (`Roll`, alle Endpunkte) haben zusätzlich `seq`, `seed` (Startwert für die Animation, `null` bei alten Würfen), `faces` (Einzelwürfel `{ sides, value, dropped }` in Wurfreihenfolge, inkl. Explosionen, `dropped` = weggelassen bei kh/kl) und `image` (Charakter- oder Benutzerbild).
- Neu: `GET /rolls/feed?after=<seq>` → `{ cursor, rolls }`: neue Würfe in Wurfreihenfolge (höchstens 50, verdeckte nur DM und Würfelnder). Ohne `after` nur der aktuelle Stand (`cursor`, keine alten Würfe). `cursor` als nächstes `after` mitschicken; er wandert auch über für den Betrachter unsichtbare Würfe.
- Neu: `PUT /rolls/:rollId/animation` `{ recording }` (nur der Würfelnde, einmalig, sonst 403/409; höchstens `MAX_ROLL_ANIMATION_LENGTH` Zeichen) und `GET /rolls/:rollId/animation` → `{ recording: string | null }` (Grimoire-Migration 016: `Rolls.animation`). Aufzeichnung der 3D-Würfel (`@robinkirch/dice-box`), damit alle denselben Wurf sehen; Clients prüfen sie gegen `faces`.
- Erfolgreiche Feed- und Animations-Abfragen erscheinen im Request-Log nur noch auf `debug`.

## 2.26.0 – 2026-12-02 (Shared 0.23.0, Frontend 1.15.0)

🟢 **Zeichnungen auf Karten** (Grimoire-Migration 014: Tabelle `MapStrokes`). Freihand-Striche, Punkte relativ zur Karte.
- `GET /maps/:mapId/strokes` → `MapStroke[]` (`id`, `color`, `width` = `thin|medium|thick`, `points` = `[x1, y1, x2, y2, …]` 0–1, `creatorName`, `mine`, `createdAt`), in Zeichenreihenfolge. Verborgene Karten nur für den DM.
- `POST /maps/:mapId/strokes` (jedes Mitglied): `{ color, width, points }`, 2–`MAX_STROKE_POINTS` Punkte, höchstens `MAX_STROKES_PER_MAP` je Karte (sonst 400). Punkte werden auf 4 Nachkommastellen gerundet.
- `POST /maps/:mapId/strokes/erase` (jedes Mitglied, **auch fremde Striche**): `{ ids }` → 204. Unbekannte IDs werden ignoriert.
- `DELETE /maps/:mapId/strokes` (nur DM): alle Zeichnungen der Karte → 204, landet im Protokoll (außer bei verborgenen Karten). Einzelne Striche werden nicht protokolliert.
- Karte löschen entfernt auch ihre Zeichnungen.

## 2.25.0 – 2026-12-02 (Shared 0.22.0, Frontend 1.14.0)

🟢 **Reiter für Spieler aus-/einblenden** (Grimoire-Migration 013: Spalte `Campaigns.tabSettings`).
- `GET /campaigns/:id` liefert zusätzlich `tabSettings` (`TabSettings` aus `@tavern/shared`): je Reiter (`recipes`, `character`, `world`, `bestiary`, `notes`, `log`) `{ all: boolean, players?: { <username>: boolean } }`. Fehlt ein Reiter, ist er für alle sichtbar. Prüfen mit `isTabVisible(settings, tab, username)`; der DM sieht immer alle.
- `PUT /campaigns/:id`: optional `tabSettings` (fehlt = unverändert). Wird bereinigt: nur aktuelle Spieler ohne DM, Abweichungen nur, wenn sie vom Wert für alle abweichen. Unbekannter Reiter → 400.
- Username-Änderung schlüsselt die Abweichungen um; „Kampagne kopieren“ übernimmt nur die Werte für alle.
- Nur Anzeige: Die Daten der Reiter bleiben über die API für alle Mitglieder lesbar (wie bisher).

## 2.24.1 – 2026-12-01 (Shared 0.21.0, Frontend 1.13.0)

🟡 Verschieben einer Markierung wird **nicht** mehr protokolliert (Wunsch des Users: zu viele Einträge). Ändert sich beim Verschieben nichts anderes, entsteht kein Eintrag.

## 2.24.0 – 2026-12-01 (Shared 0.21.0, Frontend 1.13.0)

🟢 **Karten im Kampagnenprotokoll.** Neu protokolliert (zusätzlich zu Karte angelegt/gelöscht/hervorgehoben):
- Karten: umbenannt, Bild ersetzt, verborgen, aufgedeckt, mit Questbrett verknüpft/gelöst, Hervorhebung aufgehoben, Spieler-Stempel geändert.
- Markierungen: gesetzt, geändert (Text, Stempel, Farbe, Verweis), gelöscht, für Spieler aufgedeckt bzw. verborgen. Verweise als Platzhalter wie im übrigen Protokoll (`{{quest:<id>}}` usw., Spieler als `{{user:<id>}}`), Questbretter als Name.
- **Nicht** protokolliert (das Protokoll sehen alle Mitglieder): alles auf verborgenen Karten und alles an „nur DM“-Markierungen.
- Keine API-Änderung; neue Einträge erscheinen über die bestehenden Log-Endpunkte.

## 2.23.0 – 2026-12-01 (Shared 0.21.0, Frontend 1.13.0)

🟢 **Karten ↔ Questbretter** (Grimoire-Migration 012: Tabelle `MapQuestBoards`). Eine Karte kann mehrere Questbretter haben, ein Brett mehrere Karten.
- `POST /maps` und `PATCH /maps/:mapId` (DM): optional `questBoardIds: string[]` – ersetzt alle Verknüpfungen (leer = keine). Bretter anderer Kampagnen → 400.
- `GET /maps` (und die Antworten von POST/PATCH): je Karte zusätzlich `questBoardIds` und `questIds` (Quests, die auf der Karte per Markierung mit `ref.type = 'quest'` markiert sind; für Spieler ohne „nur DM“-Markierungen). Damit kann das Questbrett „Auf Karte zeigen“ anbieten.
- Löschen eines Bretts oder einer Karte entfernt die Verknüpfung automatisch.

## 2.22.0 – 2026-12-01 (Shared 0.20.0, Frontend 1.12.0)

🟢 **Karten** (Grimoire-Migration 011: Tabellen `Maps`, `MapMarkers`, `MapPresence`, Spalte `Campaigns.mapSettings`). Alle Routen unter `/campaigns/:campaignId`:
- `GET /maps` → `{ maps, highlightedMapId, playerStamps }`. Verborgene Karten nur für den DM. `image` = signierte URL (Vorschau `size=thumb`).
- `POST /maps` (DM, `{ name, image: Data-URI, hidden? }`, WebP bis 4096 px, max. 50 Karten), `PATCH /maps/:mapId` (DM; Name, Bild, `hidden`, `sortOrder`; Verbergen hebt eine Hervorhebung auf), `DELETE /maps/:mapId` (DM, inkl. Markierungen).
- `PATCH /maps/settings` (DM): `highlightedMapId` (verborgene Karte → 400), `playerStamps` (Stempel, die Spieler setzen dürfen; Standard Fahne + Rätsel).
- `GET|POST /maps/:mapId/markers`, `PATCH|DELETE /maps/:mapId/markers/:markerId`: Stempel aus `MAP_STAMPS`, Position `x`/`y` 0–1, `label`, `color` (#RRGGBB), `ref` (`recipe|monster|note|quest|user|questboard`, Spieler per Username), `visibility` `all|dm` (nur DM setzt `dm`). Antwort mit aufgelöstem `ref` (Rechte je Betrachter), `creatorName`, `mine`, `editable`. Spieler: nur erlaubte Stempel (sonst 403), nur eigene Markierungen ändern (403), „nur DM“-Markierungen gibt es für sie nicht (404). Max. 300 Markierungen je Karte.
- `PUT /maps/presence` (`{ mapId | null }`, Lebenszeichen alle 25 s), `GET /maps/presence` → `[{ username, name, image, mapId, isDm }]` (gemeldet in den letzten 75 s; Spieler sehen niemanden auf verborgenen Karten).
- Großes Body-Limit auch für `/campaigns/:id/maps[/:mapId]` (Bild-Upload).
- Live-Updates gibt es noch nicht: Das Frontend fragt regelmäßig nach (später Server-Sent Events).

## 2.21.0 – 2026-11-30 (Shared 0.19.0, Frontend 1.11.0)

### 🟡 Tragegewicht statt Plätzen (Inventar-Regel der Spielvorlage)
- **Spielvorlage:** neues Feld `inventory: { mode: 'slots' | 'weight', weightField?, unit? }` (ohne Angabe: Plätze). `weightField` = Item-Feld (Typ Zahl) mit dem Stückgewicht. Die mitgelieferte **D&D-Vorlage** nutzt jetzt `weight` (`gewicht`, kg) → neue Vorlagenversion; bestehende Kampagnen bleiben auf ihrer Version, bis der DM aktualisiert.
- **Kampagne:** `inventorySettings.weightDefault` (Standard-Tragegewicht) und `inventorySettings.playerWeights` (Key = Username) – Zahlen > 0, leer entfällt; werden bei Username-Änderung mitgezogen. Ohne Wert = unbegrenzt.
- **Gewichtsmodus:** Spielerinventare haben keine Platzgrenze (`capacity: null`). `GET /campaigns/:id/inventory` und `…/inventory/players/:username` liefern `isTemporary = true` für Items, die (in Slot-Reihenfolge aufsummiert, Stückgewicht × Menge, inkl. Kampagnen-Ausnahmen) über dem Tragegewicht liegen – **berechnet beim Lesen, nicht gespeichert**. Items ohne Grimoire-Rezept wiegen nichts. Gruppeninventare behalten Plätze.
- `GET …/inventory/players/:username/capacity`: zusätzlich `mode` (`slots`/`weight`) und im Gewichtsmodus `weight: { total, limit (null = unbegrenzt), unit, overweight }`.

### 🟢 Item-Pakete (Import ins Grimoire)
- **Neu:** `GET /item-packages` (mitgelieferte Pakete: `key`, `name`, `description`, `system`, `templateId`, `version`, `itemCount`) und `GET /item-packages/:packageKey` (vollständiges Paket für die Vorschau). Lesen: jeder angemeldete User.
- **Neu:** `POST /grimoires/:grimoireId/item-packages/import` (Grimoire-Editor) mit `{ packageKey }` **oder** `{ package }` (hochgeladenes JSON, Schema `itemPackageSchema` in `@tavern/shared/schemas`) und `rarityMap` (Paket-Seltenheit → vorhandene Seltenheits-ID; fehlt/null = neu anlegen). Antwort: `{ created, skipped, categoriesCreated, raritiesCreated, systemValues }`.
  - Rezept-ID je Item: `<paket>--<item>`; vorhandene IDs werden **übersprungen** (eigene Änderungen bleiben).
  - Kategorien werden über den Namen zugeordnet (Groß-/Kleinschreibung egal) und nur bei Bedarf angelegt.
  - Systemwerte (`systemValues`: Platz, Modifikatoren, Aktionen, Felder wie Gewicht) werden für `meta.templateId` gespeichert und vorher gegen die Vorlage geprüft (400 mit Item-Namen bei unbekanntem Platz/Prüfung/Formel).
  - Body-Limit groß (hochgeladene Pakete).
- `itemKeys` (optional): nur diese Items des Pakets importieren; abgewählte zählen in der Antwort als `excluded`. Unbekannte Schlüssel oder leere Auswahl → 400.
- `categoryMap` (wie `rarityMap`): Paket-Kategorie → vorhandene Kategorie-ID, `null` = neu anlegen, fehlt = über den Namen zuordnen (sonst anlegen).
- **Mitgeliefert** (`item-packages/*.json`, jede Datei = ein Paket, Kennung = Dateiname): `waffen-dnd5e` (38), `ruestungen-dnd5e` (12 + Schild), `ausruestung-dnd5e` (94), `werkzeuge-dnd5e` (37), `magische-gegenstaende-dnd5e` (278; Varianten +1/+2/+3, Heiltränke und Riesenstärke einzeln; Seltenheiten gewöhnlich bis Artefakt; Systemwerte bei 55 Items, z. B. Umhang/Ring des Schutzes, Gürtel der Riesenstärke, Rüstung/Schild +N, Zauberstab des Kriegsmagiers, Stäbe als Kampfstab mit Angriff) aus dem SRD 5.2.1 (CC BY 4.0), übersetzt, Gewicht in kg. Waffen: Aktion mit Angriff (`ueb` + STR/GES, Finesse = besserer Wert, Fernkampf = GES) und Schaden, Vielseitig = zweite Aktion, Zweihänder belegen auch die Nebenhand. Rüstungen setzen `rk_basis`, Schild `rk_bonus +2`; Stärke-Voraussetzung = Bewegung −3 m, Nachteil auf Heimlichkeit = Würfelvariante.

## 2.20.0 – 2026-11-30 (Shared 0.18.0, Frontend 1.10.0)

### 🟢 Spielvorlagen, Charakterbögen, Würfe, Fortschritt (Datenmodell: `docs/vorlagen-datenmodell.md` im Hauptordner)
- **Migrationen:** Main 005 (`Templates`, `TemplateVersions`), Grimoire 010 (`Campaigns.templateId/templateVersion/templateSettings`, `InventoryItems.equipSlot`, `Characters`, `RecipeTemplateData`, `CampaignItemOverrides`, `Spells`, `SpellImports`, `Rolls`). **Bestehende Kampagnen bekommen D&D 5e (`builtin-dnd5e`, Version 1).** Vor dem Deployment Main- und Grimoire-DB sichern.
- **Mitgelieferte Vorlagen** (`templates/*.json`: D&D 5e SRD 5.2, Pendragon, leer) werden beim Start eingespielt; weicht eine Datei von der neuesten Version ab, entsteht eine neue Version (Kampagnen bleiben auf ihrer Version).
- **Weitere mitgelieferte Vorlage „Pendragon (dt. Ausgabe 1988)“** (`builtin-pendragon-1988`): Aufbau des deutschen Charakterbogens von 1988 (Persönliche Angaben, Charakteristika GRO/GES/STR/KON/AUS, 12 Persönlichkeitsmerkmale mit Ritterwürde als Summe der ritterlichen Merkmale, Leidenschaften mit Objekt, Fertigkeiten mit Sprachen/Sitten, Turnier, Ross, Knappe). Nur Struktur, keine Regeltexte.
- Mitgelieferte Vorlagen werden aus **allen** `templates/<name>.json` eingespielt (ID `builtin-<name>`); eine neue Datei genügt, keine Code-Änderung.
- **D&D-Zauberliste:** alle 339 Zauber aus dem SRD 5.2.1 (CC BY 4.0), vollständig übersetzt, Maße in Metern; Klassen als Schlüssel (`barde`, `kleriker`, `druide`, `paladin`, `waldlaeufer`, `zauberer`, `hexenmeister`, `magier`). Import in die Tabelle `Spells` beim ersten Zugriff einer Kampagne (Abgleich über `key`; die Schlüssel der früheren 32 Startzauber bleiben gleich).
- **Vorlagen** `/templates`: `GET /`, `POST /` (Rolle `dm`; leer, `copyFrom` oder importiertes `template`), `GET /:id` (Entwurf nur für den Ersteller), `PUT /:id/draft` (Struktur geprüft), `DELETE /:id/draft`, `POST /:id/publish` (400 bei inhaltlichen Fehlern aus `validateTemplate`), `GET /:id/versions/:v` (Export), `DELETE /:id` (409, solange eine eigene Kampagne sie nutzt), `POST /validate` (Prüfung ohne Speichern). Mitgelieferte Vorlagen: 403 beim Ändern.
- **Kampagne:** `POST /campaigns` nimmt optional `templateId` (Standard D&D 5e, neueste Version). `GET /campaigns/:id` liefert `templateId`/`templateVersion`. Kopieren übernimmt Vorlage und Einstellungen.
  - `GET /campaigns/:id/template` (Vorlage in der festen Version, `latestVersion` für den Update-Hinweis), `PATCH …/template` (nur DM: `templateId`, `version`, `settings.requireApproval`, `settings.hpMode`).
  - `GET …/characters` (DM: alle Spieler, Spieler: eigener), `GET|PUT …/characters/:username` (eigener oder DM; Server bereinigt gegen die Vorlage: Spieler können EP/Stufe, DM-Werte und DM-Boni nicht ändern). Antwort enthält `equipped` (ausgerüstete Items mit wirksamen Systemwerten). Ohne gespeicherte Daten: Standardwerte der Vorlage.
  - `POST …/characters/:username/events` (Rast u. ä.), `…/advance` (Aufstieg, Würfe auf dem Server), `…/request` (Spieler bittet um Freigabe), `…/approve` (DM).
  - `POST …/progression/award` (DM: EP/Schwellenpunkte oder Meilenstein), `GET …/progression`, `POST …/progression/phase` und `…/phase/confirm` (DM: Prüfphase/Winterphase, Spieler sehen nur eigene Ergebnisse).
  - `POST …/rolls` (Server würfelt; Quelle = Wert, Listeneintrag, Item-Aktion oder freie Notation; Bonus berechnet der Server; `hidden` nur DM, dann kein Protokolleintrag), `GET …/rolls?limit=` (verdeckte nur für DM und Würfelnden).
  - `GET …/spells` (Import aus der Vorlage beim ersten Abruf je Version, Abgleich über `key`, entfernte nur markiert).
  - `GET …/item-data` (Systemwerte je Rezept), `GET|PUT|DELETE …/item-overrides[/:recipeId]` (DM: Ausnahmen der Kampagne).
  - `POST …/inventory/items/:itemId/equip` `{ slot | null }` (nur Hauptinventar, Platz muss passen → 400, belegt → 409). Verschieben in ein anderes Inventar legt das Item ab.
- **Grimoire:** `GET /grimoires/:id/template-data?templateId=`, `PUT|DELETE /grimoires/:id/recipes/:recipeId/template-data/:templateId` (Plätze/Proben werden gegen die Vorlage geprüft).
- Alle Würfe, Aufstiege, EP-Vergaben, Rasten und Ausrüsten stehen im Kampagnenprotokoll (Spieler per `{{user:…}}`).
- Body-Limit für `/templates` (Import) wie bei Bild-Uploads (`BODY_LIMIT`).

### 🟡 Munition: Name und Standard-Plätze aus der Vorlage
- `inventorySettings.ammo.slots[<username>]` ist jetzt eine **Abweichung**: fehlt = Standard der Vorlage (`template.ammo.defaultSlots`), `0` = keine Plätze (wird nicht mehr verworfen). `ammo.name` ist optional und nur noch Altwert; angezeigt wird `template.ammo.label`. `ammoSlotsFor(ammo, username, defaultSlots)` in `@tavern/shared`.
- Bestehende D&D-Kampagnen mit Munitions-Kategorien: Spieler ohne eigene Angabe bekommen jetzt den Standard der Vorlage (1 Platz).

---

## 2.19.1 – 2026-11-29 (Shared 0.17.1, Frontend 1.9.2)

### 🟡 Inventargröße pro Spieler wirkt
- Neu in `inventorySettings.playerSizes = { <username>: n }` (über `PUT /campaigns/:id/settings`): überschreibt im Modus `limited` die Standardgröße (`getCapacity`, damit auch `…/capacity`, Slot-Suche und Verschieben). Bereinigt beim Speichern (ganze Zahlen 1–1000, leer entfällt). Regel in `@tavern/shared` → `playerBaseSize`.
- Das alte Feld `userInventories` im Update-Payload wurde nie gespeichert; das Frontend schickt es nicht mehr.
- Username-Änderung nimmt Inventargröße und Munitionsplätze mit (`renamePlayerInventoryKeys`).

---

## 2.19.0 – 2026-11-29 (Shared 0.17.0, Frontend 1.9.0)

### 🟢 Munitionsplätze („Köcher“)
- **Konfiguration** in `inventorySettings.ammo = { name, categoryIds, slots: { <username>: n } }` (über `PUT /campaigns/:id/settings`). Das Backend bereinigt beim Speichern (Plätze 0–20, ohne Kategorie entfällt der Bereich) und legt Munition auf weggefallenen Plätzen zurück ins Inventar.
- **Speicherung ohne Migration:** Items im Hauptinventar des Spielers auf `slotNumber` −100, −101, … (`ammoSlotNumber`/`ammoSlotIndex` in `@tavern/shared`). Zählen nicht zur Kapazität. Die Inventarlisten liefern sie mit; das Frontend filtert sie aus dem Raster.
- **Neu:** `POST /campaigns/:id/inventory/items/:itemId/ammo` `{ slot?, username? }`. Nur Grimoire-Items aus den Munitions-Kategorien (sonst 400), `slot` fehlt: gleiche Munition, sonst erster freier Platz (403, wenn voll). Belegter Platz: gleiche Munition stapeln, sonst tauschen (nur aus dem eigenen Hauptinventar, sonst 409). Fremde Plätze nur als DM.
- `POST …/move` aus dem Köcher zurück auf einen Rasterplatz wie bisher (`target` = eigenes Hauptinventar + `slot`). Tausch mit einem Nicht-Munitions-Item → 400.
- Username-Änderung nimmt die Platzzahl mit.
- **Gefunden, unverändert:** `userInventories.<name>.maxSize` (Inventargröße pro Spieler im Einstellungsdialog) wird vom Backend nie gespeichert oder ausgewertet.

---

## 2.18.0 – 2026-11-29 (Shared 0.16.0, Frontend 1.8.0)

### 🟢 Verweise in Kampagnenprotokoll und Session-Notizen
- **Protokoll** (`GET /campaigns/:id/sessions`, `/sessions/:sessionId/logs`, `/logs/unassigned`): jeder Eintrag hat zusätzlich `parts` – Text und Verweise (`{ kind: "ref", ref: { type, id, name, exists, access, image? } }`, Typen `user`, `recipe`, `monster`, `note`, `quest`). `message` bleibt wie bisher (Namen eingesetzt).
- Neue Einträge speichern Verweise statt fester Namen (`{{recipe:<id>|<Name>}}`, Format in `@tavern/shared` → `refs.ts`): Items aus dem Grimoire (freie Items nur als Text), Notizen, Quests und **neu** Monster/NPCs (anlegen, ändern, löschen werden jetzt protokolliert).
- **Session-Notizen:** Markdown-Links `[Name](#ref/<typ>/<id>)` (Spieler per Username). `note.refs` (Schlüssel `<typ>:<id>`) liefert die aufgelösten Verweise, in `GET /sessions` und in der Antwort von `PUT /sessions/:sessionId/note`.
- **Rechte pro Betrachter:** `access` = darf sehen. Rezepte nach den Kampagnen-Rechten (`none` → `access: false`, der Name wird trotzdem geliefert), Monster/Notizen/Quests für alle Mitglieder. Gelöscht → `exists: false`, Name aus dem gespeicherten Text bzw. Linktext.
- Abwärtskompatibel: alte Einträge haben nur Textteile.

---

## 2.17.0 – 2026-11-29 (Shared 0.15.0, Frontend 1.7.0)

### 🟡 zod 4 (Sicherheitsupdate GHSA-mrhx-c7xc-m3w5)
- zod 3.25 → 4.6.7 in allen drei Projekten, zod-to-openapi 7 → 9.1, express-rate-limit 7 → 8.7 (gleiches Verhalten: IPv6 weiter je /64 über `ipKey`), @types/supertest 7, nodemailer 10.5.
- **Validierung unverändert** (gleiche Eingaben werden angenommen bzw. abgelehnt, geprüft per Vergleich aller Shared-Schemas zod 3 ↔ 4). Geändert haben sich nur die **Texte** der 400-Meldungen, z. B. `Expected string, received null` → `Invalid input: expected string, received null`; pro Feld können jetzt mehrere Hinweise kommen. Das Frontend wertet diese Texte nicht aus.
- OpenAPI genauer: lose Objekte mit `additionalProperties`, nullbare Enums enthalten `null`, Datumsfelder `format: date-time`.
- Neue Pakete nur mit mindestens zwei Wochen Abstand zur Veröffentlichung (`npm install … --before=<Datum>`); die Stände aus 2.16.0 wurden darauf zurückgesetzt.

---

## 2.16.0 – 2026-11-29 (Frontend 1.6.0)

### Abhängigkeiten (keine Auswirkung aufs Frontend)
- Sicherheitsupdates: Vitest 3 → 4.1.12 (nur Dev; behebt die kritischen Meldungen zu `tinypool` und `@vitest/mocker`; Vitest 5 würde Node 25 auf dem Server nicht unterstützen), Patch-/Minor-Updates im erlaubten Bereich (u. a. nodemailer, sharp).
- Frontend 1.6.0: Patch-/Minor-Updates (Playwright 1.65, lucide-react, TanStack Query …), `overrides` für `postcss-selector-parser` ≥ 6.1.6 (über `@tailwindcss/typography`).
- zod-Meldung: behoben in 2.17.0.

---

## 2.15.0 – 2026-11-29 (Shared 0.14.0, Frontend 1.5.0)

### 🟢 Crafting mit Zutaten aus Gruppeninventaren
- `POST /campaigns/:id/inventory/craft`: neues optionales Feld `sources` (Zutat-Rezept-ID → Name eines Gruppeninventars).
- Ablauf je Zutat: zuerst das eigene Hauptinventar, nur der fehlende Rest aus dem in `sources` genannten Gruppeninventar (genau eines je Zutat, muss den Rest allein abdecken). Ohne passende Angabe wie bisher 400 `Insufficient components`; unbekanntes Gruppeninventar oder zu wenig darin → 400. Reicht das eigene Inventar, bleibt das Gruppeninventar unberührt.
- Das Kampagnenprotokoll vermerkt die Herkunft („ingredients: 1× from \"Truhe\"“).
- Abwärtskompatibel: Aufrufe ohne `sources` verhalten sich wie bisher.

---

## 2.14.0 – 2026-11-29 (Frontend 1.4.0, Shared 0.13.0)

### 🟡 Ordner umbenannt (keine API-Änderung)
- `DnD App Backend` → `dnd-app-backend`, `DnD App Frontend` → `dnd-app-frontend`, `DnD App Shared` → `dnd-app-shared` (Plesk erlaubt keine Leerzeichen im Document Root). Shared-Abhängigkeit jetzt `file:../dnd-app-shared`.
- **Aktion nötig (lokal):** nach dem Pull einmal `npm install` in Backend und Frontend, damit `@tavern/shared` neu verknüpft wird.

---

## 2.13.0 – 2026-11-29

### 🟢 Bild-Umzug: abgeschnittene Kampagnenbilder (keine Auswirkung aufs Frontend)
- Das alte Backend hat große Kampagnenbilder in `Campaigns.image` der Grimoire-DB geschrieben (TEXT, max. 65.535 Zeichen) – größere Bilder sind dort abgeschnitten. Der Umzug nimmt dann die vollständige kleinere Version aus der Main-DB.
- Gefunden im Probelauf mit den Live-Daten: 3 Kampagnen betroffen.

---

## 2.12.0 – 2026-11-29

### 🟢 Werkzeug: Probelauf für das Deployment (keine Auswirkung aufs Frontend)
- Neue Skripte `probe:import`, `probe:migrate`, `probe:login`, `probe:start`: Dumps der Produktion in die Test-DBs einspielen, Migrationen und Daten-Umzüge darauf ausführen, Bericht ausgeben, Backend und Frontend gegen die Kopie starten.
- Keine Änderungen an Endpunkten, Rechten oder Antwortformaten.

---

## 2.11.0 – 2026-11-17 (Shared 0.12.0)

### 🟢 Passwort-Wiederherstellung
- Main-Migration `004_account_recovery.sql`: `Users.recoveryMethod` (`'dm'` Standard – gilt automatisch für alle
  bestehenden Konten – oder `'email'`), `email` (bestätigt), `pendingEmail`, `passwordChangedAt`, Einmal-Passwort-Spalten;
  Tabelle `AccountTokens` (nur SHA-256-Hash der Link-Tokens).
- `POST /auth/register`: neue Felder `recoveryMethod`, `email`, `language` (`de`/`en`, Sprache der Mails). Bei `email`
  geht eine Bestätigungsmail raus. **Rolle `dm` verlangt `recoveryMethod: 'email'` (sonst 400).** Passwort mind. 8 Zeichen.
- `POST /auth/forgot-password` (`identifier` = Username oder E-Mail): antwortet **immer** 202; Mail nur an bestätigte Adressen.
- `POST /auth/reset-password` (`token`, `password`) und `POST /auth/verify-email` (`token`): 400 bei ungültigem/abgelaufenem Link.
- `GET /me`, `POST /auth/login`, `POST /auth/register`: neues Feld `recovery: { method, email, pendingEmail }`.
- `PATCH /me/recovery` (`currentPassword`, `method`, `email?`), `POST /me/recovery/resend`.
- **Einmal-Passwort vom DM:** `GET /campaigns/:id/account-recovery` (Spieler mit `method`, `canReset`) und
  `POST /campaigns/:id/players/:username/temporary-password` → `{ password, expiresAt }` (nur DM der Kampagne, nur Spieler
  mit Methode `dm`, nicht für Accounts mit Rolle `dm`; 409 sonst). Gilt 24 h und einmal, das alte Passwort bleibt gültig;
  Eintrag im Kampagnenprotokoll.
- Login mit Einmal-Passwort → `mustChangePassword: true`; das Token erlaubt nur `GET /me` und `POST /me/password`
  (`newPassword`, liefert `{ user, token }`), alle anderen Routen → 403 mit `code: 'password_change_required'`.

### 🟡 Sitzungen und Rate-Limits
- **Token, die vor der letzten Passwortänderung ausgestellt wurden, sind ungültig (401)**, ebenso Token gelöschter oder
  umbenannter Accounts (Prüfung bei jedem Request gegen `Users.passwordChangedAt`). `PATCH /me` mit neuem Passwort,
  Reset-Link und `POST /me/password` melden damit alle anderen Sitzungen ab. `PATCH /me` liefert wie bisher ein neues Token.
- `PATCH /me`: `newPassword` braucht mind. 8 Zeichen (leer = unverändert).
- Login-Rate-Limit: nur **Fehlversuche** zählen – 5 je IP + Username und 20 je IP in 15 Minuten (`.env`:
  `LOGIN_RATE_LIMIT_PER_ACCOUNT`, `LOGIN_RATE_LIMIT_PER_IP`, `LOGIN_RATE_WINDOW_MINUTES`); IPv6 je /64.
  „Passwort vergessen“ 5 je IP/Stunde, Link einlösen 20 je IP/15 min, Bestätigungsmail 3 je Account/Stunde.

### Konfiguration
- Neu in der `.env` (siehe `.env.example`): `FRONTEND_URL` (Links in Mails), `MAIL_TRANSPORT` (`smtp`/`outbox`/`none`),
  `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_OUTBOX_DIR`, Gültigkeiten.
  Ohne SMTP: Entwicklung schreibt Mails nach `mail-outbox/`, Produktion verschickt nichts (Warnung im Log).
- Test der Mail-Einrichtung: `npm run mail:test -- empfaenger@example.org`.
- `MAIL_FROM` = nur die Adresse (die `.env`-Auswertung schneidet `"Name" <adresse>` ab), Anzeigename über `MAIL_FROM_NAME`
  (Standard `APP_NAME`). Ohne gültige Adresse wird `SMTP_USER` genommen; der Envelope-Absender wird immer gesetzt.

- **Frontend (1.3.0):** Registrierung mit Methode, Seiten `/forgot-password`, `/reset-password`, `/verify-email`,
  Pflicht-Passwortwechsel nach Einmal-Passwort, Pflicht-E-Mail für DMs, Abschnitt im Profil, DM-Bereich in den Einstellungen.

---

## 2.10.0 – 2026-11-15 (Shared 0.11.0)

### 🟢 Quests: wer hat angenommen?
- Neue Spalte `Quests.acceptedBy` (Grimoire-Migration `009_quest_accepted_by.sql`, FK auf `Users.id`, `ON DELETE SET NULL`).
- Wird beim Anlegen/Ändern vom Backend gesetzt: **angenommen/erledigt** → bisheriger Annehmer, sonst der aufrufende User;
  **offen/abgelehnt** → null. Der Client schickt das Feld nicht.
- Antworten (`GET …/questboards`, `POST`/`PUT …/quests`): `acceptedBy: { username, name, image } | null`
  (Charaktername/-bild der Kampagne, sonst Username/Benutzerbild).

### 🟢 Crafting mit Menge
- `POST …/inventory/craft` nimmt `quantity` (1–99, Standard 1): Zutaten × Menge werden abgezogen, das Ergebnis × Menge
  abgelegt. Reichen die Zutaten nicht für die Menge → 400.

- **Frontend (1.2.0):** neue Werkbank (Crafting) und neues Questbrett.

---

## 2.9.0 – 2026-11-15 (Shared 0.10.0)

### 🟢 Einführung: gesehene Touren und gelesener Changelog je Account
- Neue Spalte `Users.onboarding` (Main-DB, JSON, Migration `main/003_user_onboarding.sql`).
- `GET /me/onboarding` → `{ completedTours: string[], lastSeenChangelog: string | null }`.
- `PATCH /me/onboarding` mit `{ completedTours?: string[], lastSeenChangelog?: string, resetTours?: boolean }`:
  `completedTours` werden **hinzugefügt** (nicht ersetzt), `resetTours` leert die Liste vorher, `lastSeenChangelog` ersetzt den Wert.
- Shared: `TOUR_IDS` (`dashboard`, `campaign`, `inventory`), `onboardingSchema`, `updateOnboardingSchema`, Typ `Onboarding`.
- **Frontend (1.1.0):** Einführungs-Touren (driver.js) mit „?“-Knopf und „Was ist neu?“ in der Kopfzeile.

---

## 2.8.0 – 2026-11-15 (Shared 0.8.0)

### 🔴 Spieler-Rechte: neues Format, eigene Tabellen, Ausnahmen je Rezept
- **Format** von `userPermissions` (in `GET /campaigns/:id` und `PUT /campaigns/:id`), weiterhin je Username:
  ```json
  { "anna": { "categories": { "<categoryId>": "none" }, "recipes": { "<recipeId>": "partial" },
              "canEditTracking": false, "canEditBestiary": false } }
  ```
  Vorher: flache Liste `{ <categoryId>: Stufe }` (die Häkchen führten zu 400). Schema: `playerPermissionsSchema` in
  `@tavern/shared/schemas`, Typ `PlayerPermissions` (ersetzt `UserPermissions`).
- **Ausnahmen je Rezept** (`recipes`): haben Vorrang vor der Kategorie, in beide Richtungen (Kategorie gesperrt, ein Rezept
  teilweise sichtbar – oder umgekehrt). Gilt für die Rezeptliste und fürs Crafting. `recipePermission(recipe, perms)` in
  `@tavern/shared` nimmt jetzt das Rezept (`id`, `categoryIds`) statt nur der Kategorie-IDs.
- **`canEditTracking`** wirkt: `PATCH /campaigns/:id/tracking` erlaubt DM **oder** Spieler mit dem Recht (sonst 403);
  die Sichtbarkeit (`visibility`) bleibt dabei unverändert (nur der DM).
- **`canEditBestiary`** wirkt: Spieler mit dem Recht dürfen auch **fremde** Monster/NPCs ändern und löschen.
- **Speicherung** in der Grimoire-DB (Migration `008_player_permissions.sql`): `PlayerPermissions`,
  `PlayerCategoryPermissions`, `PlayerRecipePermissions`, Schlüssel `Users.id` (je Spieler und Kampagne). Gelöschte
  Kategorien/Rezepte nehmen ihre Rechte per Kaskade mit, Username-Änderungen betreffen die Rechte nicht mehr.
- `PUT /campaigns/:id`: fehlt `userPermissions`, bleiben die Rechte unverändert; Spieler ohne Eintrag ebenso. Der DM wird
  übersprungen (hat immer alle Rechte), unbekannte Kategorien/Rezepte werden ignoriert. `GET` liefert den DM nicht mehr in
  `userPermissions`.
- **Umzug automatisch:** Die alten JSON-Rechte (`Campaigns.userPermissions`) werden beim ersten Zugriff auf die Grimoire-DB
  einmalig übernommen (Marker `data:008_player_permissions` in `_migrations`). Die Spalte bleibt vorerst erhalten.
- **Frontend (0.23.0):** Rechte-Reiter ohne DM, Häkchen speicherbar, neuer Abschnitt „Ausnahmen für einzelne Rezepte“;
  Tracker-Steuerung und Bestiarium-Buttons richten sich nach den Rechten.

---

## 2.7.0 – 2026-11-15

### 🟡 Bilder als Dateien statt in der Datenbank
- Alle Bilder (Rezepte, Monster, Notizen, Charakterbilder, Kampagnenbilder, Benutzerbilder) liegen als **WebP-Dateien**
  unter `UPLOAD_DIR` (neu in `.env`, Standard `uploads`). Die DB speichert nur den Schlüssel (`imageKey`,
  `characterImageKey`, `avatarKey`; Migrationen `main/002`, `grimoire/007`).
- Je Bild **zwei Varianten**: groß (Rezept/Monster 1024 px, Notiz/Kampagne 1600 px, Avatar/Charakter 512 px) und
  Vorschau (128–480 px). Vorschau per `&size=thumb` an der URL (gleiche Signatur).
- Neue Bild-URLs: `GET /api/images/f/<key>.webp?exp=&sig=[&size=thumb]` – liest die Datei direkt, **keine DB-Abfrage**
  mehr pro Bild; `Cache-Control: immutable` (Hash im Dateinamen). Der alte Pfad `/api/images/:kind/:grimoireId/:id` entfällt.
- **Benutzerbilder und Kampagnenbilder** kommen jetzt ebenfalls als signierte URL (vorher Data-URI in jeder Liste).
- Speichern unverändert: Data-URI = neu, URL/fehlt = unverändert, null = entfernen. Ersetzte/gelöschte Bilder werden
  als Dateien entfernt; kopierte Kampagnen bekommen eine eigene Kopie des Bildes.
- **Umzug der vorhandenen Bilder automatisch:** Benutzerbilder und Kampagnen ohne Grimoire beim Start, Grimoire-Inhalte
  und Kampagnenbilder beim ersten Zugriff auf die Grimoire-DB (idempotent). Die alten Base64-Spalten bleiben vorerst als
  Rückfallebene erhalten (neue Speichervorgänge leeren sie) und werden in einer späteren Version entfernt.
- **Deployment:** `UPLOAD_DIR` außerhalb des Deploy-Ordners anlegen (z. B. `/var/www/vhosts/<domain>/tavern-uploads`)
  und in die Backups aufnehmen.
- **Frontend (0.22.0):** nutzt die Vorschau (`thumbnailUrl()`) für Inventar, Crafting, Avatare und Kampagnenkarten;
  lädt beim Start `/me` neu (Benutzerbild-URL läuft ab).

---

## 2.6.0 – 2026-11-15 (Shared 0.7.0)

### 🟢 Charakterbild pro Kampagne
- Neue Spalte `Users.characterImage` (Grimoire-DB, Migration `006_character_image.sql`) – analog zu `characterName`.
- `PATCH /me`: neues Feld `characterImages: { [campaignId]: Data-URI | null | URL }` (Data-URI = neu, wird auf 256 px WebP
  verkleinert · null/"" = entfernen · URL/fehlt = unverändert).
- `GET /me/characters`: zusätzlich `characterImage` (signierte URL oder null).
- Spielerlisten (`invitedUsernames` in `GET /campaigns` und `GET /campaigns/:id`): zusätzlich `characterName` und
  `characterImage` dieser Kampagne.
- Logs (`GET …/sessions`, `…/sessions/:id/logs`, `…/logs/unassigned`): neues Feld `creator: { name, image }` –
  Charaktername/-bild, sonst Username/Benutzerbild.
- Bild-Endpunkt: neue Art `character` (`/api/images/character/:grimoireId/:userId`).
- **Frontend (0.21.0):** Bild je Kampagne im Profil-Dialog; Anzeige auf Kampagnenkarten, im Header der Kampagne,
  in den Inventar-Reitern des DM und im Kampagnenprotokoll (Fallback: Benutzerbild).

---

## 2.5.0 – 2026-11-15 (Shared 0.6.0)

### 🔴 Inventar-Items: `recipeIds` und `originalRecipeId` entfallen
- `recipeIds` hieß irreführend so, enthielt aber die **Eltern-Rezepte** (wo das Item Zutat ist) und wurde nirgends
  sinnvoll genutzt. Entfernt samt der Unterabfrage pro Item (`GROUP_CONCAT … RecipeComponents`) → Inventarlisten laden schneller.
- `originalRecipeId` war eine Kopie von `recipeId`. Entfernt; **`recipeId`** ist das einzige Feld (null = freies Item).
- **Frontend (0.20.0) ist angepasst.** Andere API-Nutzer: `originalRecipeId` → `recipeId`, `recipeIds` nicht mehr verfügbar.

### 🟡 `PUT …/inventory/items/:itemId` erhält Felder
- Rezept-Verknüpfung (`isCustom` folgt dem gespeicherten `recipeId`), `isTemporary`, `isCurrentBackpack`, `isLocked` und `value`
  bleiben erhalten, wenn sie im Body fehlen. Vorher wurde jedes bearbeitete Grimoire-Item zum freien Item
  (zählte dann z. B. nicht mehr fürs Crafting).

---

## 2.4.0 – 2026-11-15

### 🟡 Aktions-Logs zeigen Charakternamen
- Neue Log-Einträge (Inventar, Notizen, Questboards) speichern statt des Usernames einen Platzhalter `{{user:<id>}}`.
  `GET …/sessions`, `GET …/sessions/:id/logs` und `GET …/logs/unassigned` ersetzen ihn beim Abruf durch den
  **Charakternamen in dieser Kampagne**, ohne Charakternamen durch den Username. Spätere Namensänderungen gelten
  damit auch für ältere Einträge (ab 2.4.0). Einträge von vorher bleiben unverändert (Username als fester Text).
- Beim Löschen von Notizen bzw. Quests steht der Titel bzw. Name im Log statt der ID.
- **Frontend: keine Aktion nötig** – `message` kommt bereits aufgelöst an.

### 🟢 Logging
- Schwärzung sensibler Felder per Teilwort (`currentPassword`, `confirmPassword`, `refreshToken` … werden erfasst).
- Kaputtes JSON im Request: Log-Eintrag „Invalid JSON body“ ohne Ausschnitt des Bodies (die Node-Meldung kann Teile davon enthalten).
- Tests: Rechte für Monster/Notizen (`assertCanEditEntry`), Namensauflösung, Schwärzung.

---

## 2.3.0 – 2026-11-14

- 🟡 **Kein Item mehr auf einem belegten Slot:** `POST …/inventory/items` (und intern Teilen/Crafting) übernimmt eine
  `slotNumber` nur, wenn der Slot frei und innerhalb der Kapazität ist; sonst nächster freier Slot (ggf. temporär).
  Behebt überlagerte, unsichtbare Items im Gruppeninventar.
- 🟡 Mit `owner` (DM vergibt ins Hauptinventar eines Spielers) wird eine freie `slotNumber` jetzt übernommen
  (vorher immer verworfen).
- **Frontend (0.18.0):** In der DM-Ansicht legt „+“ in einem Spielerinventar das Item per `owner` an
  (vorher wurde der Spielername als Gruppeninventar geschickt → 400 „Unknown inventory“).

---

## 2.2.0 – 2026-11-14

### 🟡 Essen und Schlüssel teilen sich je einen Slot
- Im **Hauptinventar eines Spielers** liegen alle Essens-Items auf **einem gemeinsamen Slot**, ebenso alle Schlüssel
  (Erkennung: Rezept-Flag `isFood` bzw. `isFood`/`isKey` in Rezept- oder Item-Metadaten; Essen hat Vorrang).
  Gruppeninventare sind nicht betroffen.
- Ein einzelnes Essen/ein einzelner Schlüssel ist damit ein normaler Slot; bei mehreren zählt der gemeinsame Slot **einmal**.
- `GET …/inventory/players/:username/capacity` → `usedSlots` zählt eindeutige Slots.
- Neues Item, Crafting, Teilen und Übertragen ins Hauptinventar: Essen/Schlüssel landen im vorhandenen Beutel-Slot
  (auch wenn das Inventar sonst voll ist). `split` liefert den tatsächlichen Slot zurück.
- `move` im selben Hauptinventar: Wird ein Essens-Item/Schlüssel verschoben, wandert der **ganze Beutel**. Beim Tauschen
  wechselt die komplette Gruppe auf dem Ziel-Slot.
- Migration `grimoire/005_shared_food_and_key_slots.sql` führt bestehende Daten zusammen (kleinster Slot je Art und Spieler).
- **Frontend (0.15.0) ist angepasst:** einzelnes Item im Grid, mehrere → Sammel-Block „Nahrung“/„Schlüsselbund“ + Beutel.

---

## 2.1.0 – 2026-11-14

- 🟢 Keine API-Änderung. Test-Setup: `logs-test/` ist gitignored; das Frontend startet das Backend für E2E-Tests mit `.env.test` (Port 5101). Siehe `CLAUDE.md` → „Test-Datenbank / E2E“.
- Durch die E2E-Tests gefundene, noch offene Backend-Punkte (keine Änderung in dieser Version):
  - Rezept-Zutaten mit Bruch-Mengen (`"1/2"`) → 400 (`components.0.quantity: Expected number, received nan`).
  - `PUT /campaigns/:id` durch Nicht-DM → 404 statt 403.
  - ~~Belegte Slots: Backend zählt Essen und Schlüssel als eigene Slots, das Frontend nicht.~~ (2.2.0 behoben)

---

## 2.0.0 – 2026-11-14 🔴 Breaking: neue API-Struktur

Die API wurde vereinheitlicht. **Alle alten Pfade sind entfallen** (kein Übergang). Frontend 0.10.0 ist umgestellt.
Verbindlicher Vertrag: **`docs/openapi.json`** (bzw. Swagger UI unter `/api/docs`). Typen/Schemas: `@tavern/shared/schemas`.

### Grundregeln
- Kampagneninhalte: `/campaigns/:campaignId/…`. **Keine `grimoireId` mehr in der URL**, sie ergibt sich aus der Kampagne.
- Grimoire-Verwaltung: `/grimoires/:grimoireId/…` (Rezepte, Kategorien, Seltenheiten).
- Eigener Account: `/me` (kein Username mehr in der URL).
- `POST` = anlegen (201, optional mit Wunsch-`id`, 409 wenn vergeben) · `PUT /…/:id` = anlegen oder vollständig ersetzen · `PATCH` = Teiländerung · `DELETE` = 204.
- Antworten von `POST`/`PUT` enthalten das gespeicherte Objekt (statt `{ message }`).
- Kampagnen haben das Feld **`dmUsername`** (aktuell = `creatorUsername`); `isCampaignDm()` berücksichtigt es.

### Zuordnung alt → neu

| Alt (1.x) | Neu (2.0) |
|---|---|
| `GET /auth/check-username?username=` | `GET /auth/username-exists?username=` |
| `PUT /users/:username` (oldUsername, oldPassword, newUsername, characterData) | `PATCH /me` (`currentPassword`, `username?`, `newPassword?`, `avatar?`, `characterNames: { [campaignId]: name }`) → `{ user, token, failedGrimoires }` – **neues Token übernehmen** |
| `GET /users/character/:username` | `GET /me/characters` |
| – | `GET /me` |
| `GET /campaigns/users/:username` | `GET /campaigns` |
| `PUT /campaigns/:id` und `PUT /campaigns/:id/settings` | `PUT /campaigns/:campaignId` (alle Einstellungen, Body wie bisher `settings`) |
| `POST /campaigns/copy/:id` | `POST /campaigns/:campaignId/copy` |
| `GET /grimoires/single/:id/:dm`, `GET /grimoires/:campaignId` | `GET /campaigns/:campaignId/grimoire` (Rezepte gefiltert) |
| `GET /grimoires/:id/all/damagetypes` | `GET /campaigns/:campaignId/damage-types` |
| `GET /grimoires/user/all` | `GET /grimoires` |
| `GET /grimoires/single/:id` | `GET /grimoires/:grimoireId` (`connectionString` nur für den Ersteller) |
| `POST /grimoires` `{ id: <connection string>, name }` | `POST /grimoires` `{ name, connectionString, description? }` |
| `PUT /grimoires/:id` `{ connection_string }` | `PUT /grimoires/:grimoireId` `{ name, description?, connectionString? }` |
| `GET /recipes/:grimoireId` | entfallen → `GET /grimoires/:grimoireId` bzw. `GET /campaigns/:campaignId/grimoire` |
| `POST /recipes/:grimoireId` (Upsert) | `POST /grimoires/:grimoireId/recipes` · `PUT /grimoires/:grimoireId/recipes/:recipeId` |
| `DELETE /recipes/:g/:recipeId` | `DELETE /grimoires/:grimoireId/recipes/:recipeId` |
| `POST /categories/:g` · `DELETE /categories/:g/:id` · `DELETE /categories/:g/clear` | `POST /grimoires/:g/categories` · `PUT …/categories/:id` · `DELETE …/categories/:id` · `DELETE /grimoires/:g/categories` |
| Seltenheiten analog (`/rarities/...`) | `/grimoires/:g/rarities[/:id]` |
| `GET/POST /monsters/:g/:c`, `DELETE /monsters/:g/:monsterId` | `GET/POST /campaigns/:c/monsters`, `PUT/DELETE /campaigns/:c/monsters/:monsterId` |
| `GET/POST /notes/:g/:c`, `DELETE /notes/:g/:noteId/:c` | `GET/POST /campaigns/:c/notes`, `PUT/DELETE /campaigns/:c/notes/:noteId` |
| `GET/POST /quests/:g/:c`, `DELETE /quests/:g/:c/:boardId` | `GET/POST /campaigns/:c/questboards`, `DELETE /campaigns/:c/questboards/:boardId` |
| `POST/PUT /quests/quest/:g/:boardId`, `DELETE …/:questId` | `POST /campaigns/:c/questboards/:boardId/quests`, `PUT/DELETE …/quests/:questId` |
| `GET /sessions/all-with-details/:c/:g` | `GET /campaigns/:c/sessions` |
| `POST /sessions/:c/:g` · `PUT/DELETE /sessions/:sessionId/:g` | `POST /campaigns/:c/sessions` · `PUT/DELETE /campaigns/:c/sessions/:sessionId` |
| `PUT /sessions/note/:sessionId/:g` `{ id?, note }` | `PUT /campaigns/:c/sessions/:sessionId/note` `{ note }` |
| `GET /sessions/:sessionId/:g` | `GET /campaigns/:c/sessions/:sessionId/logs` |
| `GET /sessions/logs/:g/:c` | `GET /campaigns/:c/logs/unassigned` |
| `GET /inventories/:g/:c/default` | `GET /campaigns/:c/inventory` |
| `GET /inventories/:g/:c/:inventoryName` | `GET /campaigns/:c/inventory/groups/:groupName` |
| `GET /inventories/:g/:c/playerInventory/:player` | `GET /campaigns/:c/inventory/players/:username` |
| `GET /inventories/:g/:c/capacity/:player` | `GET /campaigns/:c/inventory/players/:username/capacity` |
| `GET/PUT /inventories/money/:g/:c` (Array bzw. Item-Objekt) | `GET/PUT /campaigns/:c/inventory/money` → `{ id, value }`, Body `{ value: "G,S,C" }` |
| `PUT /inventories/crafting/:g/:c` `{ recipeid }` | `POST /campaigns/:c/inventory/craft` `{ recipeId }` |
| `POST /inventories/:g/:c` | `POST /campaigns/:c/inventory/items` |
| `POST /inventories/:g/:c/:targetPlayer` | `POST /campaigns/:c/inventory/items` mit `owner: <username>` (nur DM) |
| `PUT /inventories/:g/:c/update` (Upsert) | `PUT /campaigns/:c/inventory/items/:itemId` (404, wenn es das Item nicht gibt) |
| `DELETE /inventories/:g/:c/:itemId` | `DELETE /campaigns/:c/inventory/items/:itemId` |
| `PUT …/:player/changeToItem` `{ itemId, newAmount }` | `PATCH /campaigns/:c/inventory/items/:itemId/quantity` `{ quantity }` |
| `PUT …/:inventoryName/:playerName/move` `[itemId, slot]` | `POST /campaigns/:c/inventory/items/:itemId/move` `{ target, slot? }` |
| `PUT …/:inventoryName/:playerName/split` `{ itemId, splitAmount }` | `POST /campaigns/:c/inventory/items/:itemId/split` `{ amount, target? }` |
| `PUT …/:player/backpack` `[itemId]` / `[0]` | `PUT /campaigns/:c/inventory/players/:username/backpack` `{ itemId \| null }` |

### Inventar: Ziel statt „inventoryName/playerName“-Magie
- `target` = `{ "kind": "player", "username": "…" }` (Hauptinventar, auch das eigene) oder `{ "kind": "group", "name": "…" }`.
  Die Sonderwerte `"none"`, `"default"` und `"nobody"` entfallen.
- `move` im selben Container braucht `slot` (verschieben/stapeln/tauschen). In einen anderen Container: stapeln oder nächster freier Slot.
  Antwort `{ result: moved | merged | swapped | stacked | transferred | unchanged, slot? }`.
- `split` ohne `target` legt den neuen Stapel im selben Container an.

### Weitere Änderungen
- 🟡 Validierung an die DB-Grenzen angepasst: Quest-`type` ∈ guild/personal/main/other, `status` ∈ accepted/done/declined/none, `reward` ≤ 150 Zeichen, Session-`name` ≤ 50, Rezept-`aliases` ≤ 255.
- 🟡 Sessions: `date` als `YYYY-MM-DD` senden (wird ohne Zeitzonenumrechnung gespeichert).
- 🟡 Token enthält keine `id` mehr (die Main-DB hat keine User-ID). Login-Antwort ohne `id`.
- 🟢 Swagger UI: `/api/docs`, OpenAPI-JSON: `/api/docs/openapi.json` (abschaltbar mit `API_DOCS=false`).

### Datenbank-Migrationen (neu)
- Migrationen für **Main-DB** (`migrations/main`, automatisch beim Start) und **Grimoire-DBs** (`migrations/grimoire`, beim ersten Zugriff).
- `000_baseline.sql` je DB = Live-Schema (No-Op auf bestehenden DBs). Neue Grimoires werden nur noch über Migrationen angelegt (kein doppelt gepflegtes Schema im Code mehr).
- **main/001:** Fremdschlüssel auf `Users.username` mit `ON UPDATE CASCADE`. **Behebt: Username-Änderung scheiterte** für jeden User mit Kampagnen/Grimoires.
- **Behebt:** Kampagne anlegen/kopieren schrieb die Spalten `sessionNotes`/`sessionNotesDate`, die es in der Live-Grimoire-DB nicht gibt → Fehler.
- Neue `.env`-Werte: `DB_MIGRATE_ON_START` (true), `API_DOCS` (true).

---

## 1.5.0 – 2026-11-14

### Rezept-Rechte serverseitig (P0 6)
- 🟡 Spieler bekommen Rezepte **gefiltert** nach den Rechten ihrer Kampagne (`Campaigns.userPermissions[username][categoryId]`):
  - `none` → Rezept fehlt in der Antwort
  - `partial` → `description: ''`, `components: []`
  - `secretDescription` ist für Spieler immer `null`
  - Regel wie bisher im Frontend: strengste Kategorie gewinnt, ohne Eintrag `full` (`recipePermission()` in `@tavern/shared`).
- 🟢 Jedes Rezept hat das neue Feld **`permissionLevel`** (`full` | `partial`). Editoren (Grimoire-Ersteller, DM einer Kampagne des Grimoires) bekommen alles mit `full`.
- 🟢 `GET /grimoires/single/:id/:dm?campaignId=…`, `GET /recipes/:grimoireId?campaignId=…`: Mit `campaignId` gelten die Rechte dieser Kampagne.
  Ohne `campaignId` gilt die großzügigste Stufe über alle Kampagnen des Spielers mit diesem Grimoire.
  **Aktion (im Frontend 0.9.0 erledigt):** Spieler-Aufruf mit `campaignId`.
- 🟡 Crafting verlangt für Spieler die Stufe `full` für das Rezept → sonst **403** `You do not know this recipe well enough to craft it.`

### Bilder als signierte URLs (Bild-Endpunkt)
- 🟡 In Listen enthält `image` **keine Base64-Daten mehr**, sondern eine signierte URL (oder `null`/`''`):
  Rezepte (alle Grimoire-/Rezept-Endpunkte), Inventar-Items (Rezeptbild), Monster, Notizen.
  Format: `<PUBLIC_URL>/api/images/<recipe|monster|note>/<grimoireId>/<id>?v=<hash>&exp=<unix>&sig=<…>`.
  Die URL funktioniert **ohne Bearer-Token** (direkt in `<img src>`), gilt 24–48 Stunden und bleibt innerhalb eines UTC-Tages gleich (Browser-Cache).
  Nach Ablauf liefert der Endpunkt **403**. Die Daten neu laden, dann gibt es neue URLs.
- 🟢 Neu: `GET /api/images/:kind/:grimoireId/:id` liefert das Bild binär (`Content-Type` image/webp|png|jpeg|gif|avif, kein SVG).
- 🟡 Speichern (`POST /recipes`, `/monsters`, `/notes`): `image` als **Data-URI** = neues Bild, **`null`/`""`** = entfernen,
  **URL oder Feld fehlt** = unverändert. Die Bild-URL kann also einfach mit zurückgeschickt werden.
  Gleiches gilt jetzt für `PUT /campaigns/:id` (vorher wurde dort eine URL als Bild gespeichert).
- 🟡 Monster- und Notizbilder werden beim Speichern verkleinert (max. 800 bzw. 1000 px, WebP) wie schon bei den Rezepten.
- 🟢 Antworten von `POST /recipes|monsters|notes` enthalten die Bild-URL statt der Base64-Daten.
- Kampagnenbilder und Avatare bleiben vorerst Data-URIs (klein, wenige Einträge).

### Eingabe-Validierung (zod)
- 🟡 Alle schreibenden Endpunkte prüfen den Body mit Schemas aus **`@tavern/shared/schemas`** (auch im Frontend nutzbar).
  Fehler → **400** `{ error: "Invalid request: <feld>: <meldung>; …", requestId }`.
  Pflichtfelder wie bisher (z. B. `name`, `title`, `cityName`, Session `name` + `date`); Zahlen dürfen als String kommen (`"3"`).
  Unbekannte Zusatzfelder werden durchgelassen.
- 🟡 `invitedUsernames` (Kampagne anlegen/Settings) akzeptiert Strings **oder** `{ username }`-Objekte.
- 🟡 `userPermissions` in den Settings muss die Form `{ [username]: { [categoryId]: 'full'|'partial'|'none' } }` haben.

### Inventar
- 🟢 Neu: `GET /inventories/:grimoireId/:campaignId/capacity/:playerName` → `{ capacity: number | null, freeMode, usedSlots, backpackSlots }`
  (DM oder der Spieler selbst; `capacity` null = Modus „free“). Für die Größe fremder Inventare in der DM-Ansicht (P1 29).

### Body-Limits
- 🟡 Das große Limit (`BODY_LIMIT`, 20 MB) gilt nur noch für Routen mit Bild-Upload (`/campaigns`, `/recipes`, `/notes`, `/monsters`, `/users`, `/auth/register`).
  Alle anderen: `BODY_LIMIT_DEFAULT` (1 MB) → darüber **413**. Session-Notizen enthalten keine Bilder.

### Konfiguration (`.env`)
- 🟢 `BODY_LIMIT_DEFAULT` (1mb), `PUBLIC_URL` (öffentliche Backend-URL für Bild-URLs; leer = aus dem Host-Header).

### Intern
- Tests: `npm test` (Vitest + Supertest, ohne echte DB; Pool-Manager gemockt). 44 Tests: Rechte, Inventar-Logik, API, Bilder, Body-Limits.
- `src/app.ts` (Express-App) getrennt von `src/index.ts` (Serverstart).

---

## 1.4.0 – 2026-11-13

### Rechte: DM der Kampagne statt globaler Rolle
Der **DM einer Kampagne ist ihr Ersteller** (`creatorUsername`). Die Regel steht an einer Stelle:
`isCampaignDm(campaign, username)` bzw. `campaignDmUsername(campaign)` in `@tavern/shared`.
Die DM-Rolle soll später übertragbar werden. Dann ändert sich nur diese Funktion bzw. das Feld dahinter.
**Frontend: DM-Prüfungen immer über `isCampaignDm()`, nie über `user.role === 'dm'`.**
Die globale Rolle `dm` entscheidet nur noch, wer **Kampagnen und Grimoires anlegen** darf.

| Bereich | Lesen | Anlegen | Ändern / Löschen |
|---|---|---|---|
| Rezepte, Kategorien, Seltenheiten | Mitglieder einer Kampagne des Grimoires | Grimoire-Ersteller oder DM einer Kampagne mit diesem Grimoire | wie Anlegen |
| Monster/NPCs | Mitglieder | alle Mitglieder | Ersteller des Eintrags oder DM |
| Notizen | Mitglieder | alle Mitglieder | Ersteller der Notiz oder DM (vorher: nur Ersteller) |
| Questboards / Quests | Mitglieder | alle Mitglieder | alle Mitglieder (unverändert offen, P1 31) |
| Sessions, Session-Notizen | Mitglieder | **nur DM** | **nur DM** |
| Inventar: eigene Items, Gruppeninventare | Mitglieder | Mitglieder | Besitzer bzw. bei Gruppeninventaren alle Mitglieder; DM alles |
| Inventar: fremdes Spielerinventar ansehen (`playerInventory`) | **Spieler selbst oder DM** | – | – |
| Inventar: Item an Spieler vergeben (`POST /inventories/:g/:c/:targetPlayer`) | – | **nur DM** | – |
| Rucksack wechseln (`.../:playerName/backpack`) | – | – | Spieler selbst oder DM |
| Kampagne bearbeiten/löschen/kopieren, Settings, Tracking | – | – | DM der Kampagne (globale Rolle nicht mehr nötig) |
| Grimoire anlegen (`POST /grimoires`) | – | **nur Accounts mit Rolle `dm`** (vorher: jeder) | – |

- 🟡 Alle kampagnenbezogenen Routen prüfen jetzt, ob die `campaignId` zur `grimoireId` in der URL passt
  (sonst **403**) und ob der User Mitglied ist (sonst **404** `Campaign not found or access denied.`).
- 🟡 Routen ohne `campaignId` in der URL (`/sessions/:sessionId/:grimoireId`, `/quests/quest/:grimoireId/:boardId`,
  `DELETE /monsters/:grimoireId/:monsterId`) ermitteln die Kampagne über den Datensatz. Fremde Kampagnen sind gesperrt.
- 🟡 Upserts von Notizen und Monstern mit fremder `id` (andere Kampagne oder anderer Ersteller) → **403**.

### Inventar
- 🟡 **Eine Kapazitätsberechnung für alle Routen.** Spielerinventar: Modus `free` = unbegrenzt, sonst `defaultSize` + Rucksack-Slots.
  Gruppeninventar: `additionalInventories[].size`. Der aktive Rucksack (Slot -1) und das Geld-Item zählen nicht als belegter Slot.
  Behebt: Verschieben nach `"default"` meldete im Modus `free` „Target inventory full“, und belegte Sonder-Slots verkleinerten die Kapazität um 1–2.
- 🟡 **Gruppeninventare sind gemeinsam**: freie Slots und Stapel werden über alle Items des Gruppeninventars berechnet,
  unabhängig vom `userId` des Items. Vorher konnten zwei Spieler denselben Slot belegen.
- 🟡 Schreibende Zugriffe auf ein **Gruppeninventar müssen einen Namen aus `inventorySettings.additionalInventories` nutzen**,
  sonst **400** `Unknown inventory "<name>"`.
  **Aktion (im Frontend 0.8.0 erledigt):** In der DM-Ansicht sind Spielerinventare *keine* Gruppeninventare.
  Verschieben/Teilen dort mit `inventoryName = "none"` und `playerName = <Spieler>` aufrufen.
- 🟡 `move` ins eigene Hauptinventar: `inventoryName = "default"` (nicht leer). Ein leerer Name erzeugt `//` in der URL → 404.
- 🟡 `move` des **aktiven Rucksacks** in einen anderen Container → **400** (erst ablegen).
- 🟡 Crafting zählt Zutaten über **alle Stapel** im Hauptinventar (vorher nur der erste Stapel).
- 🟡 Validierung: `quantity`, `newAmount`, `splitAmount` müssen positive Ganzzahlen sein, `newSlot` beim Verschieben im selben Container eine Ganzzahl ≥ 0,
  Geld `value` muss `"G,S,C"` mit Ganzzahlen ≥ 0 sein → sonst **400**.
- 🟡 `changeToItem`, `DELETE` und `PUT .../update` prüfen den **Besitzer des Items** (Besitzer, Gruppeninventar oder DM).
  Der DM kann damit Items in Spielerinventaren ändern. `playerName` in `changeToItem` wird nur noch aus Kompatibilität mitgeschickt.

### Sessions
- 🟢 `GET /sessions/all-with-details/:campaignId/:grimoireId` braucht 3 Abfragen statt 2 pro Session (Antwortformat unverändert).
- 🟡 `POST` und `PUT` brauchen `name` und `date` → sonst **400**.

### Fehlerformat
- 🟡 Alle Fehler haben jetzt das Format `{ error, requestId }` (`ApiErrorBody` in `@tavern/shared`), auch die bisherigen
  Sonderfälle in Inventar/Crafting (`{ message }`) und `res.send('…')`-Texte.
  Frontend: `ApiError` aus `lib/api-error.ts` (`err.message`, `err.status`, `err.requestId`).
- 🟢 Neuer Status **429** bei zu vielen Login-/Registrierungsversuchen (Standard: 30 pro 15 Min. und IP).

### Konfiguration (`.env`)
- 🟢 `DB_POOL_SIZE` (10), `GRIMOIRE_POOL_SIZE` (5), `GRIMOIRE_DB_HOSTS` (optionale Host-Allowlist für Grimoire-DBs),
  `AUTH_RATE_LIMIT` (30), `AUTH_RATE_WINDOW_MINUTES` (15).

### Intern (ohne API-Änderung)
- `withTransaction()` (`src/db.ts`) ersetzt die kopierten begin/commit/rollback-Blöcke.
- `campaignContext()` / `requireCampaignDm` / `requireGrimoireEditor` (`src/campaignAccess.ts`) als Middleware.
- Inventar-Logik in `src/services/inventory.ts`.
- Grimoire-Pools laufen ohne `multipleStatements`, nur die Migrationen nutzen eine eigene Verbindung damit.

---

## 1.3.0 – 2026-11-12
Ausgangsstand der neuen Projektstruktur (siehe `../CLAUDE.md`, Abschnitt 0). Ab hier werden Änderungen protokolliert.
