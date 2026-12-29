/**
 * Texte der rechtlichen Seiten (Markdown, Deutsch und Englisch). Persönliche Angaben nur über `legalConfig` (.env),
 * nie hier eintragen – das Repository ist öffentlich. Standardtexte für eine private, kostenlose Web-App ohne Tracking;
 * vor der Veröffentlichung prüfen (keine Rechtsberatung). Bei neuen Datenarten, Diensten oder Paketen hier nachziehen.
 */
import { appConfig, legalConfig } from '@/lib/config';
import type { LegalSlug } from '@/lib/legal';

type Lang = 'de' | 'en';

const missing = (lang: Lang) => (lang === 'de' ? '[nicht hinterlegt]' : '[not set]');

function contact(lang: Lang) {
    const v = (value: string) => value || missing(lang);
    const lines = [v(legalConfig.name), v(legalConfig.street), v(legalConfig.city)];
    if (legalConfig.country) lines.push(legalConfig.country);
    return lines.join('  \n');
}

const mail = (lang: Lang) => (legalConfig.email ? `[${legalConfig.email}](mailto:${legalConfig.email})` : missing(lang));
const phone = (lang: Lang) => (legalConfig.phone ? `  \n${lang === 'de' ? 'Telefon' : 'Phone'}: ${legalConfig.phone}` : '');

const imprint: Record<Lang, () => string> = {
    de: () => `## Angaben gemäß § 5 DDG

${contact('de')}

## Kontakt

E-Mail: ${mail('de')}${phone('de')}

## Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV

${contact('de')}

## Über ${appConfig.appName}

${appConfig.appName} ist ein privat betriebenes, nicht kommerzielles Werkzeug für Pen-&-Paper-Runden. Inhalte von Kampagnen, Grimoires, Notizen und Karten stellen die jeweiligen Spielleiter und Spieler selbst ein.

## Haftung für Inhalte

Die Inhalte dieser Seiten werden mit Sorgfalt erstellt. Für Richtigkeit, Vollständigkeit und Aktualität wird keine Gewähr übernommen. Für Inhalte, die Nutzer selbst einstellen, sind diese selbst verantwortlich. Werden uns Rechtsverletzungen bekannt, entfernen wir die betreffenden Inhalte umgehend.

## Haftung für Links

Externe Links führen zu Inhalten Dritter, auf die wir keinen Einfluss haben. Für diese Inhalte ist der jeweilige Anbieter verantwortlich. Bei Bekanntwerden von Rechtsverletzungen entfernen wir solche Links umgehend.

## Urheberrecht

Die Gestaltung und die selbst erstellten Inhalte dieser App unterliegen dem Urheberrecht. Inhalte Dritter sind als solche gekennzeichnet; die Quellen und Lizenzen stehen unter „Lizenzen und Quellen“.

## Verbraucherstreitbeilegung

Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.`,
    en: () => `## Information pursuant to § 5 DDG (German Digital Services Act)

${contact('en')}

## Contact

Email: ${mail('en')}${phone('en')}

## Responsible for content pursuant to § 18 (2) MStV

${contact('en')}

## About ${appConfig.appName}

${appConfig.appName} is a privately run, non-commercial tool for tabletop role-playing groups. Content of campaigns, grimoires, notes and maps is added by the game masters and players themselves.

## Liability for content

The content of these pages is created with care. No guarantee is given for correctness, completeness or timeliness. Users are responsible for the content they add themselves. If we become aware of any infringement, we will remove the content concerned immediately.

## Liability for links

External links lead to third-party content over which we have no control. The respective provider is responsible for that content. If we become aware of any infringement, we will remove such links immediately.

## Copyright

The design and our own content of this app are protected by copyright. Third-party content is marked as such; sources and licenses are listed under "Licenses and sources".

## Consumer dispute resolution

We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.`,
};

