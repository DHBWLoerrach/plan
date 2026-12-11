# Architektur und Betriebsrahmen

Dieses Dokument hält nur Systemgrenzen und betriebliche Annahmen fest, die nicht zuverlässig aus
dem Repository ausführbar hervorgehen. Der aktuelle technische Ist-Stand steht in Code,
Konfiguration, Datenbankschema und Tests. Begründungen grundlegender Entscheidungen stehen in den
[`ADR`](adr/), konkrete Betriebsbefehle im [Betriebshandbuch](BETRIEBSHANDBUCH.md).

## Systemgrenze

Die Anwendung wird als eine Next.js-Anwendung mit einer persistenten SQLite-Datenbank betrieben.
Öffentliche Seiten und die schreibgeschützte öffentliche API sind ohne Anmeldung erreichbar;
Planung und Administration liegen hinter der internen Anmeldung. Die API besitzt mit
[`OEFFENTLICHE_API.md`](OEFFENTLICHE_API.md) einen eigenen externen Vertrag.

Für die SQLite-Datei darf es nur eine schreibende Anwendungsinstanz geben. Horizontale Skalierung
oder mehrere nebenläufig schreibende Container erfordern deshalb zuvor eine neue Datenbank- und
Bereitstellungsentscheidung. Die Anwendung versendet keine E-Mails und betreibt keinen eigenen
Scheduler.

Neben der Anwendung schreiben nur die Betriebsbefehle in dieselbe Datei, etwa die Vergabe eines
Notfall-Passwortlinks bei laufendem Betrieb. Jede Schreibtransaktion beginnt deshalb mit
`BEGIN IMMEDIATE`: Sie wartet bis zu fünf Sekunden auf die Schreibsperre, statt mit einem
inzwischen veralteten Lesestand sofort mit `SQLITE_BUSY` zu scheitern. Bei einem solchen
Sperrfehler protokollieren die Formularaktionen der Kurs-, Konto- und Passwortverwaltung
den Fehler und bitten um einen erneuten Versuch.

