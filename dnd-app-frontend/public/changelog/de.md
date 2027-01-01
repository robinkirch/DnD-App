<!--
  Changelog für Nutzer („Was ist neu?“ in der Kopfzeile). Neueste Version oben.
  Je Tag genau ein Eintrag mit der höchsten Version des Tages: Kommt am selben Tag etwas dazu, hier ergänzen und die Nummer anheben.
  Format je Version: "## <version> – <datum>", darunter Markdown (Listen, **fett**, Links).
  Englische Fassung: en.md (gleiche Versionen pflegen). Fehlt sie, wird diese Datei angezeigt.
-->

## 1.113.0 – 2027-01-01

### Neu
- **Reiter „Chronik“ mit Dokumenten:** Der Reiter „Protokoll“ heißt jetzt „Chronik“ und hat drei Bereiche: Sessions, Dokumente und Meine Notiz.
- **Gemeinsame Dokumente:** Spieler legen beliebig viele Dokumente an und schreiben gleichzeitig darin; du siehst, wer gerade mitschreibt und wo sein Cursor steht (in seiner Würfelfarbe). Jeder Spieler darf jedes Dokument umbenennen, löschen und für den Spielleiter freigeben oder verbergen (neue Dokumente sind freigegeben). Der Spielleiter liest und schreibt in freigegebenen Dokumenten mit. Verweise auf Rezepte, Monster, Notizen, Quests und Spieler fügst du wie in den Session-Notizen ein.
- **Versionen:** Nach 10 Minuten Schreiben oder 10 Minuten Pause wird ein Stand gespeichert; die Stände der letzten drei Tage mit Änderungen bleiben. Jeder, der schreiben darf, kann einen älteren Stand ansehen und zurückholen.
- **Meine Notiz:** Jeder Spieler hat eine private Notiz, die niemand sonst sieht, auch der Spielleiter nicht.
- **Am Kartentisch:** Der linke Beistelltisch ist größer geworden. Neben dem Buch liegen dort ein Stapel Pergamentblätter mit Feder für die gemeinsamen Dokumente und ein Büchlein mit Schloss für deine Notiz; ein Klick öffnet das Fenster mit der Auswahl. Auf dem Handy, wo es keinen Tisch gibt, öffnet es ein Knopf oben.
- Der Spielleiter kann Dokumente und Meine Notiz wie die anderen Bereiche für Spieler ausblenden.

## 1.111.0 – 2026-12-31

### Neu
- **Verborgene Notizen (Spielleiter):** Notizen lassen sich jetzt wie Questbretter vor den Spielern verbergen: beim Anlegen mit „Verborgen anlegen“, später mit dem Auge an der Notiz oder dem Schalter „Für Spieler sichtbar“ im Bearbeiten-Dialog, „Jetzt aufdecken“ macht sie mit einem Klick sichtbar. Verborgene Notizen sind blass und als „Nur DM“ markiert, die Filterleiste hat dafür „Sichtbarkeit“. Spieler sehen sie nirgends, auch nicht im Buch am Kartentisch, in Kartenmarkierungen oder als Verweis. Ins Protokoll kommt nur das Aufdecken.

### Behoben
- **Monster bekannt machen:** Macht der Spielleiter ein Monster aus der Monstersammlung den Spielern bekannt, wählt er jetzt, was ins Bestiarium kommt: Bild, Trefferpunkte, Resistenzen/Immunitäten/Verwundbarkeiten und die Beschreibung (der Wertekasten mit Werten, Merkmalen und Aktionen). Anfangs ist nur das Bild ausgewählt. Die Notizen des Spielleiters bleiben immer draußen, und hat das Monster einen Decknamen, steht in den Texten dieser statt des echten Namens.

## 1.109.0 – 2026-12-30

### Neu
- **Verborgene Questbretter und Aushänge (Spielleiter):** Ein Auge am Reiter eines Questbretts verbirgt es vor den Spielern oder deckt es auf, beim Anlegen gibt es „Verborgen anlegen“. Im Aushang schaltet „Für Spieler sichtbar“ einen einzelnen Auftrag um, „Jetzt aushängen“ macht ihn mit einem Klick sichtbar. Verborgenes ist blass und als „Nur DM“ markiert; Spieler sehen es weder am Brett noch auf der Karte oder im Protokoll. Erst das Aufdecken erscheint im Protokoll. Anlegen dürfen weiterhin alle.
- **Positive Zustände:** Neben den negativen gibt es jetzt auch positive Zustände wie Gesegnet, Beschleunigt, Inspiriert, Ausweichend, Versteckt, Kampfrausch, Heldenmut, Schild des Glaubens, Zuflucht, Vergrößert, Fliegend und Schutz vor Gut und Böse; Unsichtbar und Konzentriert zählen jetzt dazu. Auf der Karte stehen die negativen links an der Figur, die positiven rechts (mit goldenem Rand). Im Kampfbrett, auf den Schildern und im Charakterbogen sind beide getrennt. Einen selbst eingetippten Zustand markierst du beim Anlegen als positiv oder negativ. Für bestehende D&D-Kampagnen braucht es das Vorlagen-Update.
- **Alle Zauber im Vorlagen-Builder:** Im Schritt „Listen“ öffnet „Zauber ansehen und bearbeiten“ die ganze Zauberliste mit Suche und Filtern nach Grad und Klasse. In eigenen Vorlagen kannst du Zauber dort ändern, neu anlegen und löschen; mitgelieferte Vorlagen lassen sich nur ansehen.
- **Zauber-Übersicht für den Spielleiter:** Im Reiter „Charakter“ gibt es den Unterreiter „Zauber“ mit allen Zaubern der Kampagne zum Nachschlagen, eigene Zauber sind gekennzeichnet. Spieler sehen ihn nicht.
- **Waffenloser Schlag:** Unter „Im Kampf → Kann jeder → Angriff“ stehen jetzt Treffer- und Schadenswurf für einen waffenlosen Schlag, für alle Klassen. Mönche würfeln ihren Kampfkunst-Würfel (mit Stärke oder Geschicklichkeit), Kneipenschläger und Drachenhaut 1W4, der Kampfstil Waffenloser Kampf 1W6 bzw. 1W8 mit freien Händen, alle anderen 1 + Stärke. Im Kampf zählt der Wurf wie ein Waffenangriff. Für bestehende Kampagnen braucht es das Vorlagen-Update.
- **Eigene Merkmale und Aktionen (Spielleiter):** Unter „Im Kampf“ legst du mit „+“ neben Aktion, Bonusaktion oder Reaktion direkt eine eigene an, bei den Merkmalen mit „Eigenes Merkmal“. Jede kann bis zu vier Würfe haben: einen Wurf aus dem Bogen (z. B. Athletik) oder eigene Würfel wie `1d6+{mod(str)}`. Die Würfelknöpfe stehen direkt am Eintrag.
- **„Kann jeder“ mit Würfen:** Verstecken, Suchen, Studieren, Beeinflussen und Helfen zeigen die passenden Fertigkeiten als Würfelknöpfe, nach den Regeln von 2024 bzw. 2014. Gelegenheitsangriff und Zweite leichte Waffe heben deine passenden ausgerüsteten Waffen hervor, auch im zugeklappten Bereich. Für bestehende Kampagnen braucht es das Vorlagen-Update.
- **Ausrüsten per Ziehen:** Ziehe einen Gegenstand aus dem Inventar direkt auf einen Ausrüstungsplatz. Während du ziehst, leuchten die Plätze auf, auf die er passt. Liegt dort schon etwas, wird es abgelegt.

### Verbessert
- **Vielseitige Waffen:** Ist die zweite Hand belegt, verschwindet der zweihändige Angriff nicht mehr, sondern ist ausgegraut. Das Fragezeichen dahinter sagt, was die Hand belegt.
- **„Anwenden“ im Kampf:** Der Knopf bleibt nach dem Anwenden klickbar, und die Aktion wird nicht mehr durchgestrichen oder ausgegraut. Ob sie verbraucht ist, steht daneben.
- **„Im Kampf“ übersichtlicher:** Jede Aktion ist in Angriffe, Merkmale, Zaubertricks und Zauber unterteilt, jeweils mit Anzahl und einzeln zuklappbar. Angriffe, Merkmale und Zaubertricks sind anfangs offen, die Zauber zu. Leere Bereiche erscheinen gar nicht. Gilt im Bogen und im Fenster der Kampfleiste.
- **Zauberknöpfe in Designfarbe:** „Schaden“ und „Wirken“ an den Zaubern sowie die Zauberplatz-Punkte waren immer rot; sie haben jetzt die Farbe deines Designs wie die übrigen Knöpfe.
- **Ausgerüstetes zählt nicht zum Inventar:** Ausgerüstete Gegenstände bleiben im Inventar sichtbar (blau umrandet mit Schild), zählen aber nicht mehr zu Plätzen oder Tragegewicht. Legst du sie ab, zählen sie wieder.

### Behoben
- **Fortschritt mit Meilensteinen:** Stellt man eine Spur im Vorlagen-Builder von EP auf Meilensteine um, zeigte der Bogen weiter EP an (oder „0“, wenn der EP-Wert gelöscht war). Jetzt zählt nur noch, was zur gewählten Art gehört.
- **Ziehen im Inventar:** Ablegen traf kurz nach Beginn des Ziehens manchmal den Platz daneben, und nach einem abgebrochenen Ziehen (z. B. mit Esc) blieben die Felder „Verschieben nach …“ oben offen.

## 1.102.1 – 2026-12-29

