# Mapové varianty – oddělené prototypy

## Výsledek a hranice změny

Je připraveno všech pět požadovaných map: úplné provincie, centra, pobřeží,
hrany pro armády/flotily, počáteční vlastnictví a rozmístění jednotek,
izolovaná pravidla, původní grafické podklady a samostatné SVG náhledy.
Sousednost pochází z instalačních dat, nikoli z odhadu podle obrázku.

Balíky jsou v `backend/apps/maps/experimental/data/`. Lokální přehled otevře
`backend/apps/maps/experimental/index.html`; nepotřebuje server ani API.
Každé `initial.svg` je samostatný náhled s vloženými původními rastry,
vektorovými obrysy pevniny a označením jednotek A/F. Není to nová interaktivní
komponenta GameMap.

**Varianty nejsou zapojené do běžících her.** Produkční katalog povoluje pouze
`standard`, seed zavádí jen standardní mapu a formuláře ani HTTP API nenabízejí
výběr varianty. Celý adresář `apps/maps/experimental` je navíc vyloučený
z backendového Docker image. Nevznikla databázová migrace.

## Inventář

| Klíč | Varianta | Hráči | Provincie | Centra | Pobřeží | Hrany | Počáteční jednotky | Sólo |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `ancient_mediterranean` | The Ancient Mediterranean | 5 | 79 | 34 | 0 | 222 | 15 | 18 |
| `cold_war` | Cold War | 2 | 90 | 27 | 14 | 277 | 12 | 17 |
| `empire4` | Fall of the American Empire IV | 10 | 161 | 58 | 16 | 493 | 30 | 34 |
| `known_world_901` | Known World 901 | 15 | 269 | 109 | 12 | 815 | 109 | 55 |
| `modern2` | Modern Diplomacy II | 10 | 141 | 64 | 2 | 405 | 38 | 33 |

Hrany jsou obousměrné a mohou povolovat A, F nebo obojí. Pobřeží jsou
samostatné lokace téhož území, nikoli další provincie.
Known World má 60 hráčských jednotek a 49 neutrálních armád. Zdroj obsahuje
navíc 16 políček pro barevnou legendu; nejsou součástí 269 herních provincií.

## Minimální úprava stávající aplikace

Standardní země, provincie, pobřeží, hrany a jednotky byly beze změny přesunuty
do `apps/maps/definitions/standard.py`. Test ověřuje i otisk úplných původních
dat. Těla funkcí databázového seedu a zakládání jednotek se nezměnila.

Pravidlo vítězství a kontrola domácího centra používají sdílený `RuleSet`.
Stávající hra zůstává u 18 center, stavby v domácích centrech, sedmi zemí
a počátečního roku 1901. Ostatní adjudikace, termíny, rozkazy, historie,
žetony, chat i stávající interakce mapy zůstávají zachované.

`definitions/schema.py` je nezávislé na Django, ORM a HTTP. Neměnný
`MapDefinition` validuje reference, terén, pobřeží, hrany, jednotky a vlastnictví.
`definitions/catalog.py` obsahuje produkční allowlist se samotným standardem.
`definitions/prototypes.py` eviduje profily pěti variant; celé balíky načítá
výhradně explicitní offline `experimental.loader.load_variant(key)`.

## Zvláštní pravidla a jejich testy

- **Ancient Mediterranean:** Baleáry neumožňují flotile tvořit konvoj.
  Ověřené jsou i přímé průchody Neapolis–Sicilia a Saguntum–Mauretania.
- **Cold War:** neutrální Toronto, Aljaška, Írán a Japonsko; armádní spojení
  Indonésie s Filipínami a Austrálií; průplavy Panama/Egypt; spojení Severního
  moře se Švédskem; chybějící spojení západní Kanady s Grónskem. Ověřená
  jsou oddělená pobřeží včetně počáteční sovětské flotily v Leningradu/sc.
- **Empire IV:** původní průplavy, Velká jezera, oba pevninské mosty i flotilové
  cesty Mississippi a sv. Vavřince. Jediné přímé propojení mezi dvěma jezery
  je Michigan–Huron. Mosty neblokují křížící námořní spojení. Říční cesty
  byly výslovně potvrzeny jako součást této mapy.
- **Known World 901:** stavba v libovolném volném vlastním centru; neutrální
  armáda se po vytlačení rozpustí a obnovuje se jen v prázdném, nevlastněném
  původním neutrálním centru při úpravách. Potřeba této obnovy může vyžadovat
  úpravovou fázi i při nulových hráčských rozdílech. Přeměna armády/flotily
  vyžaduje pobřežní centrum a blokuje ji i neúspěšný útok; přeměna na flotilu
  v území s více pobřežími vyžaduje konkrétní pobřeží.