const privacy: Record<Lang, () => string> = {
    de: () => `## 1. Verantwortlicher

${contact('de')}

E-Mail: ${mail('de')}

## 2. Das Wichtigste in Kürze

- Keine Werbung, kein Tracking, keine Analyse-Werkzeuge, keine Profile.
- Schriften, Bilder und 3D-Würfel liegen auf unserem Server; beim Aufruf werden keine Daten an Google oder andere Dritte übertragen.
- Wir speichern nur, was für den Betrieb und Ihr Konto nötig ist.

## 3. Hosting und Server-Protokolle

Die App läuft auf einem gemieteten Server${legalConfig.hoster ? ` bei ${legalConfig.hoster}` : ''}. Mit dem Hoster besteht ein Vertrag zur Auftragsverarbeitung (Art. 28 DSGVO).

Bei jeder Anfrage an den Server protokollieren wir: Zeitpunkt, IP-Adresse, aufgerufene Adresse, Statuscode, Dauer, eine zufällige Anfrage-Nummer und – nach der Anmeldung – den Benutzernamen. Passwörter, Inhalte und Anmelde-Token werden nicht protokolliert. Zweck: Betrieb, Fehlersuche und Abwehr von Angriffen. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einem sicheren, funktionierenden Dienst). Die Protokolle werden nach 30 Tagen gelöscht; Fehlerprotokolle werden fortlaufend überschrieben.

## 4. Konto

Bei der Registrierung speichern wir Benutzername, Passwort (nur als nicht umkehrbarer Hash), die gewählte Rolle (Spielleiter oder Spieler) und die Art der Passwort-Wiederherstellung. Freiwillig: E-Mail-Adresse, Profilbild, Sprache. Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO (Nutzungsvertrag).

**Anmeldeschutz:** Nach mehreren Fehlversuchen wird die Anmeldung für eine IP-Adresse bzw. einen Benutzernamen vorübergehend gesperrt. Diese Zähler liegen nur im Arbeitsspeicher und verfallen nach 15 Minuten oder beim Neustart (Art. 6 Abs. 1 lit. f DSGVO).

## 5. E-Mails

Haben Sie eine E-Mail-Adresse hinterlegt, nutzen wir sie ausschließlich für die Bestätigung der Adresse und zum Zurücksetzen des Passworts. Kein Newsletter, keine Werbung. Der Versand läuft über unseren Mailserver oder einen beauftragten Versanddienst (Auftragsverarbeitung). Links in diesen Mails enthalten einen Einmal-Code, von dem wir nur einen Hash speichern.

## 6. Kampagnen, Grimoires und Inhalte

Was Sie in Kampagnen eingeben (Charaktername und -bild, Charakterbogen, Inventar, Notizen, Kreaturen, Aufträge, Karten mit Markierungen und Zeichnungen, Würfe, Session-Notizen), speichern wir, damit Sie und Ihre Mitspieler damit arbeiten können. Viele Aktionen erscheinen im Kampagnenprotokoll, das alle Mitglieder der Kampagne sehen. Solange Sie eine Kampagne geöffnet haben, sehen andere Mitglieder, dass Sie online sind und welche Karte Sie gerade geöffnet haben; die Spielleitung sieht zusätzlich den Bereich (z. B. Reiter oder geöffneter Charakterbogen). Online-Status und aktueller Bereich werden nur während der Sitzung im Arbeitsspeicher des Servers gehalten und nicht gespeichert. Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO.

Die Inhalte eines Grimoires liegen in einer eigenen Datenbank. Diese kann auch vom jeweiligen Spielleiter selbst bereitgestellt werden; dann liegen die Kampagneninhalte auf dessen Server.

Hochgeladene Bilder werden verkleinert und als Datei gespeichert. Sie sind nur über zeitlich begrenzte, signierte Adressen abrufbar.

## 7. Cookies und lokaler Speicher

Wir setzen ein einziges Cookie: \`tavern-theme\` (hell oder dunkel, 1 Jahr). Im lokalen Speicher Ihres Browsers liegen Ihr Anmelde-Token, Ihre Sitzungsdaten und Anzeige-Einstellungen (Sprache, Ansichten, Fensterpositionen). Das alles ist für die gewünschte Funktion technisch nötig (§ 25 Abs. 2 Nr. 2 TDDDG) und wird nicht ausgewertet. Beim Abmelden werden Token und Sitzung entfernt.

## 8. Weitergabe

Wir verkaufen keine Daten und geben sie nicht an Dritte weiter, außer an die genannten Auftragsverarbeiter (Hosting, E-Mail) oder wenn wir gesetzlich dazu verpflichtet sind. Eine Übermittlung in Länder außerhalb der EU findet durch uns nicht statt.

## 9. Speicherdauer und Löschung

Ihre Daten bleiben gespeichert, solange Ihr Konto besteht. Im Profil können Sie Ihr Konto jederzeit löschen. Dabei werden Benutzername, Passwort, E-Mail-Adresse und Profilbild gelöscht; Charaktere und Gegenstände in fremden Kampagnen bleiben ohne Bezug zu Ihrem Namen erhalten, damit die Runde weiterspielen kann. Spielleiter löschen eigene Kampagnen und Grimoires vorher selbst.

## 10. Ihre Rechte

Sie haben das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21). Eine Nachricht an die oben genannte Adresse genügt.

Sie können sich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO), zum Beispiel bei der Behörde Ihres Wohnorts.

## 11. Keine automatisierten Entscheidungen

Es findet keine automatisierte Entscheidungsfindung und kein Profiling statt.`,
    en: () => `## 1. Controller

${contact('en')}

Email: ${mail('en')}

## 2. In short

- No ads, no tracking, no analytics, no profiling.
- Fonts, images and 3D dice are served from our own server; no data is sent to Google or other third parties when you open the app.
- We only store what is needed to run the service and your account.

## 3. Hosting and server logs

The app runs on a rented server${legalConfig.hoster ? ` at ${legalConfig.hoster}` : ''}. A data processing agreement (Art. 28 GDPR) is in place with the host.

For every request to the server we log: time, IP address, requested address, status code, duration, a random request number and – once signed in – the username. Passwords, content and login tokens are never logged. Purpose: operation, troubleshooting and protection against attacks. Legal basis: Art. 6(1)(f) GDPR (legitimate interest in a secure, working service). Logs are deleted after 30 days; error logs are overwritten continuously.

## 4. Account

When you register we store your username, your password (only as an irreversible hash), the chosen role (game master or player) and your password recovery method. Optional: email address, profile picture, language. Legal basis: Art. 6(1)(b) GDPR (terms of use).

**Login protection:** after several failed attempts, sign-in is blocked temporarily for an IP address or username. These counters exist only in memory and expire after 15 minutes or on restart (Art. 6(1)(f) GDPR).

## 5. Emails

If you add an email address, we only use it to confirm the address and to reset your password. No newsletter, no advertising. Emails are sent through our mail server or a contracted email service (data processing). Links in these emails contain a one-time code of which we only store a hash.

## 6. Campaigns, grimoires and content

What you enter in campaigns (character name and picture, character sheet, inventory, notes, creatures, quests, maps with markers and drawings, rolls, session notes) is stored so that you and your fellow players can work with it. Many actions appear in the campaign log, which all members of the campaign can see. While you have a campaign open, other members see that you are online and which map you have open; the game master also sees the area (e.g. tab or open character sheet). Online status and current area are only kept in the server's memory during the session and are not stored. Legal basis: Art. 6(1)(b) GDPR.

A grimoire's content lives in a separate database, which may also be provided by the game master; in that case the campaign content is stored on their server.

Uploaded images are resized and stored as files. They can only be accessed through signed addresses that expire.

## 7. Cookies and local storage

We set a single cookie: \`tavern-theme\` (light or dark, 1 year). Your browser's local storage holds your login token, your session data and display settings (language, views, window positions). All of this is technically necessary for the function you requested (§ 25(2) no. 2 TDDDG) and is not analysed. Signing out removes token and session.

## 8. Disclosure

We do not sell data and do not pass it on to third parties, except to the processors named above (hosting, email) or where we are legally required to. We do not transfer data to countries outside the EU.

## 9. Retention and deletion

Your data is kept as long as your account exists. You can delete your account at any time in your profile. This deletes your username, password, email address and profile picture; characters and items in other people's campaigns remain without any link to your name so the group can keep playing. Game masters delete their own campaigns and grimoires beforehand.

## 10. Your rights

You have the right of access (Art. 15 GDPR), rectification (Art. 16), erasure (Art. 17), restriction of processing (Art. 18), data portability (Art. 20) and to object to processing based on legitimate interests (Art. 21). A message to the address above is enough.

You can also lodge a complaint with a data protection supervisory authority (Art. 77 GDPR), for example the one where you live.

## 11. No automated decisions

There is no automated decision-making and no profiling.`,
};