### Neu
- **Neue Spielvorlage „D&D 5e (2014)“:** Klassen nach den Regeln von 2014 (Unterklasse z. B. beim Kleriker schon ab Stufe 1, beim Magier ab Stufe 2), Völker mit Untervölkern (Hügelzwerg, Hochelf …), deren Attributserhöhung vom Volk kommt, und Hintergründe aus dem Spielerhandbuch 2014. Bei Stufe 4, 8, 12, 16 und 19 wählst du weiter zwischen Attributserhöhung und Talent. Dazu alle Unterklassen aus dem Spielerhandbuch 2014, Xanathar und Tasha mit ihren Stufen von 2014 (z. B. Göttlicher Schlag des Klerikers auf Stufe 8). Die Zauber sind die Fassung von 2024. Dazu die Talente von 2014: alle aus dem Spielerhandbuch 2014, die Volkstalente aus Xanathar (z. B. Orkische Wut nur für Halborks) und die Talente aus Tasha, ohne Stufenvoraussetzung, damit der Variante-Mensch schon auf Stufe 1 eines wählen kann.
- **Waffen- und Rüstungsübungen:** Der D&D-Bogen kennt jetzt Waffenübungen (z. B. Kriegswaffen, Langbogen) und Rüstungsübungen. Sie kommen automatisch aus Klasse, Unterklasse und Talenten, weitere trägst du selbst ein. Ohne Übung zählt der Übungsbonus beim Angriff nicht, ein Schild gibt keine Rüstungsklasse, und bei Rüstung steht ein Hinweis. Ungeübte Ausrüstung ist gelb markiert, der Grund steht im Tooltip. Für bestehende Kampagnen braucht es das Vorlagen-Update.
- **Übung am Gegenstand (Spielleiter):** In den Systemwerten legst du fest, wann ein Charakter mit dem Gegenstand geübt ist, und ob Modifikatoren nur mit oder nur ohne Übung wirken. Schon importierte Waffen und Rüstungen aus den Paketen werden umgestellt.
- **Import aus D&D Beyond:** übernimmt auch Waffen- und Rüstungsübungen.
- **Bogen-Layout mit Bändern (Spielleiter):** Im Vorlagen-Builder besteht der Charakterbogen jetzt aus Bändern untereinander. Jedes Band hat eigene Spalten: drei gleich breite, breit links und schmal rechts, umgekehrt oder eine über die ganze Breite. So passen z. B. alle Attribute in eine Zeile, oder die Rettungswürfe nehmen zwei Drittel der Breite ein. Bestehende Bögen bleiben, wie sie sind.
- **Darstellung und Größe je Block (Spielleiter):** Jeder Block hat die Größen S, M und L. Wertelisten gibt es als Tabelle, Kacheln oder kompakt (kleine Pillen nebeneinander), Listen wie Rettungswürfe und Fertigkeiten als Tabelle oder kompakt, Attribute als Kacheln oder in einer Zeile und Trefferpunkte groß oder kompakt in einer Zeile.
- **Zauber und Ladungen an Gegenständen (Spielleiter):** In den Systemwerten eines Gegenstands legst du Ladungen fest (z. B. 7, nach einer langen Rast kommen 1W6+1 zurück) und welche Zauber er mitbringt. Je Zauber wählst du, ob er Ladungen kostet, nichts kostet oder einen Zauberplatz des Charakters braucht, auf welchem Grad er wirkt (oder wie beim Zauber selbst), ob ein höherer Grad für mehr Ladungen geht, und ob SG und Zauberangriff fest sind oder vom Charakter kommen.
- **Zauber vom Gegenstand im Bogen:** Solange der Gegenstand ausgerüstet ist, stehen seine Zauber unter der Zauberliste in einer eigenen Gruppe mit den Ladungen und unter „Im Kampf“ bei der passenden Aktion. Wirken zieht die Ladungen ab, mit „−“ und „+“ setzt du sie von Hand (z. B. „im Morgengrauen“). Am Ausrüstungsplatz steht, wie viele Ladungen übrig sind.
- **Auswahl statt Tippen:** Im Boni-Menü und bei den Modifikatoren eines Gegenstands suchst du Sprachen, Resistenzen, Zustände, Merkmale, Vorteil/Nachteil sowie Zauber und Zauberlisten für den Zauberzugang aus einer Liste, statt Schlüssel wie „#feuerball“ einzutippen.
- **Typ an Waffen und Rüstungen:** Im Ausrüstungsplatz und in der Auswahl beim Ausrüsten steht unter dem Namen die Art (z. B. „Kriegswaffen (Nahkampf)“, „Schwere Rüstungen“) und die Eigenschaften (z. B. „Finesse, Leicht“ oder „RK 16, Stärke 13, Nachteil auf Heimlichkeit“). Im Platz ist der Text gekürzt, mit der Maus darüber siehst du ihn ganz.
- **Was ein Gegenstand verändert:** Fährst du im Charakterbogen über einen ausgerüsteten Gegenstand, leuchten alle Werte auf, die er beeinflusst, z. B. beim Kettenpanzer Rüstungsklasse, Bewegung und Heimlichkeit.

### Verbessert
- **Hinweis, wenn 3D-Würfel nicht laufen:** Kann ein Gerät die 3D-Würfel nicht anzeigen (z. B. ohne Hardwarebeschleunigung), steht über dem Würfelknopf ein Hinweis mit Tipps zum Aufklappen. Die Ergebnisse kommen trotzdem an. Können neue Würfe gerade nicht geladen werden (z. B. ohne Internet), steht dort ebenfalls ein Hinweis.
- **Charakter-Import:** Unter den Fertigkeiten steht ein Hinweis, den Übungsbonus zu prüfen (Übung und Expertise kommen nur bei zugeordneten Fertigkeiten an). Die leichte Armbrust („Crossbow, Light“) und vollständig aufgezählte Rüstungsgruppen werden jetzt als Übung erkannt.
- **Herleitung über mehrere Stufen:** Fährst du über einen Wert, zeigt der Tooltip auch die Werte, aus denen er sich zusammensetzt, und was diese verändert, z. B. „Rüstungsklasse = RK-Basis 16 (Kettenpanzer setzt 16) + RK-Bonus 0“.
- **Nachteil sichtbar:** Würfelt eine Fertigkeit mit Nachteil (z. B. Heimlichkeit in schwerer Rüstung), steht das vor dem Wert, mit dem Grund im Tooltip.

### Behoben
- **Würfel bei falscher Geräteuhr:** Geht die Uhr eines Geräts vor, sah es bisher keine Würfel. Das Alter eines Wurfs wird jetzt nach der Zeit des Servers berechnet.
- **Liste in zwei Spalten:** Der Schalter „Zwei Spalten“ bei Listen im Bogen-Layout wirkt jetzt, sobald der Block breit genug ist.
- **Vielseitige Waffen:** Den Angriff „Zweihändig“ (z. B. Langschwert, Kriegshammer, Kampfstab) gibt es nur noch, solange die Nebenhand frei ist. Mit Schild oder zweiter Waffe bleibt der einhändige Angriff.

## 1.97.0 – 2026-12-28

### Neu
- **Ausrüstung nach Kategorie (Spielleiter):** Auf welchen Platz ein Gegenstand darf, hängt jetzt an seiner Kategorie: Waffen in die Haupt- oder Nebenhand, Schilde in die Nebenhand, Ringe an die Ringplätze, Stiefel an die Füße und so weiter. Die Spielvorlage bringt das mit, in den Kampagnen-Einstellungen unter „Inventar“ legst du je Platz eigene Kategorien oder einzelne Gegenstände fest. Im Vorlagen-Builder steht die Zuordnung bei den Ausrüstungsplätzen.
- **Werte gelten in jeder Vorlage:** Bonus, Schaden, Rüstungsklasse und Gewicht eines Gegenstands stehen einmal am Gegenstand und gelten auch in kopierten oder eigenen Spielvorlagen.
- **Hilfe zu JSON-Dateien (Spielleiter):** Neben jedem JSON-Import (eigenes Item-Paket, Spielvorlage, Zauber im Vorlagen-Builder und in der Zauberverwaltung) erklärt ein kleines Fragezeichen das Dateiformat Feld für Feld und zeigt eine Beispieldatei, die du kopieren oder herunterladen und direkt importieren kannst.
- **Magische Waffen und Rüstungen einzeln (Spielleiter):** Die Item-Pakete „Waffen“ und „Rüstungen & Schilde“ enthalten jetzt jede magische Variante als eigenes Item, z. B. „Langschwert +1“ bis „+3“, „Flammenzunge (Langschwert)“ oder „Kettenpanzer der Resistenz (Feuer)“. Bonus, Zusatzschaden, Rüstungsklasse und Resistenzen werden im Charakterbogen mitgerechnet. Die allgemeinen Einträge wie „Waffe +1“ sind aus dem Paket „Magische Gegenstände“ entfernt.
- **Größerer Item-Import (Spielleiter):** Der Import-Dialog im Grimoire ist breiter, die Tabelle viel höher. Du kannst suchen (auch nach englischen Namen), nach Kategorie, Seltenheit und Auswahl filtern, nach jeder Spalte sortieren und alle angezeigten Items auf einmal an- oder abwählen. Neue Spalten: Seltenheit, Grundform, Wert und Gewicht.
- **Beutel auf- und zuklappen:** Beutel sind zugeklappt und zeigen nur Name und Füllstand. Ein Klick auf den Namen klappt sie auf. Aufgeklappt siehst du zwei Reihen Plätze, liegt etwas weiter hinten, bis dorthin und noch fünf freie dahinter.
- **Tabellenansicht je Beutel:** Über das Symbol rechts im aufgeklappten Beutel wechselst du zwischen Raster und Tabelle (Name, Menge, Seltenheit, im Gewichtsmodus das Gewicht). In der Tabelle öffnet ein Rechtsklick dasselbe Menü wie im Raster.
- **NPC-Pakete (Spielleiter):** In der Monstersammlung gibt es zwei neue Pakete zum Importieren: alle 23 NPCs aus „Volo's Guide to Monsters“ (Magierschulen, Hexenmeister, Bogenschütze, Meisterdieb, Kriegsherr …) und „NPCs & Tiere für den Alltag“ mit Wirt, Händler, Schmied, Bauer, Soldat, Offizier, Hund, Nutztieren und mehr. Sie haben noch keine Bilder, sondern passende Symbole.
- **Rezept-Ausnahmen für mehrere Spieler (Spielleiter):** Unter „Grimoire & Spieler“ führt „Rezept-Ausnahmen festlegen“ in drei Schritten durch: Spieler wählen, Einträge in einer durchsuchbaren und filterbaren Tabelle anhaken, Zugriffsstufe wählen. Die Tabelle zeigt, welche Ausnahmen die gewählten Spieler schon haben. Die Ausnahme gilt vor der Kategorie und bleibt, wenn du die Kategorie später änderst. Die bisherige Ausnahmeliste je Spieler entfällt.
- **Aktuelles Datum in den Einstellungen (Spielleiter):** Unter „Kalender“ stellst du Tag, Monat und Jahr der Kampagne direkt ein, statt im Tracker Tag für Tag weiterzuschalten.

### Behoben
- **Waffen ausrüsten:** In Kampagnen mit einer kopierten Spielvorlage ließen sich Waffen und Rüstungen nicht ausrüsten. Das geht jetzt.
- **Charakter-Import:** Der Import aus D&D Beyond überschreibt den Charakternamen nicht mehr. Nur wer noch keinen hat, bekommt den Namen aus dem Export.

## 1.91.1 – 2026-12-27

### Neu
- **Monsterbilder:** Monster aus dem D&D-Monsterpaket kommen beim Import mit Bild in deine Sammlung (fast alle). Schon importierte Monster behalten, was sie haben.
- **Beutel im Inventar:** Dein Inventar besteht jetzt aus Beuteln, zum Beispiel Allgemein, Nahrung und Schlüssel. Jeder Beutel nimmt nur, was zu ihm passt; eigene Gegenstände passen überall. Ziehe Items zwischen den Beuteln hin und her.
- **Eigene Namen:** Über den Stift gibst du deinen Beuteln eigene Namen.
- **Beutel einstellen (Spielleiter):** In den Einstellungen unter „Inventar“ legst du Beutel für alle an: was hinein darf (alles, Nahrung, Schlüssel oder bestimmte Kategorien), eine eigene Grenze und ob der Beutel zur gemeinsamen Grenze zählt, pauschal zählt oder gar nicht. Unter „Grimoire & Spieler“ änderst du das für einzelne Spieler oder gibst ihnen eigene Beutel.

### Verbessert
- **Was zu viel ist,** bleibt an seinem Platz im Beutel und ist rot markiert, statt in einer eigenen Reihe zu landen.
- Die Sammelfelder für Nahrung und Schlüsselbund gibt es nicht mehr, Essen und Schlüssel liegen in ihren Beuteln.

## 1.90.4 – 2026-12-21

### Neu
- **Licht neu (Spielleiter):** Im neuen Fach „Licht“ neben dem Nebel malst du Bereiche dunkel oder wieder hell, alles andere bleibt hell. So kann eine Karte helle und dunkle Stellen haben.
- **Lichtquellen:** Setze sie mit einem Klick auf die Karte, ziehe sie zurecht und stelle ein, wie weit sie hell und wie weit sie dämmrig leuchten. Spieler sehen sie nicht, du schaltest sie an und aus.
- **Sehen im Dunkeln:** Im Dunkeln sehen Figuren mit Dunkelsicht in Grau. Liegt eine beleuchtete Stelle in ihrer Sichtweite, sehen sie diese auch hinter ihrer Dunkelsicht, warm golden hervorgehoben. Dämmriges Licht geht von Grau in Gold über.
- **„Sieht im Dunkeln normal“:** Ein Schalter an der Spielerfigur (Spielleiter), etwa für Wahre Sicht oder eine Fackel.
- **Regler für Lichtquellen:** Hell und dämmrig stellst du jetzt auch per Schieberegler ein, die Kreise auf der Karte folgen sofort.

### Verbessert
- **Bewegung zurücksetzen** im Kampf stellt deine Figur wieder an die Stelle, an der dein Zug begann.

### Behoben
- Am Handy steht dein Name wieder in der Kopfzeile, auch auf kleinen Geräten passt dabei alles in die Leiste.
- Das Buch in der Kampfleiste öffnet „Im Kampf“ auch am Handy zuverlässig. Fenster des Charakterbogens rücken beim Drehen oder Verkleinern des Bildschirms zurück ins Bild.

