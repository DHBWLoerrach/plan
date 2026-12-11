# DHBW Lörrach Plan

Webanwendung zur Planung und Veröffentlichung der Blockpläne der DHBW Lörrach:
Theorie- und Praxisphasen sowie prüfungsrelevante Termine je Kurs. Geplant und
veröffentlicht wird der einzelne Kurs; Blockpläne entstehen daraus als Darstellung
in einem gewählten Zuschnitt innerhalb eines Jahrgangs — ein einzelner Kurs, der
ganze Jahrgang oder ein Studiengang beziehungsweise ein Bereich darin.
Intern zeigt dieselbe Kursseite außerdem den aktuellen Vorlesungskalender aus dem
DHBW-Kalendersystem ausschließlich lesend an. Seine Kalendertermine werden nicht
in den Planungsstand übernommen und nicht mit ihm veröffentlicht. Woche, Monat und
chronologische Liste sind direkt adressierbare Ansichten desselben externen Feeds.
Nach der Anmeldung öffnet die Seite **Tagesplan** (`/intern/heute`): Sie zeigt für jeden
Kurs der eigenen Bereiche, dessen Studienzeitraum den heutigen Tag umfasst, die
Kalendertermine des Tages aus demselben Feed. Sie blättert tageweise vor und zurück
(`/intern/heute?datum=JJJJ-MM-TT`, von 1900 bis 2199) und zeigt dann die Kurse, die an diesem Tag studieren. Ein solcher
Link führt auch über die Anmeldung hinweg zu seinem Tag. Eine Seite mit Datum verlinkt jeden
Tag mit Datum, auch den heutigen; so führt sie auch nach Mitternacht noch zu den Tagen, die
sie nennt, und ein Datum, das heute ist, landet wieder bei `/intern/heute`. Ein gewählter Bereich gilt
an jedem Tag, auch wenn zu wenige Kurse studieren, um die Auswahl sonst anzubieten.
Jeder andere Tag lässt sich als Datum eintippen oder im Kalender wählen, der die Tage mit
Kalenderterminen im gewählten Bereich oder den eigenen Bereichen markiert.
Am heutigen Tag steht darüber die Tafel „Jetzt“: welche Termine gerade laufen und
welche als Nächstes beginnen, mit der verbleibenden Zeit.
Neben der Liste zeigt das Raster (`?ansicht=raster`) die Kurse als Zeilen über den
Stunden von 7 bis 20 Uhr, am heutigen Tag mit einer Linie für „jetzt“; jeder Termin
öffnet dort seine Details mit Ort, Online-Raum und Beschreibung.
Die Blockplanung ist der erste Baustein einer breiter angelegten
Anwendung für den Studienbetrieb.

Die Anwendung trägt den Produktnamen **DHBW Lörrach Plan** und ist für den Betrieb
unter `https://plan.apps.szi.dhbw-loerrach.de` vorgesehen. Repository und Container-Image
heißen entsprechend `plan`; die Datenbankdatei trägt weiterhin den früheren Namen
`dhbw-mgmt`.

## Stand

Planungs- und Veröffentlichungseinheit ist der Kurs, der Blockplan ist die
veröffentlichte Darstellung eines Zuschnitts (siehe
[ADR 0010](docs/adr/0010-kurs-als-planungs-und-veroeffentlichungseinheit.md) und
[ADR 0011](docs/adr/0011-systemweite-leseeinsicht-in-kurse.md)). Intern ist der
Kurs zugleich der Bearbeitungsgegenstand und hat genau eine Adresse, die alles
trägt, was ihn betrifft: Im Planungsstand wird er als eine chronologische Liste
bearbeitet, die Kurse desselben Jahrgangs stehen in einer eigenen Ansicht nur zum
Vergleich daneben
([ADR 0013](docs/adr/0013-kurs-als-bearbeitungsgegenstand-vergleich-als-vorschau.md)).
Sein Zustand ist allein die Veröffentlichung — eine zweite Kennzeichnung „in Arbeit“
gibt es nicht mehr
([ADR 0014](docs/adr/0014-in-arbeit-entfaellt.md)).

Der aktuelle Funktions- und Regelumfang wird nicht zusätzlich in einem
Spezifikationsdokument nacherzählt. Maßgeblich sind Anwendungscode,
Datenbankschema und automatisierte Tests. [`CONTEXT.md`](CONTEXT.md) legt die
Domänensprache fest, die [`ADR`](docs/adr/) erklären grundlegende Entscheidungen.