const licenses: Record<Lang, () => string> = {
    de: () => `## Spielinhalte

- **System Reference Document 5.2.1** („SRD 5.2.1“) von Wizards of the Coast LLC, [dndbeyond.com/srd](https://www.dndbeyond.com/srd), lizenziert unter [Creative Commons Namensnennung 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/legalcode). Verwendet in der Vorlage „D&D 5e“ sowie den Item- und Monster-Paketen. Änderungen: ins Deutsche übersetzt, Maße in Meter umgerechnet, als Vorlagen- und Paketdaten aufbereitet.
- **System Reference Document 5.1** („SRD 5.1“) von Wizards of the Coast LLC, [dnd.wizards.com/resources/systems-reference-document](https://dnd.wizards.com/resources/systems-reference-document), lizenziert unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode). Verwendet in der Vorlage „D&D 5e (2014)“ (Klassen, Völker, Hintergründe nach 2014). Änderungen: ins Deutsche übersetzt, Maße in Meter umgerechnet, als Vorlagendaten aufbereitet.
- Weitere Unterklassen, die Klasse Magieschmied, die Spezies Aasimar und Inhalte aus späteren Büchern sind **eigene Kurzfassungen**, in der Vorlage gekennzeichnet und nicht Teil der CC-BY-Lizenz. Die Tabelle wilder Magie ist selbst geschrieben.
- Das Monster-Paket „NPCs & Tiere für den Alltag“ ist selbst erstellt. Weitere Monster-Pakete nach Büchern von Wizards of the Coast (z. B. „Volo's Guide to Monsters“, „Monster Manual“ 2024), sofern auf diesem Server vorhanden, enthalten **eigene Kurztexte** für den privaten Spieltisch, sind nicht Teil des SRD und stehen nicht unter CC BY 4.0.
- **Basic Roleplaying** ist ein Spiel und eine Marke von Chaosium Inc. Die Vorlage „Basic Roleplaying (BRP)“ folgt der Spielmechanik von „Basic Roleplaying: Universal Game Engine“, veröffentlicht unter der [ORC-Lizenz](https://www.chaosium.com/orclicense/), und enthält nur Struktur, Zahlenwerte und eigene Kurztexte. Keine Verbindung zu Chaosium.
- **Pendragon** ist eine Marke von Chaosium Inc. (deutsche Ausgabe 1988: Fantasy Productions). Die Vorlagen enthalten nur Struktur und Begriffe, keine Regeltexte. Keine Verbindung zu Chaosium.

## Symbole und Schriften

- Monsterbilder im D&D-Monsterpaket aus der [D&D 5e SRD API](https://www.dnd5eapi.co) (5e-bits), verkleinert.
- Kartensymbole und Symbole für Zustände von [game-icons.net](https://game-icons.net) (Lorc, Delapouite, sbed und weitere), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Unverändert, eingefärbt beim Anzeigen.
- Oberflächen-Symbole: [Lucide](https://lucide.dev), ISC-Lizenz.
- Schriften Playfair Display, PT Sans, PT Serif und Special Elite, [SIL Open Font License 1.1](https://openfontlicense.org). Lokal ausgeliefert.
- Zeichnungen der Taverne, des Kartentischs und der Kampagnen-Designs sind für ${appConfig.appName} erstellt.

## Software

${appConfig.appName} baut auf Open-Source-Software auf, unter anderem:

| Paket | Lizenz |
|---|---|
| Next.js, React, TanStack Query, Radix UI, Tailwind CSS, dnd-kit, zod, axios, react-hook-form, MDXEditor, react-markdown | MIT |
| driver.js, @robinkirch/dice-box | MIT |
| Babylon.js (3D-Würfel) | Apache 2.0 |
| Express, mysql2, winston, helmet, jsonwebtoken | MIT |
| sharp (Bilder) | Apache 2.0, libvips LGPL 3.0 |
| bcryptjs | BSD-3-Clause |
| nodemailer | MIT-0 |

Die vollständigen Lizenztexte liegen den jeweiligen Paketen bei.`,
    en: () => `## Game content

- **System Reference Document 5.2.1** ("SRD 5.2.1") by Wizards of the Coast LLC, [dndbeyond.com/srd](https://www.dndbeyond.com/srd), licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/legalcode). Used in the "D&D 5e" template and the item and monster packages. Changes: translated into German, measurements converted to metres, prepared as template and package data.
- **System Reference Document 5.1** ("SRD 5.1") by Wizards of the Coast LLC, [dnd.wizards.com/resources/systems-reference-document](https://dnd.wizards.com/resources/systems-reference-document), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode). Used in the "D&D 5e (2014)" template (classes, races, backgrounds as of 2014). Changes: translated into German, measurements converted to metres, prepared as template data.
- Further subclasses, the artificer class, the Aasimar species and content from later books are **our own summaries**, marked in the template and not covered by the CC BY license. The wild magic table is our own.
- The monster package "Everyday NPCs & Animals" is our own. Further monster packages based on books by Wizards of the Coast (e.g. "Volo's Guide to Monsters", "Monster Manual" 2024), where present on this server, contain **our own short texts** for private play, are not part of the SRD and are not covered by CC BY 4.0.
- **Basic Roleplaying** is a game and trademark of Chaosium Inc. The "Basic Roleplaying (BRP)" template follows the mechanics of "Basic Roleplaying: Universal Game Engine", published under the [ORC License](https://www.chaosium.com/orclicense/), and contains structure, numbers and our own short texts only. Not affiliated with Chaosium.
- **Pendragon** is a trademark of Chaosium Inc. (German edition 1988: Fantasy Productions). The templates contain structure and terms only, no rules text. Not affiliated with Chaosium.

## Icons and fonts

- Monster images in the D&D monster package from the [D&D 5e SRD API](https://www.dnd5eapi.co) (5e-bits), resized.
- Map and condition icons from [game-icons.net](https://game-icons.net) (Lorc, Delapouite, sbed and others), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Unchanged, coloured on display.
- Interface icons: [Lucide](https://lucide.dev), ISC license.
- Fonts Playfair Display, PT Sans, PT Serif and Special Elite, [SIL Open Font License 1.1](https://openfontlicense.org). Served locally.
- Drawings of the tavern, the map table and the campaign designs were made for ${appConfig.appName}.

## Software

${appConfig.appName} is built on open-source software, including:

| Package | License |
|---|---|
| Next.js, React, TanStack Query, Radix UI, Tailwind CSS, dnd-kit, zod, axios, react-hook-form, MDXEditor, react-markdown | MIT |
| driver.js, @robinkirch/dice-box | MIT |
| Babylon.js (3D dice) | Apache 2.0 |
| Express, mysql2, winston, helmet, jsonwebtoken | MIT |
| sharp (images) | Apache 2.0, libvips LGPL 3.0 |
| bcryptjs | BSD-3-Clause |
| nodemailer | MIT-0 |

The full license texts come with each package.`,
};