### Geändert
- Umgebungslicht, Lichtarten wie Kerze und Fackel und das Tragen von Licht an der Figur gibt es nicht mehr. Lichtquellen setzt du jetzt direkt auf der Karte statt im Karteneditor.

## 1.89.0 – 2026-12-20

### Neu
- **Dunkelsicht:** Kommt aus dem Charakterbogen (D&D: Elfen, Zwerge und andere nach dem Vorlagen-Update) und lässt sich als Spielleiter je Figur überschreiben.
- **Spähen:** Steht deine Figur an einem Fenster oder einer Halbwand, erscheint ein Auge. Ein Klick zeigt, was man von dort aus sieht, bis du die Figur bewegst. Der Spielleiter legt im Editor fest, wo das geht.
- **Wandhöhen zählen:** Über Halbwände und niedrige Hindernisse sieht man hinweg, direkt dahinter bleibt der Boden verdeckt. Große und fliegende Figuren sehen mehr.
- **Spieler mitnehmen (Spielleiter):** Ein Klick bringt alle, die gerade eine Karte offen haben, sofort auf deine Karte. Der Knopf ersetzt „Allen zeigen“.
- **Wo ist der Spielleiter?** Öffnest du die Karten und er ist auf einer anderen, wirst du gefragt, ob du auch dorthin möchtest. Das Gleiche gilt, wenn irgendwo gekämpft wird.
- **Karte sperren (Spielleiter):** Ein Schalter an der Karte nimmt Spielern die Sicht darauf. Sie sehen die Karte mit einem Schloss in der Liste. Wer gerade darauf ist, wartet und kommt beim Entsperren von selbst zurück.
- **Spielersicht (Spielleiter):** Ein eigener Browser-Tab zeigt live, was deine Gruppe auf der Karte sieht, nur zum Ansehen.

### Verbessert
- **Initiative würfeln:** Die Aufforderung erscheint nur noch, wenn du die Karten offen hast.

## 1.87.0 – 2026-12-18

### Neu
- **Kartenliste mit Ordnern:** Ein Knopf zeigt die offene Karte und klappt alle Karten auf: ein Ordner je Questbrett und einer für Karten ohne Questbrett, dazu eine Suche. Du siehst auch an geschlossenen Ordnern, wer dort gerade ist. Eine Höchstzahl an Karten gibt es nicht mehr.
- **Strichstärke als Regler:** Beim Malen auf Karten stellst du die Dicke stufenlos ein und siehst sie gleich als Muster.
- **Karten in Originalgröße:** Neue Karten werden nicht mehr verkleinert. Du kannst viel weiter hineinzoomen und siehst auch kleine Beschriftungen scharf, auch Spieler bei Kriegsnebel. Für die volle Schärfe musst du ältere Karten einmal neu hochladen.
- **Statistik für Spielleiter:** Im Menü an deinem Namen siehst du, wie viel Speicher deine Kampagnen belegen: gesamt, nach Art (Karten, Sounds, Bilder) und je Kampagne, dazu jede Karte einzeln und die größten Dateien. Die Seite sieht aus wie die Taverne auf der Startseite, hell oder dunkel.

### Verbessert
- **Erkunden läuft flüssiger:** Ziehst du deine Figur, weicht der Nebel deutlich öfter und blendet weich über, statt zu springen. Kurze Verbindungshänger unterbrechen die Sicht nicht mehr.
- **Schneller erkunden:** Deckt eine Figur neue Stellen auf, erscheinen sie deutlich schneller, auch auf sehr großen Karten. Geladen wird nur, was gerade zu sehen ist.
- **Symbole auf der Karte passen zur Figurengröße:** Türen, Lautsprecher, der Blickpfeil und die kleinen Bilder an ausgewählten Figuren wachsen und schrumpfen jetzt mit den Figuren, statt sie zu verdecken.
- **Charaktername statt Benutzername:** Hast du in der Kampagne einen Charakternamen, steht überall nur noch dieser.
- **Werkbank:** „Fast“ zeigt nur noch Rezepte, für die mindestens die Hälfte der Zutaten da ist und nur noch eine fehlt.
- **Ganze Karte zeigen:** Der Knopf an der Karte hat jetzt ein Karten-Symbol.

### Behoben
- **Stempelgröße einstellen:** Der Rand der Muster-Figur wächst und schrumpft jetzt mit und verdeckt kleine Figuren nicht mehr.
- **Lautstärke am Kartentisch:** Im hellen Design war die Beschriftung nicht zu lesen. Statt des Hakens gibt es jetzt einen Knopf „Ton ausschalten“.
- **Anmeldeseite:** Die Infokarten richten sich nach der Länge des Textes, er läuft nicht mehr aus der Box.

## 1.81.0 – 2026-12-17

### Neu
- **„Im Kampf“ im Charakterbogen:** Ein neuer Bereich zeigt, was du mit Aktion, Bonusaktion und Reaktion tun kannst: Angriffe deiner ausgerüsteten Waffen, deine Merkmale und Talente und deine Zauber. Angriff und Schaden würfelst du mit einem Klick, nicht vorbereitete Zauber stehen zugeklappt darunter. Unter „Kann jeder“ findest du, was allen offensteht, zum Beispiel Ausweichen oder Verstecken.
- **Die Seite im Kampf öffnen:** Das Buch-Symbol in der Leiste unter der Karte öffnet „Im Kampf“ als eigenes Fenster. Du kannst es verschieben und größer ziehen, ein zweiter Klick schließt es.
- **Zauber würfeln:** In der Zauberliste und unter „Im Kampf“ stehen Reichweite, Zeitaufwand und Dauer direkt am Zauber. Braucht er einen Angriff, würfelst du mit „Treffer“, danach mit „Schaden“; bei einem Rettungswurf steht dabei, was das Ziel würfeln muss. Der erste Wurf verbraucht den Zauberplatz, rechts wählst du vorher den Grad oder „ohne Platz“. Je mehr Platz da ist, desto mehr Angaben siehst du.
- **Wer deckt die Karte auf?** Als DM wählst du im Fach „Nebel“ mit einem Klick: kein Nebel, du deckst selbst mit dem Pinsel auf, oder die Spieler erkunden mit ihren Figuren. Du kannst jederzeit wechseln.
- **Aktionen streichen sich selbst durch:** Würfelst du im Kampf einen Waffenangriff oder wirkst du einen Zauber, ist die passende Aktion verbraucht. Bei allem anderen hilft der Knopf „Anwenden“. Mehrere Angriffe je Aktion zählt die Leiste mit. Mit „+“ gibst du dir eine zusätzliche Aktion, zum Beispiel durch Hast, bei „Tatendrang“ geht das direkt am Merkmal.
- **Spielvorlagen:** Im Builder legst du fest, welche Aktion ein Merkmal kostet und was jeder tun kann.
- **Magieschmied als 13. Klasse in D&D 5e** mit vier Unterklassen (Alchemist, Artillerist, Kampfschmied, Rüstungsmeister), eigener Zauberliste und 16 Infusionen zur Auswahl.
- **48 weitere Unterklassen** aus „Tasha's Cauldron of Everything“, „Xanathar's Guide to Everything“ und dem „Player's Handbook“ von 2014, zum Beispiel Samurai, Arkaner Bogenschütze, Domäne des Grabes und Schattenmagie. Für jede Klasse ist mindestens eine dabei.
- **67 weitere Talente** aus denselben Büchern und dem „Player's Handbook“ von 2024, zum Beispiel Glückspilz, Scharfschütze, Kriegszauberer und Zermalmer. Einige setzen eine bestimmte Spezies voraus. Sie stehen beim Aufstieg zur Auswahl.
- **Sieben weitere Kampfstile**, darunter Duellieren, Beschützen und Waffenloser Kampf.
- Alle Texte sind eigene Kurzfassungen auf Deutsch, Entfernungen in Metern. Wie bisher steht an jedem Merkmal, ob der Bogen es berechnet oder ob du es selbst anwendest.
- **Für bestehende Kampagnen:** Die Spielleitung übernimmt die Neuerungen in den Einstellungen unter „Spielvorlage“ mit dem Update.

### Verbessert
- Listen und Hervorhebungen in den Merkmalen einer Klasse oder Unterklasse werden im Detailfenster richtig dargestellt.
- Im Charakterbogen liegt die Herleitung eines Werts, zum Beispiel bei „Bewegung“, jetzt über dem Text und nicht mehr dahinter.

## 1.75.0 – 2026-12-16

### Neu
- **Eigene Zauber (Spielleiter):** Am Charakterbogen gibt es den neuen Knopf „Zauber“. Dort suchst und filterst du alle Zauber, legst eigene an und änderst oder löschst sie. Sie stehen in jeder Kampagne des Grimoires mit derselben Spielvorlage zur Auswahl.
- **Zauber aus Dateien übernehmen:** Du lädst eine Zauber-Datei oder Charakter-PDFs von D&D Beyond hoch, auch mehrere auf einmal. Aus einem PDF kommen alle Werte, aber keine Beschreibungen. Solche Zauber sind mit „Beschreibung fehlt“ markiert.
- **Charakter-Import mit Abgleich (Spielleiter):** Vor dem Übernehmen siehst du, was aus dem D&D-Beyond-Export nicht ganz passt: Klasse, Attribute, Fertigkeiten, Hintergrund, Spezies, Talente, Zauber und Sprachen. Dazu steht da, was danach im Bogen noch zu wählen ist.
- **Import ohne Inventar:** Du entscheidest, ob Items, Geld und Ausrüstung aus dem Export kommen oder ob das vorhandene Inventar bleibt.
- **Mehr Zauber werden beim Import erkannt:** auch solche mit Namen wie „Melf's Acid Arrow“ oder „Bigby's Hand“. Zauber, die es noch nicht in der Liste gibt, werden beim Übernehmen als eigene Zauber angelegt.
- **Neue Werkzeugleiste an der Karte:** Alle Werkzeuge stehen jetzt in einer schmalen Leiste links. Ein Klick öffnet daneben nur das, was du gerade brauchst: Figuren und Symbole, Stift, Flächen, Radierer, Nebel oder Sound. Auf dem Handy liegt die Leiste über der Karte.
- **Im Kampf alles zur Hand:** Spieler können weiter malen und Flächen zeichnen. Der Spielleiter holt jederzeit Monster, Spieler oder Symbole dazu und entscheidet bei jeder neuen Figur, ob sie mitkämpft oder nur dasteht. Ein Klick auf eine Figur nimmt sie aus dem Kampf oder ganz von der Karte.
- **Symbole für Monster ohne Bild:** Statt des Anfangsbuchstabens zeigt die Figur ein passendes Symbol, zum Beispiel einen Drachenkopf, eine Spinne oder einen Wolf. Ein eigenes Bild im Eintrag hat weiter Vorrang, und ein Deckname verrät auch über das Symbol nichts.
- **Monsterpaket für D&D 5e (Spielleiter):** In der Monstersammlung gibt es jetzt „Monsterpaket importieren“ mit 330 fertigen Monstern und Tieren, vom Wolf bis zur Tarraske. Alles ist auf Deutsch und in Metern. Angriffe, Schaden und Rettungswürfe würfelst du wie gewohnt mit einem Klick.
- **Aussuchen statt alles nehmen:** Du suchst nach dem deutschen oder englischen Namen, filterst nach Art und Herausforderungsgrad und siehst dir den Wertekasten vorher an. Was du schon in der Sammlung hast, ist markiert und bleibt, wie es ist.
- Bilder sind nicht dabei. Figuren zeigen ein Symbol, bis du im Eintrag ein Bild hochlädst.