- **Modern II:** stavba v libovolném volném vlastním centru; původní průplavy
  a propojení Rostova s Volhou do Kaspického moře. Počáteční Gibraltar patří
  Británii a Rusko má pět počátečních jednotek. Domácí centra nejsou podmínkou stavby.

`experimental/policies.py` poskytuje spustitelné lokální podmínky stavby,
přeměny jednotky, rozpuštění a obnovy neutrálních armád. Nevyhodnocuje střety
ani nepřidává nový typ rozkazu do produkčního adjudikátoru. `can_move()`
ověřuje geografii, nikoli úspěch rozkazu ve střetu.

Husitské války ani samostatná říční varianta nejsou součástí změny.

## Zdroje, reprodukovatelnost a licence

Pravidla: [webDiplomacy – variants](https://webdiplomacy.net/variants.php),
přečteno 1. 12. 2026. Známý svět ve stejné verzi 3.0 a s týmiž pravidly
potvrzuje také [oficiální přehled vDiplomacy](https://vdiplomacy.com/variants.php?variantID=57).
V hlavním repozitáři webDiplomacy tato mapa není, proto pochází ze zdrojů vDiplomacy.

- Čtyři mapy: [kestasjk/webDiplomacy, revize 25fdcc7](https://github.com/kestasjk/webDiplomacy/tree/25fdcc7068510cef7e0a1ed4f3c9baaf9c86ba58).
- Known World: [Sleepcap/vDiplomacy, revize 72c81f0](https://github.com/Sleepcap/vDiplomacy/tree/72c81f0dd73bedccc11f13a750dfcc62f580549a).

Každý balík zachovává původní adresář varianty `upstream/`, pomocný instalační
kód pro význam pobřeží, licenci AGPL-3.0 a SHA-256 manifest v `board.json`.
Autoři a adaptéři jsou uvedeni v původních hlavičkách i v
`backend/apps/maps/experimental/NOTICE.md`. Zdrojové bajty jsou při ukládání
v Gitu chráněné před automatickým převodem konců řádků, aby kontrolní součty
fungovaly ve Windows i Linuxu.

Import je bezpečný čtečkový převod literálů; PHP se nespouští a databáze
se nepoužívá. Převod sjednocuje pobřežní záznamy a duplicitní oprávnění hran
podle původního instalačního formátu. SQL escapování názvů `Chang'an` a
`Al-Qatta'i` je dekódované podle skutečně uloženého jména.

Z kořene `backend` lze zopakovat import například takto:

```powershell
.\venv\Scripts\python.exe -m apps.maps.experimental.importer --source 'C:\Users\Dell\AppData\Local\Temp\diplomacie-webdip-maps' --variant empire4
.\venv\Scripts\python.exe -m apps.maps.experimental.importer --source 'C:\Users\Dell\AppData\Local\Temp\diplomacie-vdip-maps' --variant known_world_901
```

Náhledy obnoví `python -m apps.maps.experimental.render`. Pillow je potřeba
pouze v prostředí pro tento vývojový převod; není přidané mezi produkční závislosti.

## Ověření

```powershell
cd backend
.\venv\Scripts\python.exe -m unittest apps.maps.experimental.test_variants apps.maps.test_definitions -v
.\venv\Scripts\python.exe manage.py test apps.maps apps.orders.tests.test_adjustments apps.games.test_game_modes --noinput
.\venv\Scripts\python.exe manage.py makemigrations --check --dry-run
```

Testy porovnávají všechny balíky s přiloženými zdroji, kontrolní součty,
počty, souvislost grafu, všechny hrany v obou směrech, umístění jednotek,
vlastnictví, souřadnice, SVG náhledy, geografické výjimky a lokální pravidla.
Integrační testy ověřují opakovatelnost standardního seedu, shodu databázové
a samostatné kontroly pohybu, nepřítomnost variantního API a zachování
standardního startu i při podstrčených parametrech varianty.

Před přidáním geografických balíků prošla celá backendová sada: 385 testů,
bez selhání, 26 přeskočeno při běhu na SQLite. Samostatná sada společného
formátu a pěti kompletních balíků obsahuje 48 testů.

Po dokončení balíků prošla cílená integrační regrese: **75 testů, bez selhání**.
`manage.py check` nehlásí problém a `makemigrations --check --dry-run` opět
potvrdilo, že nejsou potřeba nové migrace. Frontend ani veřejné API se nemění.

## Budoucí zapojení do hry

Zpřístupnění variant vyžaduje samostatnou změnu: mapově oddělené databázové
záznamy a uložení mapy u hry, zemi a kapacitu podle mapy, adaptér pravidel
v adjudikátoru a fázích a podporu mapových podkladů v interaktivním frontendu.
Současný globální seed se nikdy nesmí použít k přimíchání variantních území
ke standardní mapě. Výběr mapy v UI sám o sobě nestačí a tato změna jej nepřidává.