Die Vorlesungskalender sind eine externe Lesesicht. Die Anwendung ruft den ICS-Feed
eines verwalteten Kurses ausschließlich serverseitig aus dem konfigurierten
DHBW-Kalendersystem ab, hält gefundene und fehlende Feeds höchstens zehn Minuten,
einen fehlgeschlagenen Abruf eine Minute im Arbeitsspeicher, für bis zu 300 Kurse, und
speichert keine Kalendertermine in SQLite. Ansicht und interne
JSON-Route prüfen dieselbe Anmeldung und systemweite Kurseinsicht; Veröffentlichung
oder Nichtveröffentlichung eines Kurses ändert daran nichts. Eine öffentliche
Kalenderansicht oder Kalender-API gehört nicht zur Systemgrenze. Wochen-, Monats-
und Listenansicht tragen Ansicht und Bezugsdatum in der Adresse; die interne Route
liefert dafür höchstens die Termine des sichtbaren Zeitraums beziehungsweise 200
kommende Listeneinträge. Die Seite „Tagesplan“ liest die Feeds aller Kurse der eigenen
Bereiche, die am gezeigten Tag studieren — heute oder dem Tag in `datum`, der zwischen
1900-01-01 und 2199-12-31 liegen muss —, parallel und
über denselben Zwischenspeicher, sodass das Blättern innerhalb seiner Gültigkeit keine weiteren Abrufe auslöst. In der
Liste wird jeder Kurs für sich nachgeladen, sodass ein langsamer oder nicht erreichbarer Feed
nur seine eigene Zeile verzögert. Das Raster dagegen wartet auf alle Feeds: Seine Stundenachse
reicht für alle Studiengänge gemeinsam von der Stunde vor dem frühesten bis zur Stunde nach dem
spätesten Termin, und die kennt es erst, wenn alle gelesen sind. Am heutigen Tag schließt sie die
Stunde des Renderns ein, auch an einem Tag ohne Termine mit Uhrzeit, an dem sie sonst von 7 bis
20 Uhr reicht; läuft die Uhr im Browser über ihr Ende hinaus, lädt die Seite ihre
Serverdaten neu, damit die „jetzt“-Linie nicht verschwindet, und zwar höchstens einmal pro Minute,
solange die Achse noch vor der Browseruhr endet, falls die Serveruhr nachgeht. Ein Termin, der über Mitternacht läuft, erscheint auf der Seite an jedem
Tag, den er berührt; die Kalenderansichten der Kursseite führen ihn nur an seinem ersten Tag.
Auf der Tagesseite nennt seine Zeitangabe am ersten Tag auch den Tag, an dem er endet
(„08:00 – 12.12., 18:00“), außer er endet genau um die Mitternacht danach und hat nicht selbst
um Mitternacht begonnen.
Der Kalender zur Wahl des Tages markiert Tage mit Terminen erst, wenn er einen Monat zeigt,
nicht schon für ein eingetipptes Datum: Die interne Route `/api/internal/days-with-events?monat=JJJJ-MM&bereich=…`
liest dafür die Feeds der Kurse, die in diesem Monat und den angrenzenden Kalenderwochen
studieren, aus demselben Zwischenspeicher und nennt nur die Tage, an denen die Tagesseite
Termine zeigen würde. Den Bereich bekommt sie als Parameter und prüft ihn gegen die
eigenen Bereiche, weil das Cookie der Bereichsauswahl nur für `/intern` gilt. Mit den Tagen
nennt sie in `freshFor`, wie lange der Zwischenspeicher die verwendeten Feeds noch hält, und
genau so lange behält der Browser die Markierungen eines Monats: höchstens zehn Minuten, bei
einem nicht erreichbaren Feed höchstens eine. So hinken sie der Tagesseite nie mehr hinterher
als der Zwischenspeicher selbst. Ein Feed, den ein neuerer Abruf ersetzt hat, zählt nicht
mehr, auch wenn der neuere inzwischen selbst verdrängt ist; einer, der nur aus dem vollen
Zwischenspeicher verdrängt wurde, behält seine Zeit. Laufen die Markierungen bei geöffnetem
Kalender ab, liest er sie selbst neu, frühestens nach zehn Sekunden; kommt eine solche
Antwort ohne Restzeit zurück, erst beim nächsten Öffnen wieder.
Die Tafel „Jetzt“ am heutigen Tag liest dieselben Feeds über denselben Zwischenspeicher, der
gleichzeitige Abrufe eines Kurses zusammenlegt, und wartet in einer eigenen Suspense-Grenze
auf alle, sodass die Kurszeilen darunter weiter einzeln erscheinen. Der Server rendert sie
zur Uhrzeit der Auslieferung, damit sie auch ohne JavaScript stimmt; im Browser folgt sie
danach der Uhr: zu jeder vollen Minute, mit der auch ein Tag beginnt, und in jedem Augenblick,
in dem sich eine auf die Minute aufgerundete Restzeit ändert, bis hin zu Beginn und Ende selbst;
ein Termin ab 11:00:10 zeigt also ab 10:59:10 „in 1 Min.“ und läuft ab 11:00:10. Jeder Schritt
liest die Uhr neu und wartet höchstens eine Minute, sodass die Tafel einer verstellten
Systemuhr binnen einer Minute folgt; „Dieser Tag ist vorbei.“ zeigt sie erst nach dem Tag,
eine auf den Vortag zurückgestellte Uhr sieht ihn noch bevorstehen. Sie
rechnet dafür mit den echten Zeitpunkten, die der Parser neben der Berliner Ortszeit jedes
Termins behält (`startsAt`, `endsAt`): In der Stunde der Zeitumstellung im Herbst ist die
Ortszeit doppelt, und ein Termin über die Umstellung kann zu einer früheren Ortszeit enden,
als er beginnt. Eine Zeit ohne Zone im Feed gilt als Berliner Ortszeit, in der doppelten
Stunde als die frühere. Die Termine selbst stammen vom Laden der Seite.