### Verbessert
- **Logo in der Kopfzeile:** Neben dem Namen steht jetzt das Logo.
- **Import erkennt mehr Gegenstände:** Aus „Longsword, +1“ wird ein Langschwert mit seinen Werten, der Name bleibt. Den Bonus +1 rechnet der Bogen nicht mit ein. Auch „Rations (1 day)“ oder „Rope, Hempen“ werden zugeordnet.
- **Import erkennt mehr Völker, Hintergründe und Unterklassen,** zum Beispiel „Waldelfen“, „Criminal / Spy“ oder „School of Divination“. Auch die Fluggeschwindigkeit kommt mit.

### Behoben
- **Zauber fehlten beim Import aus D&D Beyond.** Sie werden jetzt übernommen. Bei Klerikern, Druiden und Paladinen sind es die Zaubertricks und die vorbereiteten Zauber.
- Eigene Gegenstände kamen beim Import doppelt an, und aufgebrauchte (Menge 0) als ein Stück.
- Barden galten nach dem Import in allen Fertigkeiten als geübt.
- Eine Bewegung von 10 Metern wurde als 10 Fuß gelesen.

## 1.71.0 – 2026-12-15

### Neu
- **Kämpfe auf der Karte:** Der Spielleiter klickt auf „Kampf starten“, wählt die Figuren auf der Karte aus und ordnet jede einer Seite zu (Gruppe, Gegner, Dritte). Dann würfeln alle **Initiative**: die Spieler selbst mit dem Bonus aus ihrem Charakterbogen, für die Gegner auf Wunsch sofort und verdeckt.
- **Reihenfolge und Runden (Spielleiter):** Neben der Karte hängt ein Brett mit allen Beteiligten, ihrer Initiative, ihren Trefferpunkten und Zuständen. „Nächster Zug“ schaltet weiter, ein Schritt zurück geht auch, und neue Figuren kommen jederzeit dazu.
- **Reihenfolge für Spieler:** Über der Karte hängen Schilder mit Bild und Initiative aller Beteiligten. Wer dran ist, ist größer, ein Wimpel trennt die nächste Runde ab. Gegner im Nebel heißen „Unbekannt“, statt Zahlen steht dort nur, wie angeschlagen jemand ist. Bist du dran, erscheint „Du bist am Zug!“ und der Knopf „Zug beenden“.
- **Leiste „Dein Zug“:** Unten an der Karte steht, wer dran ist, wie weit die Figur in diesem Zug schon gelaufen ist (zum Beispiel „6 / 9 m“) und ob Aktion, Bonusaktion und Reaktion noch frei sind. Den Weg misst die App von selbst, wenn die Figur im eigenen Zug verschoben wird (die Karte braucht dafür einen Maßstab); Aktionen hakst du mit einem Klick ab. Eine Reaktion geht auch im Zug der anderen. Im nächsten eigenen Zug ist alles wieder frei. Welche Aktionen es gibt, steht in der Spielvorlage.
- **Zustände auf einen Blick:** Ist eine Figur im Kampf vergiftet, liegend oder betäubt, trägt sie ein kleines rundes Symbol am Rand. Dasselbe Symbol steht in der Reihenfolge. Den Namen siehst du, wenn du mit der Maus darauf zeigst oder die Figur anklickst.
- **Menü an der Figur (Spielleiter):** Klick im Kampf auf eine Figur: Schaden und Heilung, Zustände, ausblenden, Seite, Größe, Initiative ändern oder aus dem Kampf nehmen. Schaden an Spielern landet direkt auf ihrem Charakterbogen.
- **Monstersammlung (Spielleiter):** Monster mit Bild, Größe, Trefferpunkten, Angriffen und eigenen Notizen, sichtbar nur für den Spielleiter und in allen Kampagnen mit demselben Grimoire nutzbar. Öffnen lässt sie sich im Bestiarium und neben der Karte. Vorhandene Einträge aus dem Bestiarium lassen sich hineinkopieren.
- **Wertekästen einfügen:** D&D-5e-Wertekasten kopieren und einfügen, die App sortiert Trefferpunkte, Attribute, Aktionen und alles andere ein (Ausgabe 2014 und 2024, Deutsch und Englisch, auch mehrere auf einmal). Angriffe, Schaden und Rettungswürfe würfelst du danach mit einem Klick, auf Wunsch verdeckt.
- **Monsterfiguren:** Der Spielleiter zieht Monster aus der Sammlung neben der Karte direkt auf die Karte, gern mehrmals. Im Kampf öffnet ein Klick den Wertekasten in einem Fenster, und die Trefferpunkte lassen sich fest übernehmen oder auswürfeln. Die Größe, von winzig bis gigantisch, gibt es auch für Spielerfiguren.
- **Was Spieler von Monstern sehen:** nur Bild und Name, auf Wunsch einen Decknamen wie „Vermummte Gestalt“. Mit „Den Spielern bekannt machen“ kommt ein Monster ins Bestiarium, ohne Werte.
- **Schnelle Figur:** Für Wachen oder Wölfe zwischendurch reichen ein Name und Trefferpunkte.
- **Hinweis, wenn ein Kampf läuft:** Bist du gerade woanders in der Kampagne, bringt dich ein Knopf unten in der Mitte zur Karte.

## 1.67.5 – 2026-12-14

### Neu
- **Türen auf der Karte:** Türen aus dem Karteneditor erscheinen jetzt auf der Karte (vorher nur im Editor). Spieler öffnen und schließen eine Tür mit einem Klick auf ihr Symbol, wenn ihre Figur höchstens 3 m entfernt steht; verschlossene Türen bleiben zu. Der Spielleiter öffnet, schließt und verschließt jede Tür und macht sie zur **Geheimtür**, die Spieler nicht sehen. Geschlossene Türen versperren die automatische Sicht, offene nicht.
- **Mehrere Markierungen auswählen:** Mit Umschalt- oder Strg-Klick nimmst du Figuren und Markierungen zur Auswahl hinzu, mit dem neuen Werkzeug „Mehrere auswählen“ (oder Umschalt + Ziehen) ziehst du einen Rahmen. Ziehst du eine davon, bewegen sich alle mit. Esc hebt die Auswahl auf; was du gesetzt hast, kannst du gemeinsam löschen.
- **Sichtweite am Token (Spielleiter):** Klickst du eine Spielerfigur an, siehst du ihre aktuelle Sichtweite und woher sie kommt. Du kannst sie vorübergehend überschreiben (z. B. Nebel, Dunkelheit) und mit einem Klick zurücksetzen.
- **Maßband für alle:** Mit dem Lineal-Werkzeug ziehst du eine Strecke und siehst ihre Länge (und die Zahl der Felder, wenn die Karte ein Raster hat). Nur du siehst die Messung.
- **Flächen bearbeiten:** Im Bewegen-Modus wählst du eine gemalte Fläche per Klick aus, ziehst sie an eine andere Stelle, löschst sie oder **sperrst** sie, damit niemand sie versehentlich verschiebt oder wegradiert. Sperren dürfen der Spielleiter und wer sie gemalt hat.
- **Automatische Sicht auf Karten (Spielleiter schaltet sie im Nebel-Bereich ein):** Spielerfiguren decken auf, was sie sehen – einen Kegel in Blickrichtung und einen kleineren Kreis um sich. Wände aus dem Karteneditor und geschlossene Türen versperren die Sicht, Fenster und Halbwände nicht. Die Figur schaut nach dem Verschieben in Bewegungsrichtung; ausgewählt lässt sie sich am kleinen Griff drehen. Was alle zusammen sehen, sehen alle. Der Spielleiter kann einzelne Spieler **abtrennen** – sie sehen dann nur ihre eigene Sicht – und sich die Sichtflächen anzeigen lassen. Die Sichtweite kommt aus dem Charakterbogen (D&D: „Sichtweite“, Standard 18 m).
- **Erkundet, Sichtbar, Gesperrt:** Einmal Gesehenes bleibt **erkundet**: Die Karte ist dort zu sehen, Markierungen aber nicht. Der Spielleiter malt mit vier Pinseln: **Sichtbar** (Spieler sehen alles), **Erkundet**, **Nebel** und **Gesperrt** (bleibt Nebel, auch wenn eine Figur hinschaut).
- **Flächen zeichnen:** Kegel, Kreis, Dreieck und Strich in deiner Farbe, gestrichelt und halb durchsichtig – für Zauber und Wirkungsbereiche. Beim Ziehen siehst du Länge und Breite (wenn die Karte einen Maßstab hat), beim Strich stellst du die Breite ein.
- **Wer was ausgewählt hat:** Wählt jemand eine Markierung oder Figur aus oder zieht sie, erscheint oben rechts daran sein kleines Bild.
- **Soundboard und Geräusche auf der Karte (Spielleiter):** Über „Soundboard“ am Kartentisch lädst du eigene Sounds hoch (MP3, OGG, WAV, M4A, FLAC, je bis 10 MB) und spielst sie für alle ab, einmal oder in Schleife. Ziehst du einen Sound auf die Karte, wird er zur **Geräuschquelle**: ein Lautsprecher-Symbol, das du an- und ausschaltest, verschiebst und beschriftest, mit einstellbarer Reichweite und Lautstärke. Die Spieler sehen laufende Quellen mit **Schallwellen**, die sich bis zur Reichweite ausbreiten, und hören sie umso lauter, je näher ihre Figur ist. „Alles stoppen“ beendet alles auf einmal.
- **Lautstärke für alle:** Läuft ein Sound, erscheint ein Lautsprecher-Knopf (am Kartentisch oben, sonst unten neben dem Würfel). Dort stellst du deine Lautstärke ein oder schaltest stumm. Blockiert der Browser den Ton, steht dort „Ton aktivieren“ – ein Klick genügt.
- **Karteneditor (Spielleiter):** Nach dem Hochladen einer Karte öffnet sich auf Wunsch gleich der Karteneditor, später erreichbar über „…“ → „Karteneditor“. Dort legst du den **Maßstab** fest (eine bekannte Strecke ziehen und ihre Länge eingeben, in Metern oder Fuß), blendest ein **Raster** ein (Feldgröße, verschieben, Farbe, Deckkraft; die Spieler sehen es auch) und zeichnest **Wände, Halbwände, Türen und Fenster** ein: als Linienzug, Kurve oder ganzen Raum, mit Magnet an Wand-Enden, 15°-Schritten mit der Umschalttaste und Einrasten am Raster. Türen und Fenster, die du auf eine Wand zeichnest, schneiden sie passend auf. Türen können offen, geschlossen, verschlossen oder geheim sein, Wände bekommen eine Höhe. „Stempel und Figuren = ein Feld“ passt die Stempelgröße an das Raster an. Die Wände sehen die Spieler nicht – sie sind die Grundlage für Sicht und Bewegung auf Kampfkarten, die als Nächstes kommen.
- **Touren für Karte und Karteneditor:** Beim ersten Öffnen erklärt eine kurze Tour die Karte und den Karteneditor, jederzeit erneut über „?“ (am Kartentisch und im Editor oben). Freiwillige Bereiche wie Raster, Wände, Zeichnen, Nebel und Soundboard sind mit **„Optional“** markiert, der Maßstab mit **„Empfohlen“** – auch direkt im Editor.