const contactPage: Record<Lang, () => string> = {
    de: () => `Fragen, Fehler, Ideen für ${appConfig.appName} oder ein Anliegen zum Datenschutz? Schreiben Sie uns:

**E-Mail:** ${mail('de')}${phone('de')}

## Anschrift

${contact('de')}

## Hinweise

- Bei Fehlern helfen Browser, Gerät und – falls angezeigt – die **Ref-Nummer** aus der Fehlermeldung.
- **Passwort vergessen?** Mit hinterlegter E-Mail-Adresse über „Passwort vergessen“ auf der Anmeldeseite, sonst erstellt Ihr Spielleiter ein Einmal-Passwort.
- Bitte schicken Sie keine Passwörter per E-Mail.`,
    en: () => `Questions, bugs, ideas for ${appConfig.appName} or a privacy request? Write to us:

**Email:** ${mail('en')}${phone('en')}

## Address

${contact('en')}

## Good to know

- For bugs, your browser, device and – if shown – the **Ref number** from the error message help.
- **Forgot your password?** With an email address on file use "Forgot password" on the sign-in page, otherwise your game master can create a one-time password.
- Please never send passwords by email.`,
};

const TEXTS: Record<LegalSlug, Record<Lang, () => string>> = { imprint, privacy, licenses, contact: contactPage };

export function legalText(slug: LegalSlug, language: string): string {
    return TEXTS[slug][language === 'de' ? 'de' : 'en']();
}