Die vorgesehene produktive Basis-URL ist
`https://plan.apps.szi.dhbw-loerrach.de`. TLS-Terminierung, HSTS und die Weiterleitung an den
Anwendungscontainer übernimmt Traefik. Der Container ist nicht unmittelbar öffentlich erreichbar.
Traefik überschreibt eingehende Forwarding-Header oder seine Adressen werden über
`TRUSTED_PROXY_IPS` eng begrenzt. Container-, Traefik- und Healthcheck-Konfiguration stehen in
`docker-compose.yml`; ihren Betrieb beschreibt das [Betriebshandbuch](BETRIEBSHANDBUCH.md). Traefik
selbst und das externe Netzwerk `network_szi` stellt der VPS bereit; beides muss vor dem Go-live
geprüft werden.

## Betrieb, Backups und Datenschutz

Das Betriebsteam stellt ein persistentes Volume für die SQLite-Datei bereit. Ein externer Host-Cron
oder systemd-Timer stößt täglich die im [Betriebshandbuch](BETRIEBSHANDBUCH.md) beschriebene,
integritätsgeprüfte Sicherung an. Der Snapshot wird verschlüsselt an ein vom Anwendungsserver
getrenntes DHBW-Backupziel übertragen und dort 30 Tage aufbewahrt. Konfiguration und benötigte
langlebige Geheimnisse werden getrennt verschlüsselt gesichert.

Bei erfolgreicher täglicher Sicherung beträgt der maximale planmäßige Datenverlust 24 Stunden; ein
formales RPO, RTO oder Verfügbarkeits-SLA wird nicht zugesagt. Vor dem Go-live werden Verantwortung,
Backupziel und Eskalationsweg benannt und eine Wiederherstellung erfolgreich erprobt. Migrationen
und Wiederherstellungen erfolgen bei gestoppter Anwendung nach dem Betriebshandbuch. Erreichbarkeit,
Fehler und auffällige Antwortzeiten werden mit den vorhandenen Betriebswerkzeugen überwacht;
wiederkehrende `SQLITE_BUSY`-Fehler lösen eine Neubewertung der Architektur aus.

Die Anwendung verarbeitet dienstliche E-Mail-Adressen, Rollen und Bereichszuordnungen,
Kontostatus, Passwort-Hashes, gehashte Passwortlink-Tokens, Sitzungen sowie Konto-ID und Zeitpunkt
der letzten Änderung eines Kurses. Sitzungsdatensätze können IP-Adresse und User-Agent bis zu ihrem
Ablauf oder Widerruf enthalten. Für das Rate-Limit können IP-Adressen zusätzlich flüchtig
verarbeitet werden. Die Anwendung verarbeitet keine Studierendendaten und führt keine
Nutzungsanalyse. Aus dem DHBW-Kalendersystem verarbeitet sie flüchtig Titel, Zeiten,
Orte und Beschreibungen von Kalenderterminen; Online-Raum-Links können darin enthalten
sein. Für gesperrte Konten gibt es keinen automatischen Anonymisierungs- oder
Löschlauf; eine Aufbewahrungsregel muss vor einem Regelbetrieb mit der zuständigen DHBW-Stelle
festgelegt werden.

## Rechtliche Pflichtinformationen

Impressum, Datenschutzhinweise und Erklärung zur Barrierefreiheit müssen aus allen öffentlichen
und internen Ansichten leicht erreichbar sein. Vor dem Go-live bestätigt das App-Team mit der
zuständigen DHBW-Stelle, ob die zentralen DHBW-Seiten die Anwendung vollständig abdecken.
Andernfalls erhält die Anwendung ergänzende Hinweise.

Die Datenschutzhinweise müssen insbesondere lokale Kontoverwaltung, technisch notwendige
Sitzungscookies, Passwortlinks, Rollen- und Bereichszuordnungen, die Zuordnung der letzten
Kursänderung zu einem internen Konto, die Verarbeitung von IP-Adresse und User-Agent, Zwecke,
Rechtsgrundlagen, Empfänger, Speicherfristen, Betroffenenrechte und Kontaktstellen beschreiben.
Ein bloßer Verweis auf allgemeine DHBW-Hinweise genügt nur, wenn diese Verarbeitungen dort
tatsächlich erfasst sind.