### Verbessert
- **Spielleiter zieht Figuren:** Beim Ziehen durch den Spielleiter wandert die Sicht nicht mit, erst beim Absetzen. Setzt er eine Figur in den Nebel, verliert sie ihren Sichtkegel (sie ist dort ja nicht zu sehen); setzt er sie auf erkundetes oder sichtbares Gebiet, sieht sie von der neuen Stelle aus.
- **Sicht anzeigen:** zeigt nach dem Loslassen sofort die neue Sicht statt der vorherigen.
- **Türen:** Spieler können Türen jetzt aus bis zu 3 m Entfernung öffnen und schließen.
- **Zu schnell gezogen:** War eine Figur beim Ziehen zu schnell, bleibt die Sicht für den Rest dieses Ziehens stehen. Lässt du sie außerhalb des Sichtbaren los, deckt sie dort nichts auf – erst wenn du sie wieder in normalem Tempo ziehst, folgt die Sicht.
- **Offene Türen:** zeigen nur noch ihr Symbol, ohne Linie.
- **Sicht beim Ziehen:** Ziehst du eine Spielerfigur, wandert die automatische Sicht mit, schon bevor du loslässt. Ziehst du sehr schnell, bewegt sich nur die Figur – die Sicht folgt erst, wenn du langsamer wirst oder loslässt. So lässt sich nichts im Vorbeiwischen aufdecken.
- **Kürzere Werkzeugnamen:** Das Auswahl-Werkzeug heißt nur noch „Auswählen“; die Erklärungen stehen im Hinweis beim Überfahren.
- **Ziehen live für alle:** Alle sehen jetzt, wie Figuren und Markierungen gezogen werden, auch auf Karten mit Nebel.
- **Figuren verschieben:** Alle Spieler können Spielerfiguren auf der Karte verschieben. Andere Markierungen gibt der Spielleiter einzeln frei („Spieler dürfen sie verschieben“). Anlegen, Ändern und Entfernen bleibt beim Spielleiter bzw. bei dem, der sie gesetzt hat.
- **Geräuschquellen:** Die Reichweite ändert sich beim Ziehen des Reglers sofort, für alle. Einmalige Sounds hören nach ihrem Ende von selbst auf; schaltest du die Schleife aus, spielt der laufende Durchgang noch zu Ende. Für Spieler liegen Symbol und Schallwellen unter dem Nebel – die Wellen kommen aus dem Nebel heraus.

### Behoben
- **Türen für Spieler:** Stand eine Spielerfigur direkt vor einer geschlossenen Tür, meldete die Karte „Tür nicht gefunden“, weil die Tür genau am Rand der Sicht lag. Jetzt zählt die Tür als gesehen, sobald man sie von einer Seite sieht.
- **Nebel in schmalen Gängen:** Aufgedeckte Stellen waren für Spieler auf großen Karten oft noch trüb, schmale Gänge blieben ganz im Nebel. Jetzt ist alles Aufgedeckte klar, der weiche Rand liegt über dem verdeckten Bereich.

## 1.59.0 – 2026-12-13

### Neu
- **Charakter aus D&D Beyond importieren (Spielleiter):** Im Charakter-Reiter gibt es den Knopf „Importieren“. Du wählst die Quelle (vorerst D&D Beyond als PDF-Export), den Spieler und die Datei und siehst vorher, was übernommen wird: Klasse, Stufe, Werte, Merkmale, Talente, Zauber, Inventar und Geld, dazu Hinweise, was nicht exakt passt (z. B. eigene Spezies). Rechnet D&D Beyond einen Wert anders als die App, wird die Differenz ein sichtbarer Bonus „D&D Beyond“. Achtung: Der Import ersetzt den Charakter des Spielers vollständig, samt Aufstiegs-Historie und Hauptinventar; Gruppeninventare bleiben.
- **Meter oder Fuß beim Import:** Beim Import aus D&D Beyond wählst du, ob die Längen im Export in Fuß oder Meter stehen; „Automatisch erkennen“ zeigt, was erkannt wurde. Die Bewegung in der Vorschau passt sich sofort an.
- **Zauber passend zur Klasse:** Beim Hinzufügen von Zaubern siehst du nur noch Zauber deiner Klasse – oder die, die dir Unterklasse, Spezies oder Talente geben (z. B. Magie-Eingeweihter: Zaubertricks und Grad 1 der gewählten Liste). Ein Kämpfer ohne Zauberzugang bekommt einen Hinweis statt der Liste. Der Spielleiter kann bei Bedarf alle Zauber einblenden.
- **Letzten Aufstieg rückgängig:** Im Fortschritt-Block deines Bogens gibt es nach einem Aufstieg „Aufstieg auf … rückgängig“. Der Bogen kehrt zum Stand davor zurück; EP und bereits übernommene Startausrüstung bleiben. Steigst du danach wieder auf, gelten dieselben gewürfelten Werte. Wurde der Bogen seit dem Aufstieg geändert, weist die Nachfrage darauf hin.
- **Merkmale zum Aufklappen:** Merkmale und Talente im Bogen klappen direkt auf (Beschreibung, Wirkung, Auswahlen) statt in einem eigenen Fenster. „Alle aufklappen“ bzw. „Alle zuklappen“ schaltet alle auf einmal um und merkt sich die Einstellung.
- **Merkmale & Talente, die mitrechnen:** Alle Talente, Kampfstile, Schauerlichen Anrufungen, Metamagie-Optionen und Waffenmeisterschaften aus den D&D-Grundregeln (SRD 5.2.1) sind jetzt mit Beschreibung in der App. Wo deine Klasse, Spezies oder dein Hintergrund eine Wahl verlangt (Kampfstil, Expertise, Herkunftstalent …), wählst du aus einer Liste – und die Wirkung landet direkt in deinen Werten, z. B. „Wachsam“ auf der Initiative oder „Verteidigung“ auf der Rüstungsklasse. Jedes Merkmal zeigt, ob die App es **berechnet**, **teilweise berechnet** oder ob du es **selbst anwenden** musst (etwa Vorteil nur in bestimmten Lagen). Ein Klick auf ein Merkmal im Bogen klappt die Details auf.
- **Auswahlen im Überblick:** Der Knopf „Auswahlen“ im Block „Merkmale & Talente“ zeigt, was noch offen ist, mit der Zahl als Hinweis. Der Spielleiter kann dort zusätzlich Talente frei vergeben, etwa als Belohnung.
- **Aufstieg mit Talent-Auswahl:** Statt Attributspunkte wählst du ein Talent aus der Liste; Talente, deren Voraussetzungen du nicht erfüllst, sind ausgegraut. Was mit der neuen Stufe zu wählen ist (z. B. Kampfstil des Paladins auf Stufe 2), ist hervorgehoben und Pflicht; ältere offene Auswahlen kannst du auch später treffen.
- **Vorlagen-Builder:** Im Schritt „Kataloge“ legst du eigene Auswahl-Kataloge an (z. B. Talente) mit Kategorien, Voraussetzung, „mehrfach wählbar“ und der Wirkung. An jedem Merkmal stellst du ein, ob der Charakter etwas wählt oder feste Einträge erhält.
- **Körpergröße:** Jede Spezies hat jetzt eine Größe von winzig bis gigantisch. Der Charakterbogen zeigt sie neben dem Bild; erlaubt eine Spezies mehrere Größen (etwa Mensch: mittelgroß oder klein), wählst du sie beim Bearbeiten. Ohne Spezies gilt „Mittelgroß“. Im Vorlagen-Builder legst du im Schritt „Kataloge“ fest, aus welchem Katalog die Größe kommt, und dort die Größen je Eintrag.
- **Fliegen und Schwimmen:** Kann dein Charakter fliegen oder schwimmen, etwa ein Drachenblütiger ab Stufe 5 mit dem Drachenflug, erscheint im Bogen ein Schalter „Fliegen“ bzw. „Schwimmen“ mit der Geschwindigkeit. Ein Klick schaltet ihn ein und aus, auch ohne den Bogen zu bearbeiten. Wer es nicht kann, sieht keinen Schalter. Später nutzt die Karte die Größe für Sicht und Platz. Für bestehende Kampagnen nach dem Update der Spielvorlage.

## 1.53.1 – 2026-12-12

### Neu
- **Live-Updates:** Was die anderen in der Kampagne ändern, siehst du jetzt sofort, ohne neu zu laden: Notizen, Bestiarium, Questbretter, Inventare, Charakterbögen, Würfe, Protokoll, Karten mit Markierungen, Zeichnungen und Nebel, Tageszeit und Wetter. Ein kleiner Punkt oben links an deinem Profilbild zeigt die Verbindung (am Kartentisch oben rechts neben hell/dunkel): grün = verbunden, gelb = verbindet, rot = getrennt; beim Darüberfahren siehst du die Sitzungs-ID – alle, die gerade gemeinsam verbunden sind, haben dieselbe. Bricht sie ab, verbindet sich die Seite selbst wieder und holt nach, was du verpasst hast. Wirst du aus einer Kampagne entfernt, kommst du direkt zur Startseite.
- **Wer ist gerade da?** Oben in der Kopfzeile und am Kartentisch siehst du die Bilder aller, die gerade in der Kampagne sind. Beim Darüberfahren steht, auf welcher Karte jemand ist; der Spielleiter sieht zusätzlich, in welchem Reiter oder Bogen. Auch an den Karten erscheinen die Bilder sofort, und wer die Kampagne schließt, verschwindet direkt.
- **Markierungen gleiten mit:** Zieht jemand eine Markierung oder Spielfigur über die Karte, siehst du sie schon während des Ziehens wandern, nicht erst beim Loslassen.
- **Alle würfeln gleichzeitig:** Würfeln mehrere zur selben Zeit, rollen alle Würfe gleichzeitig statt nacheinander. Die Würfel verschiedener Würfe stoßen dabei nicht zusammen, jeder Wurf rollt für sich. Im Würfelfenster stehen die weiteren Würfe klein oben links.
- **Eigene Würfelfarbe:** Im Profil wählst du je Kampagne die Farbe deiner Würfel mit einem Farbwähler. Alle sehen deine Würfel, deinen Punkt im Würfelprotokoll und deine Spielfigur auf der Karte in dieser Farbe. Der Pfeil daneben stellt wieder die automatische Farbe ein.
- **Nebel lichtet sich beim Malen:** Deckt der Spielleiter den Kriegsnebel auf oder zu, sehen die Spieler das schon während er malt, nicht erst nach dem Loslassen.
- **Kein Überschreiben mehr am Charakterbogen:** Bearbeiten zwei Leute gleichzeitig denselben Bogen, werden ihre Änderungen zusammengeführt. Haben beide dasselbe Feld geändert, fragt ein Fenster, welcher Wert gelten soll.
- **Kartentisch lädt schneller:** Die Karte erscheint zuerst, Tisch, 3D-Würfel und der Rest laden danach.
- **Bücher am Kartentisch:** Neben dem Tisch stehen zwei Beistelltische mit je einem Buch: das blaue für Notizen & Bücher, das grüne für NPCs & Monster. Ein Klick öffnet ein verschiebbares Fenster mit Suche; ein Klick auf einen Eintrag zeigt Bild und Text. Was der Spielleiter in der Kampagne ausblendet, liegt auch hier nicht auf dem Tisch.
- **Neue Spielvorlage „Basic Roleplaying (BRP)“:** Prozent-System mit sieben Charakteristika, Fertigkeiten mit W100 (kritischer und spezieller Erfolg, Patzer), Treffer- und Magiepunkten und einer Erfahrungsphase, in der gelungene Steigerungen +1W6 bringen.

## 1.46.0 – 2026-12-10