Offen ist die Datenschutzerklärung: Der Footer verweist auf die allgemeinen
DHBW-Hinweise, während [`docs/ARCHITEKTUR_UND_BETRIEB.md`](docs/ARCHITEKTUR_UND_BETRIEB.md)
eine Beschreibung der konkreten Verarbeitungen dieser Anwendung verlangt. Ein
produktives Deployment hat noch nicht stattgefunden.

## Ausblick

Nach der Blockplanung soll die Anwendung um weitere Themen des Studienbetriebs wachsen — etwa um
Studienverlauf und Curricula, Vorlesungsplanung und Dozierendenmanagement. Diese
Bereiche sind bewusst noch nicht spezifiziert; die kanonische Domänensprache in
[`CONTEXT.md`](CONTEXT.md) umfasst ausschließlich die Blockplanung. Dass
der Kurs seine Planangaben selbst trägt, ist die Voraussetzung dafür, dass diese
Themen später ohne Bruch an ihm andocken können.

## Dokumentation

- [`CONTEXT.md`](CONTEXT.md) — kanonische Domänensprache
- [`docs/ARCHITEKTUR_UND_BETRIEB.md`](docs/ARCHITEKTUR_UND_BETRIEB.md) — Systemgrenzen und externer Betriebsrahmen
- [`docs/BETRIEBSHANDBUCH.md`](docs/BETRIEBSHANDBUCH.md) — Sicherung, Migration, Wiederherstellung und Notfallbefehle
- [`docs/OEFFENTLICHE_API.md`](docs/OEFFENTLICHE_API.md) — externer Vertrag der öffentlichen API
- [`docs/BARRIEREFREIHEIT.md`](docs/BARRIEREFREIHEIT.md) — verbindliche Gestaltungs- und Abnahmekriterien
- [`docs/SEED-DATEN.md`](docs/SEED-DATEN.md) — verbindlicher initialer Stammdatensatz
- [`docs/adr/`](docs/adr/) — Architekturentscheidungen mit Begründung

## Entwicklung

Für die erste Einrichtung die Vorlage kopieren und die lokale Konfiguration nur für das eigene Konto lesbar machen.

```bash
npm install
cp -n env.example .env.local
chmod 600 .env.local
```

Ist `BETTER_AUTH_SECRET=` noch leer, mit `openssl rand -hex 32` einen Schlüssel erzeugen und die
Ausgabe in `.env.local` hinter dem Gleichheitszeichen eintragen. Den Schlüssel für weitere Starts
beibehalten. Auch die lokalen Betriebsbefehle lesen diese Datei. Die Produktion erhält einen eigenen Schlüssel.

```bash
npm run dev    # http://localhost:3000
npm run build
npm run lint
```

Der erste Start legt `data/dhbw-mgmt.sqlite` an, spielt die Migrationen ein und
schreibt die Bereiche und Studiengänge aus [`docs/SEED-DATEN.md`](docs/SEED-DATEN.md).
Der Seed läuft bei jedem Start idempotent mit; einen gesonderten Befehl gibt es nicht.

`DHBW_CALENDAR_URL_TEMPLATE` ist optional und muss genau den Platzhalter `{course}`
enthalten. Ohne Angabe verwendet die Anwendung die Adresse aus [`env.example`](env.example). Eine Angabe
ohne diesen Platzhalter wird beim Start abgewiesen und nicht als vorübergehend nicht
erreichbarer Kalender ausgegeben. Der
Vorlesungskalender ist nur für interne Konten mit systemweiter Kurseinsicht erreichbar;
Feeds werden pro Anwendungsprozess zehn Minuten zwischengespeichert, ebenso die Auskunft,
dass es für einen Kurs keinen Feed gibt; ein nicht erreichbares Kalendersystem wird für
eine Minute nicht erneut gefragt.

Das erste Systemadministrationskonto anlegen — der Befehl gibt den einmalig
verwendbaren Passwortlink auf der Standardausgabe aus:

```bash
npm run bootstrap:admin -- --email <dienstliche-e-mail>
```

Zum Zurücksetzen der lokalen Datenbank `rm -f data/dhbw-mgmt.sqlite*` ausführen
(die WAL-Dateien müssen mit weg) und danach Seed und Bootstrap wiederholen.

Die Betriebsbefehle laufen auch lokal; ihr Zusammenspiel steht im
[Betriebshandbuch](docs/BETRIEBSHANDBUCH.md):

```bash
npm run migrate:db                         # ausstehende Migrationen anwenden
npm run backup:db -- --to <zieldatei>      # geprüfte Sicherung erstellen
npm run restore:db -- --from <snapshot>    # Sicherung bei gestoppter Anwendung einspielen
```