### Neu
- **Aufstieg mit allem, was neu ist:** Beim Stufenaufstieg zeigt das Fenster jetzt alle Merkmale, die du auf der neuen Stufe bekommst, mit Beschreibung. Ist eine Wahl fällig, etwa die Unterklasse auf Stufe 3, wählst du sie direkt dort. Bei einer Attributswerterhöhung entscheidest du, ob du Werte erhöhst oder stattdessen ein Talent nimmst (mit Vorschlägen). Kämpfer und Schurken bekommen ihre zusätzlichen Erhöhungen jetzt auch. Für bestehende Kampagnen nach dem Update der Spielvorlage.
- **Vier weitere Unterklassen und eine Tabelle wilder Magie:** In D&D gibt es jetzt auch das Kollegium der Schwerter (Barde), den Zirkel der Sporen (Druide), die Hexklinge (Hexenmeister) und den Monsterjäger (Waldläufer), jeweils mit ihren Merkmalen je Stufe. Wilde-Magie-Zauberer finden in der Beschreibung ihrer Unterklasse eine eigene Tabelle mit 20 Effekten zum Auswürfeln. Bestehende Kampagnen bekommen das, sobald der Spielleiter die Spielvorlage aktualisiert.
- **Charakterbogen am Kartentisch:** Das Blatt auf dem Tisch öffnet jetzt deinen echten Bogen in einem schmalen Fenster, immer einen Bereich auf einmal, etwa Attribute, Fertigkeiten oder Sprachen. Mit den Pfeilen blätterst du weiter, ein Klick auf einen Wert würfelt. Der kleine Knopf oben rechts macht aus dem Bereich ein eigenes schmales Fenster, dessen Höhe sich dem Inhalt anpasst. Alle Fenster lassen sich an den Ecken größer und kleiner ziehen; ist der Inhalt höher als das Fenster, scrollst du darin. Ein Doppelklick auf die Leiste passt die Höhe wieder an den Inhalt an. Mit − und + in der schmalen Leiste (oder Strg + Mausrad) zoomst du den Inhalt jedes Fensters einzeln. Welche Fenster offen sind und wo sie liegen, merkt sich dein Browser. Spielleiter wählen im Fenster, wessen Bogen sie sehen.
- **Ein Design für jede Klasse:** Neben Taverne, Barbar, Waldläufer und Kleriker gibt es jetzt auch Barde, Druide, Hexenmeister, Kämpfer, Magier, Mönch, Paladin, Schurke und Zauberer, jedes mit eigener Farbe, eigenem Banner und passender Einrichtung. Du wählst es oben rechts unter „Design“.
- **Alle Unterklassen und Abstammungen:** Jede D&D-Klasse hat jetzt vier Unterklassen mit ihren Merkmalen je Stufe. Neu sind außerdem die Spezies Aasimar und das Feld „Abstammung“: Drachenart, Drow, Hochelf oder Waldelf, Wald- oder Felsgnom, Riesenabstammung des Goliaths und Vermächtnis des Tieflings. Resistenzen und Bewegungsrate werden automatisch eingetragen.
- **Klassen, Spezies und Hintergründe zum Auswählen:** In D&D-Kampagnen wählst du Klasse, Unterklasse, Spezies und Hintergrund jetzt aus einer Liste. Es gibt alle 12 Klassen mit je einer Unterklasse, 9 Spezies und 4 Hintergründe. Unterklassen passen immer zur gewählten Klasse. Die Werte wirken direkt im Bogen: Rettungswürfe, Fertigkeiten, Bewegung, Rüstungsklasse, Resistenzen. Merkmale erscheinen automatisch, sobald deine Stufe hoch genug ist. Eigene Einträge wie bisher gehen auch.
- **Details per Klick:** Ein Klick auf Klasse, Spezies oder Hintergrund im Bogen zeigt Beschreibung und alle Merkmale, jeweils mit der Stufe, ab der sie gelten.
- **Startausrüstung:** Mit einem Knopf legst du die Startausrüstung deiner Klasse und deines Hintergrunds ins Inventar, je einmal. Gibt es einen Gegenstand gleichen Namens im Grimoire, wird er genommen.
- **Pendragon:** Kultur und Religion (in der Ausgabe von 1988 auch der Stand) wählst du jetzt aus einer Liste. Spezies gibt es dort nicht.
- **Für Spielleiter: Kataloge im Vorlagen-Builder:** Ein neuer Schritt „Kataloge“ legt fest, welche Klassen, Spezies, Kulturen oder Ähnliches es gibt, mit Beschreibung, Symbol, Boni, Merkmalen je Stufe und Startausrüstung. Nutzt ein System etwas nicht, zum Beispiel Spezies, schaltest du es einfach aus.
- **Für Spielleiter: eigene Symbole:** Einträge und Blöcke im Bogen bekommen ein Symbol nach Wahl, aus über 2000 Symbolen, den Klassen-Medaillons oder als eigenes kleines Bild.

- **Eigene Symbole auf Karten:** Neben den festen Stempeln gibt es jetzt fast 190 Fantasy-Symbole: Burgen, Drachen, Höhlen, Schätze, Tavernen und vieles mehr. Such nach dem Namen oder stöber in Kategorien, wähl eine Farbe, und das Symbol landet als rundes Siegel auf der Karte. Zuletzt benutzte Symbole stehen oben. Der Spielleiter kann eigene Symbole wie die anderen Stempel für Spieler freigeben.
- **Charakterbogen als Miniatur:** Das Blatt auf dem Kartentisch zeigt jetzt dein Charakterbild, deinen Namen und zwei Werte, zum Beispiel Stufe und Trefferpunkte. Es ist mit rotem Wachs versiegelt: Ein Klick bricht das Siegel, dann geht das Fenster auf. Schließt du es, wird neu gesiegelt.
- **Klassen-Medaillons:** In D&D-Kampagnen zeigt der Charakterbogen jetzt ein gemaltes Medaillon deiner Klasse, vom Barbaren bis zum Zauberer: neben der Klasse und auf der Flagge unter deinem Bild, in der Farbe deines Designs, dazu klein auf der Miniatur am Kartentisch. Bestehende Kampagnen bekommen es, sobald der Spielleiter die Spielvorlage aktualisiert.

### Verbessert
- **Neues Logo:** Tavern Keeper hat ein eigenes Logo und ein neues Symbol im Browser-Tab, auch auf dem Startbildschirm von iPhone und iPad.
- **Design für alle im Kopf der Kampagne:** Die Design-Auswahl sitzt jetzt neben Datum und Wetter, für Spielleiter und Spieler, auch wenn der Charakterbogen ausgeblendet ist. Alle Designs haben neue, einheitliche Vorschaubilder.
- **Keine leere Flagge mehr:** Ohne Klasse mit Symbol hängt unter dem Charakterbild keine Flagge mehr.
- **Neuer Bilderrahmen im Charakterbogen:** Dein Charakterbild sitzt jetzt in einem gemalten Goldrahmen, der für alle Designs gleich ist. Das Bild füllt den Rahmen sauber aus und ragt nirgends heraus.

### Sicherer
- **Bilder geschützt:** Auf Bildern öffnet ein Rechtsklick kein Browser-Menü mehr, etwa auf Karten, Grimoire-Einträgen, Flaggen und Charakterbildern.

### Behoben
- **Vorlagen-Builder:** In Katalogen (Klassen, Spezies, Hintergründe …) ließ sich in Bezeichnung und Schlüssel eines Eintrags nur ein Buchstabe tippen, dann war das Feld nicht mehr ausgewählt. Jetzt kannst du normal schreiben.

## 1.38.0 – 2026-12-09

### Neu
- **Würfelprotokoll für alle:** Rechts am Rand blendest du jetzt auch als Spieler das Würfelprotokoll ein, in der Kampagne und am Kartentisch. Du siehst die Würfe aller, die für alle sichtbar sind, und deine eigenen. Bei „?“-Würfen steht dort nur ein Fragezeichen.
- **Tageszeit am Kartentisch:** Oben am Kartentisch stehen Tageszeit, Wetter, Datum und Region, so wie der Spielleiter sie in den Tracker-Einstellungen freigibt.
- **Charakterbogen auf dem Tisch:** Das mittlere Blatt unten auf dem Kartentisch ist jetzt dein Charakterbogen. Ein Klick öffnet ein schmales Fenster, das du verschieben und an den Ecken größer ziehen kannst. Der Inhalt folgt noch. Auf dem Handy findest du den Knopf oben in der Leiste.

### Verbessert
- **Einmal-Passwort im Fenster (Spielleiter):** Das Einmal-Passwort für einen Spieler erscheint jetzt in einem eigenen Fenster statt weiter unten auf der Seite.

### Behoben
- **Gesperrte Anmeldung aufheben (Spielleiter):** Hat sich ein Spieler zu oft mit falschem Passwort angemeldet, steht das jetzt unter „Grimoire & Spieler“. Mit „Sperre aufheben“ kann er es sofort wieder versuchen. Ein neues Einmal-Passwort hebt die Sperre ebenfalls auf.

## 1.37.0 – 2026-12-08

### Neu
- **Kampagnen im neuen Look:** Alle Reiter liegen jetzt auf Pergament in einer gezeichneten Stube, vom Charakterbogen bis zum Protokoll. Hell und dunkel schaltest du wie auf der Startseite um.
- **Wähle dein Design:** Taverne, Barbar, Waldläufer oder Kleriker. Du findest die Auswahl im Charakter-Reiter, als Spielleiter oben in der Kampagne. Sie gilt nur für dich, unabhängig von der Klasse deines Charakters.
- **Schwarzes Brett:** Aufträge hängen jetzt an einem Anschlagbrett mit Dach und Ortsschild.
- **Karten aufgeräumt (Spielleiter):** Bearbeiten, Stempel für Spieler und Löschen findest du jetzt im Menü „…“ an der Karte.
- **Die Karte liegt auf dem Tisch:** Öffnest du eine Karte im eigenen Tab, liegt sie auf eurem Stammtisch. Zoom heraus, bis du den ganzen Tisch siehst, oder viel näher heran als bisher. Hell oder dunkel wie auf der Startseite, und die Werkzeuge lassen sich ausblenden.
- **Würfelfenster:** Die Würfel rollen jetzt in einem eigenen Fenster unten rechts. Verschiebe es an der Leiste, zieh es an den Ecken größer oder kleiner. Lieber wie bisher über den ganzen Bildschirm? Das stellst du für dich im Profil oder am Würfel-Knopf ein, für Kampagne und Kartentisch getrennt.
- **Nur für dich würfeln:** Wähle am Würfel-Knopf oder über deinem Bogen, wer deine Würfe sieht: alle oder nur du und der Spielleiter.
- **„?“-Wurf:** An derselben Stelle kannst du „?“ wählen. Dann rollen Würfel voller Fragezeichen, und das Ergebnis sieht nur der Spielleiter in seinem Würfelprotokoll.
- **Rucksack als Ausrüstungsplatz:** Du legst ihn jetzt auch bei der aktiven Ausrüstung an. Wird nach Gewicht gespielt, erhöht er dein Tragegewicht.
- **Rucksäcke einstellen (Spielleiter):** In den Inventar-Einstellungen legst du fest, ob deine Runde Rucksäcke anlegen kann. Wie viel ein Rucksack bringt, steht in den Metadaten des Rezepts, zum Beispiel `{ "slots": 4, "carryWeight": 15 }`.
- **Tabelle, Raster oder Detailraster:** Für Grimoire, Bestiarium und Notizen wählst du zwischen einer sortierbaren Tabelle, kleinen Kacheln und den bisherigen großen Karten. Ein Klick auf eine Zeile oder Kachel öffnet den Eintrag. Deine Ansicht bleibt gemerkt.
- **Bessere Filter:** Suche, Filter und Sortierung stehen zusammen über der Liste. Du kannst mehrere Werte gleichzeitig wählen, zum Beispiel zwei Kategorien, und siehst die Zahl der Treffer.
- **Kampagnenprotokoll durchsuchen:** Suche in Sessions und Notizen. Als Spielleiter findest du auch einzelne Ereignisse und filterst nach Person oder Session, als Chronik oder als Liste: links die Sessions, rechts der Inhalt.

### Behoben
- Das Öffnen mancher Spielerinventare konnte den Browser zum Absturz bringen.
- Session-Notizen gehen nicht mehr verloren, wenn du direkt nach dem Tippen den Reiter wechselst.
- Auf dem Handy lassen sich die Reiter einer Kampagne jetzt seitlich verschieben, alle sind erreichbar.

## 1.31.0 – 2026-12-07

### Neu
- **Einladung per Link (Spielleiter):** Statt Benutzernamen einzutippen, schickst du deiner Runde einen Link. Du bestimmst, wie viele Tage er gilt, und kannst ihn jederzeit deaktivieren. Du findest ihn im Menü „…“ am Tisch und in den Kampagnen-Einstellungen.
- **Einer Kampagne beitreten:** Öffne den Link, melde dich an oder leg ein Konto an, und schon sitzt du mit am Tisch.
- **Spieler entfernen (Spielleiter):** In den Kampagnen-Einstellungen unter „Grimoire & Spieler“. Charakter und Inventar bleiben für eine Rückkehr erhalten.
- **Items ehemaliger Spieler (Spielleiter):** Hat ein entfernter Spieler noch etwas im Inventar, findest du ihn im Reiter „Charakter“ in der Auswahl unter „Ehemalige Spieler“ und kannst seine Items weitergeben.
- **Spieler auf der Karte (Spielleiter):** Unter den Stempeln stehen jetzt die Bilder deiner Spieler. Zieh sie auf die Karte und versetze sie, wie du magst. Ein Spieler darf auch mehrere Figuren haben, zum Beispiel für Begleiter.
- **Kriegsnebel (Spielleiter):** Verdecke eine Karte mit Nebel und wische frei, was deine Runde schon entdeckt hat. Für die Spieler zieht er langsam über die Karte und verdeckt auch Spielerfiguren und deine Markierungen. Farbe, Richtung und Rand stellst du unter „Aussehen“ ein.
- **Karte im eigenen Tab:** „In neuem Tab öffnen“ zeigt die Karte im ganzen Fenster, mit Stempeln, Malen und Würfeln. Praktisch für einen zweiten Bildschirm.
- **Passende Stempelgröße (Spielleiter):** Beim Hochladen oder Bearbeiten einer Karte liegt eine Spielerfigur auf der Vorschau. Zieh sie auf die richtige Größe, zum Beispiel auf ein Feld des Rasters. Die Stempel wachsen dann beim Zoomen mit.
- **Würfelprotokoll (Spielleiter):** Am rechten Rand klappst du die letzten 50 Würfe deiner Runde ein und aus, auch neben der Karte.
- **Bestiarium und Notizen schöner schreiben:** Beschreibungen haben jetzt denselben Editor wie das Kampagnenprotokoll, mit Formatierung, Hinweiskästen und Verweisen auf Spieler, Items, Kreaturen und Aufträge.
- **Konto löschen:** Ganz unten in deinem Profil. Du bestätigst es mit deinem Passwort. Charakter und Items bleiben deiner Gruppe erhalten, aber ohne deinen Benutzernamen.
- **Die Startseite ist jetzt eine Taverne:** Der Wirt begrüßt dich, und jede Kampagne ist ein Tisch, an dem deine Runde sitzt. Jeder Spieler hat eine feste Figur. Große Runden bekommen einen langen Tisch.
- **Hell oder dunkel:** Startseite und Vorlagen-Builder richten sich nach deinem Gerät. Ein Klick auf Sonne oder Mond in der Kopfzeile schaltet um.
- **Bibliothek (Spielleiter):** Grimoires stehen als Bücher im Regal, das gewählte liegt aufgeschlagen darunter. Farbe, Symbol und Text des Einbands suchst du selbst aus.
- **Item-Pakete (Spielleiter):** Beim Import wählst du die Pakete als Schriftrollen aus.
- **Werkstatt (Spielleiter):** Spielvorlagen hängen als Blätter an der Wand, mitgelieferte tragen ein Siegel. Auch der Vorlagen-Builder sieht jetzt aus wie eine Werkstatt.
- **Willkommen in der Taverne:** Neben dem Lager steht jetzt eine kleine Taverne mit Licht im Fenster. Beim Anmelden geht die Tür auf, und du trittst ein.

### Verbessert
- Der Name der Kampagne steht jetzt über dem Tisch.
- Kriegsnebel: Der Spielleiter sieht eine klare Linie, wo der Nebel endet.
- Karten lassen sich doppelt so weit vergrößern wie bisher.
- Fehlt dir in einer Kampagne der Charaktername, zeigt das gelbe Ausrufezeichen jetzt auch im Menü und im Profil, wo du ihn einträgst.
- Kampagne kopieren und löschen findest du jetzt im Menü „…“ am Tisch.
- Das Licht beim Betreten der Taverne ist dunkler und blendet nicht mehr.
- Ungespeicherte Änderungen in den Kampagnen-Einstellungen gehen nicht mehr verloren, wenn du kurz den Tab wechselst.
- **Reiter für Spieler (Spielleiter):** Auch die Unterreiter lassen sich einzeln ausblenden, also Bogen, Inventar, Werkbank, Questbretter und Karten. War bisher „Charakter“ ausgeblendet, fehlt jetzt nur noch der Bogen.

### Sicherer
- Niemand kann dich mehr ohne deine Zustimmung in eine Kampagne eintragen.

### Behoben
- Eigene Würfe rollen jetzt immer sofort los, statt manchmal erst nach ein paar Sekunden.
- Ein falsches aktuelles Passwort im Profil meldet dich nicht mehr ab, du siehst nur noch den Hinweis.
- Auf Karten mit eigener Stempelgröße wächst und schrumpft jetzt auch die Beschriftung mit.
- Verschobene Markierungen springen auf der Karte nicht mehr kurz an die alte Stelle zurück.
- Rezepte mit Mengen wie „1/2“ oder „Etwas“ lassen sich wieder speichern. Die Werkbank rechnet jetzt damit: Verbraucht werden ganze Stücke, zwei Tränke mit je „1/2“ Kraut brauchen also ein Kraut. „Etwas“ zählt als ein Stück.
- Ist kein Tragegewicht eingestellt, gelten wieder die Inventarplätze der Kampagne, und das Inventar zeigt die belegten Plätze.
- Ab neun Personen (mit Spielleiter) sitzt die Runde am langen Tisch.
- Die Spielerbilder sitzen an den Tischen jetzt direkt hinter den Figuren.
- Wer noch keine Kampagne hat, findet einen verlassenen Tisch vor, samt Spinnweben.

## 1.21.0 – 2026-12-06

### Neu
- **Unter der Erde:** Scroll auf der Anmeldeseite nach unten, dort liegt so mancher Schatz. Darunter und am Ende jeder Seite findest du jetzt die Links zu Impressum und Datenschutz.
- Die Schriften kommen jetzt von unserem eigenen Server statt von Google.
- **Mehr zu entdecken auf der Anmeldeseite:** Symbole an den Figuren zeigen, wo es etwas zu sehen gibt. Draufzeigen oder antippen öffnet eine kleine Vorschau. Und neben dem Wolf liegen jetzt zwei kleine W20.
- **Neue Anmeldeseite:** Eine Abenteurergruppe schlägt im Morgenrot ihr Lager auf. Es wird geschmiedet, gezeichnet, im Rucksack gewühlt und gerüstet. Fahr mit der Maus über die Figuren, um zu sehen, wofür sie stehen.
- Das Lager siehst du auch beim Registrieren und beim Zurücksetzen deines Passworts.

### Verbessert
- **Registrierung:** Ein Fragezeichen neben der Rolle erklärt, warum Spieler und Spielleiter getrennte Konten brauchen.

## 1.16.0 – 2026-12-02

### Neu
- **Würfeln für alle sichtbar:** Würfe rollen jetzt direkt über den Bildschirm – bei allen, die die Kampagne offen haben. Mehrere Würfe laufen nacheinander ab. Darunter steht, wer was gewürfelt hat, mit Ergebnis.
- **Würfel-Knopf** unten links: Würfel antippen (W4 bis W100) oder frei eintippen, z. B. „2d6+3“ oder „4d6kh3“. Der DM kann verdeckt würfeln – dann sieht nur er den Wurf.
- Würfe aus dem Charakterbogen und der Ausrüstung erscheinen ebenfalls auf dem Bildschirm.
- **„Letzte Würfe“ mit Rechenweg:** z. B. „7 (1d12) + 6 (1d10) = 13“ oder „19 (2d20kh1: 19+11) + 5 = 24“ – weggelassene Würfel (Vorteil/Nachteil) sind durchgestrichen.
- **3D-Würfel** in deiner Spielerfarbe: Sie kullern mit echter Physik über den Bildschirm, alle sehen denselben Wurf – und oben liegt immer das Ergebnis des Servers.
- **Auf Karten malen:** Über der Karte gibt es jetzt Werkzeuge: **Malen** (Freihand, sieben Farben, drei Strichstärken), **Radierer** (wischt ganze Striche weg) und **Karte bewegen**. Alle in der Kampagne sehen die Zeichnungen, jeder darf malen und radieren.
- **Rückgängig** nimmt deinen letzten Strich zurück. Der DM kann alle Zeichnungen einer Karte auf einmal löschen.
- Mit zwei Fingern lässt sich auch beim Malen zoomen.
- **Aufgeräumte Navigation:** Questbretter und Karten liegen jetzt zusammen im Reiter **„Quests & Karten“** (mit Unterreitern).
- **Reiter für Spieler:** Der DM legt in den Kampagnen-Einstellungen unter „Reiter für Spieler“ fest, welche Reiter jeder Spieler sieht – für alle auf einmal oder für einzelne Spieler. Der DM selbst sieht immer alle Reiter; ein durchgestrichenes Auge zeigt ihm, welche Reiter ausgeblendet sind.

## 1.13.1 – 2026-12-01

### Neu
- **Karten und Questbretter verbinden:** Der DM verknüpft eine Karte mit einem oder mehreren Questbrettern (beim Anlegen/Bearbeiten der Karte oder direkt am Brett über „Karten verknüpfen“). Ein Brett kann auf mehreren Karten liegen.
- Unter einer verknüpften Karte stehen die **Aufträge der Bretter**. Zieh einen Auftrag auf die Karte, um zu markieren, wo er spielt – die Markierung verweist dann auf den Auftrag. Markierte Aufträge springen per Klick zu ihrer Markierung.
- **Protokoll:** Änderungen an Karten und Markierungen erscheinen im Kampagnenprotokoll (nicht bei verborgenen Karten und „nur DM“-Markierungen).
- **Vom Brett zur Karte:** Am Questbrett stehen die verknüpften Karten, im Aushang „Auf Karte zeigen“, wenn der Auftrag markiert ist. Umgekehrt öffnet eine Auftrags-Markierung den Aushang im Questbrett.
- **Karten:** Neuer Reiter „Karte“ in der Kampagne. Der DM lädt beliebig viele Karten hoch (z. B. Weltkarte, Stadtplan) und jeder wählt selbst, welche er ansieht. Zoomen per Mausrad, zwei Fingern oder Knöpfen, verschieben per Ziehen.
- **Allen zeigen:** Der DM kann eine Karte für alle hervorheben – wer den Reiter offen hat, springt dorthin. Karten lassen sich auch vorerst vor Spielern verbergen.
- **Stempel:** Orte markierst du, indem du einen Stempel (Fahne, Stadt, Burg, Lager, Gefahr, Kampf, Schatz, Rätsel, Höhle, Schiff, Turm, Wichtig) auf die Karte ziehst. Jede Markierung hat Text, Farbe und optional einen Verweis auf ein Questbrett, eine Quest, ein Item, eine Kreatur, ein Dokument oder einen Spieler. Markierungen lassen sich verschieben.
- **Wer ist wo?** An jeder Karte siehst du, wer sie gerade ansieht.
- Der DM legt fest, welche Stempel Spieler setzen dürfen (anfangs Fahne und Rätsel). Spieler ändern nur ihre eigenen Markierungen; der DM kann Markierungen nur für sich sichtbar machen.

### Behoben
- DM-Ansicht im Charakter-Reiter: Nach dem Wechsel auf einen anderen Spieler blieb das Inventar manchmal leer.

## 1.11.0 – 2026-11-30

### Neu
- **Magische Gegenstände:** Alle 278 magischen Gegenstände des SRD 5.2 auf Deutsch als eigenes Paket, mit Seltenheit (gewöhnlich bis Artefakt) und Wert. Wo es eindeutig geht, wirken sie direkt im Bogen (z. B. Umhang des Schutzes, Gürtel der Riesenstärke, Rüstung und Schild +1 bis +3).
- **Items auswählen:** In der Vorschau hat jedes Item einen Haken. Abgewählte werden nicht importiert. Items, die genauso heißen wie ein vorhandenes, sind anfangs abgewählt, schon importierte sind gesperrt.
- **Kategorien zuordnen:** Beim Import wählst du für jede Kategorie des Pakets, ob sie neu angelegt wird oder zu einer vorhandenen gehört (z. B. „Munition“ wird zu „Pfeile“).
- **Items importieren:** In der Grimoire-Verwaltung hat jedes Grimoire einen Knopf zum Importieren. Wähle ein vorgefertigtes Paket – **Waffen**, **Rüstungen & Schilde**, **Ausrüstung** und **Werkzeuge** für D&D 5e (SRD 5.2, auf Deutsch, Gewicht in kg) – oder lade eine eigene JSON-Datei hoch. Vorher siehst du, wie viele Items es sind, in welchen Kategorien, und eine Liste. Seltenheiten ordnest du vorhandenen zu oder legst sie neu an. Bereits vorhandene Items werden übersprungen.
- Waffen und Rüstungen bringen ihre **Systemwerte** mit: Angriff und Schaden würfelst du direkt im Bogen, Rüstungen und Schilde setzen die RK.
- **Tragegewicht:** Die Spielvorlage bestimmt, ob Inventare über **Plätze** oder über **Gewicht** begrenzt werden. D&D 5e nutzt jetzt Gewicht: In den Kampagnen-Einstellungen legst du ein Standard-Tragegewicht fest und bei Bedarf ein eigenes je Spieler. Was darüber liegt, ist „zu schwer“ (zählt als temporär), bleibt aber an seinem Platz und lässt sich ablegen oder weitergeben. Die Statusleiste zeigt das getragene Gewicht. Bestehende Kampagnen wechseln erst mit dem Update der Spielvorlage.
- **Spielvorlage in den Kampagnen-Einstellungen:** Vorlage wechseln, Updates, Freigabe für Aufstiege und Item-Ausnahmen findest du jetzt im neuen Reiter „Spielvorlage“ der Kampagnen-Einstellungen statt im Charakter-Reiter.
- **Charakter-Reiter:** Neuer Reiter „Charakter“ in jeder Kampagne mit **Bogen**, **Inventar** und **Werkbank** an einem Ort (der bisherige Reiter „Inventare“ ist darin aufgegangen). Der zuletzt geöffnete Teil wird gemerkt. Als DM wählst du oben einen Spieler oder die Gruppeninventare – die Auswahl gilt für Bogen und Inventar.
- **Charakterbogen:** Der Bogen kommt aus der **Spielvorlage** der Kampagne – bestehende Kampagnen nutzen D&D 5e.
  - Klick auf einen Wert, eine Fertigkeit oder einen Wesenszug **würfelt** (auf dem Server, mit Vorteil/Nachteil und Zielwert). Die letzten Würfe sieht die ganze Gruppe, der DM kann verdeckt würfeln.
  - Trefferpunkte, Zauberplätze und Trefferwürfel direkt im Bogen, **Rasten** per Knopf.
  - **Ausrüstung:** Items aus dem Inventar anlegen; Rüstungen, Schilde und Ringe verändern die Werte automatisch. Mit der Maus über einen unterstrichenen Wert zeigt, wie er sich zusammensetzt. Für alles andere gibt es **sonstige Boni**.
  - **Zauber** aus der Zauberliste der Vorlage hinzufügen und als vorbereitet markieren. Die D&D-Vorlage enthält alle 339 Zauber des SRD 5.2 auf Deutsch, Entfernungen in Metern.
  - Zusätzliche Vorlage **„Pendragon (dt. Ausgabe 1988)“** im Aufbau des deutschen Charakterbogens von 1988.
  - **Fortschritt:** Der DM vergibt EP oder Meilensteine; ist die Schwelle erreicht, führt der **Stufenaufstieg** durch alle Schritte (Trefferpunkte würfeln oder Durchschnitt, Attributspunkte …). Auf Wunsch gibt der DM Aufstiege frei. Bei Pendragon: Erfahrungshäkchen und **Winterphase**.
- **Spielvorlagen** (für DMs, neuer Reiter auf der Startseite): eigene Systeme Schritt für Schritt bauen – Werte, Formeln, Proben, Listen, Ressourcen, Ausrüstungsplätze, Fortschritt, Aufstieg und Bogen-Layout – mit Testcharakter, Vorschau und Prüfung. Export und Import als JSON. Mitgeliefert: D&D 5e, Pendragon und eine leere Vorlage.
- **Systemwerte im Grimoire:** Im Rezept-Dialog legst du je Vorlage fest, auf welchen Platz ein Item gehört, was es verändert und welche Aktionen (z. B. Angriff) es hat. Pro Kampagne gehen Ausnahmen.
- Beim Anlegen einer Kampagne wählst du die Spielvorlage; Updates einer Vorlage übernimmt der DM per Knopfdruck.
- **Köcher:** Name und Anzahl der Plätze kommen aus der Spielvorlage. In den Kampagnen-Einstellungen wählst du nur noch die erlaubten Kategorien und bei Bedarf eine abweichende Zahl je Spieler.
- Neue **Touren** für den Charakterbogen und den Vorlagen-Builder.

### Behoben
- **Kampagne anlegen:** Fehlt das Grimoire oder die Beschreibung, steht der Hinweis jetzt direkt im Formular. **Grimoire anlegen:** Ist die Datenquelle ungültig oder nicht erreichbar, erscheint die Meldung im Dialog statt gar keiner.

## 1.9.2 – 2026-11-29

### Neu
- **Köcher (Munition):** Pfeile und andere Munition haben eigene Plätze unter dem Inventar und zählen nicht mehr zur Inventargröße. Ein Item pro Platz, beliebig viele Stück.
- Einsortieren per **Drag & Drop** oder über das Kontextmenü (**„In Köcher legen“**); zurück genauso oder mit **„Zurück ins Inventar“**.
- Der DM legt in den Kampagnen-Einstellungen (Inventar) fest, wie der Bereich heißt, welche Kategorien hinein dürfen und wie viele Plätze jeder Spieler hat. Bei 0 ist der Bereich ausgeblendet.
- Die Ausrüstungsplätze sind noch in Arbeit („Coming soon“).
- **Verweise im Kampagnenprotokoll:** Items, Kreaturen/NPCs, Dokumente und Quests erscheinen als farbige Markierung. Ein Klick öffnet die Details, egal in welchem Reiter du gerade bist. Spielernamen sind hervorgehoben.
- **Verweise in Session-Notizen:** Der DM fügt über den Knopf **„Verweis“** in der Werkzeugleiste einen Eintrag ein (Auswahl nach Art, Suche nach Name). Mit **„Vorschau“** sieht er die Notiz so, wie die Spieler sie sehen.
- Kennst du einen Eintrag nicht (fehlende Rechte), siehst du nur den Namen, **rot hinterlegt**. Gelöschte Einträge erscheinen als normaler Text.
- Gilt für neue Einträge; ältere Protokolle und Notizen bleiben unverändert.
- **Werkbank mit Gruppeninventaren:** Fehlt dir eine Zutat, liegt sie aber in einem Gruppeninventar, kannst du trotzdem herstellen. Dein eigenes Inventar wird immer zuerst genutzt, nur der fehlende Rest kommt aus dem Gruppeninventar.
- Schon vorher siehst du es: Rezepte, die Zutaten aus einem Gruppeninventar brauchen, haben in der Liste ein Gruppen-Symbol, und an der Zutat steht, wie viel aus welchem Inventar kommt.
- Beim Herstellen wählst du, aus welchem Gruppeninventar die fehlenden Zutaten genommen werden.

### Behoben
- **Inventargröße pro Spieler** (Kampagnen-Einstellungen → Grimoire & Spieler → Spieler aufklappen, nur bei begrenztem Inventar) wird jetzt gespeichert und gilt. Leer = Standardgröße der Kampagne.
- **Drag & Drop im Inventar:** Ein Item landet jetzt auf dem Feld unter dem Mauszeiger bzw. Finger. Vorher musste man je nach Fenstergröße leicht schräg oberhalb zielen.
- Session-Notizen: Der Knopf **„Verweis einfügen“** sitzt jetzt gut sichtbar über dem Editor (war am Rand abgeschnitten).
- Hinweistexte und Menüs der Werkzeugleiste werden nicht mehr verdeckt.
- **Hinweisboxen** (Info, Tipp, Warnung …), **Bilder** und **Tabellen** im Editor funktionieren wieder; Hinweisboxen sehen die Spieler als farbige Kästen.

## 1.3.0 – 2026-11-17

### Neu
- **Passwort vergessen?** Bei der Registrierung wählst du, wie du wieder an dein Konto kommst: **über deinen DM** (ohne E-Mail – er erstellt dir ein Einmal-Passwort) oder **per E-Mail** (du setzt dein Passwort selbst über einen Link zurück). Ändern kannst du das jederzeit im Profil.
- **Für DMs:** In den Kampagnen-Einstellungen (Reiter „Grimoire & Spieler“) erstellst du Einmal-Passwörter für deine Spieler. Nach der Anmeldung damit wählen sie direkt ein neues Passwort.
- DMs brauchen jetzt eine E-Mail-Adresse, damit sie ihr Passwort selbst zurücksetzen können.

### Sicherer
- Nach mehreren falschen Passwörtern wird die Anmeldung für eine Weile gebremst. Wer gemeinsam im selben WLAN spielt, wird dadurch nicht ausgesperrt.
- Nach einer Passwortänderung werden alle anderen angemeldeten Geräte abgemeldet.

## 1.2.0 – 2026-11-15

### Neu
- **Werkbank:** Crafting neu gestaltet. Links alle Rezepte, sortiert danach, ob du sie herstellen kannst (Filter „Herstellbar“, „Fast“, „Alle“), rechts die Zutaten als Plätze mit Vorrat. Mehrere auf einmal herstellen; fehlt eine Zutat, die du selbst herstellen kannst, führt „Erst herstellen“ direkt dorthin.
- **Questbrett:** ein Brett je Stadt als Reiter, Aushänge als Pergament mit Siegel (Art) und Stempel (Status). Ein Klick öffnet den Aushang groß – annehmen, erledigen, zurückgeben, bearbeiten und löschen funktionieren jetzt auch am Handy.
- **Meine Aufträge:** deine angenommenen Quests über allen Brettern, und am Aushang steht, wer ihn angenommen hat.
- **Einführungstouren:** Startseite, Kampagne und Inventar erklären sich beim ersten Besuch selbst. Über das **?** oben rechts lässt sich die Tour der aktuellen Seite jederzeit erneut starten.
- **Was ist neu?** Dieses Fenster zeigt, was sich seit deinem letzten Besuch geändert hat. Ein Punkt am Symbol bedeutet: Es gibt Neuigkeiten.
- **Ware:** Items lassen sich als „zum Verkauf“ markieren (grüner Rahmen und Preisschild im Inventar).
- **Charakterbild je Kampagne:** im Profil einstellbar, sichtbar auf den Kampagnenkarten, in der Kopfzeile, im Inventar und im Kampagnenprotokoll.
- **Rechte für Spieler (DM):** Ausnahmen für einzelne Rezepte, z. B. Relikte gesperrt, aber ein bestimmtes Relikt teilweise sichtbar.
- Spieler mit dem Recht **„Tracking bearbeiten“** können Zeit, Wetter und Region weiterschalten; mit **„Bestiarium bearbeiten“** auch fremde Einträge ändern.

### Verbessert
- Bilder laden deutlich schneller (kleine Vorschauen im Inventar, Crafting und auf den Karten).
- Das Kampagnenprotokoll zeigt Charakternamen statt Usernamen.
- Essen und Schlüssel teilen sich jeweils einen Platz im Inventar.

### Behoben
- Angenommene Quests ließen sich nicht als erledigt markieren.
- Rechte im Einstellungsdialog ließen sich nicht speichern.
- Gruppeninventare zeigten Items auf hohen Plätzen nicht an.
- Bearbeitete Grimoire-Items wurden versehentlich zu freien Items.
