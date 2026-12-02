# Mapové varianty

## Zapojení do aplikace

Standard a pět variant jsou součástí produkčního katalogu `apps.maps.definitions.catalog`.
Variantu smí založit pouze premium účet. Basic účet se může připojit; zaplatí
2× základní vklad. Práva a částka se ověřují na serveru pod zámkem uživatelského řádku.
Založení standardní hry zůstává dostupné všem.

`Game.map_key` určuje země, maximální kapacitu, počáteční rok, jednotky,
vlastnictví center, podmínky výstavby a počet center k sólovému vítězství.
Kapacita je 2 až počet národů mapy. Při výběru mapy formulář nabídne odpovídající
kapacitu; start může proběhnout i s neobsazenými národy stejně jako u standardu.
Draft používá země příslušné mapy; pro více než sedm národů hledá optimální
přiřazení dynamickým programováním místo enumerace všech permutací. Shody řeší náhoda.

Záznamy `Country` a `Province` jsou oddělené podle `map_key`. Kódy a názvy jsou
unikátní v rámci mapy. Migrace stávající geografii i všechny existující hry
přiřadí ke `standard` bez změny jejich ID a cizích klíčů.
`MapInstallation` serializuje první import variant a chrání jejich definice otiskem.
`docker_init.py` instaluje chybějící varianty po migracích; standardní data zachovává.
Opakovaný `seed_map` obnovuje pouze standardní hrany.

Produkční definice jsou v `backend/apps/maps/variants/`. Původní zdroje, importér
a offline náhledy zůstávají v `experimental/`, který je nadále vynechaný z Docker image.
Produkční kódy jsou převedené na velká písmena; testy kontrolují úplnou shodu
hran, počátečních jednotek a vlastnictví s původními balíky.

Standard i varianty vykresluje stejná komponenta `GameMap`. Data o polohách
jednotek a pobřeží čte přímo z příslušného SVG. Všechny mapy používají stejnou
nabídku rozkazů na mapě, komunikaci s API a vrstvu historie.

SVG variant obsahují vektorové hranice, značky center a popisky. Hranice se
odvozují z lokálních zdrojových podkladů. Vodu v Modern II původní podklad
mezi Gulf of Lyon a Ligurian Sea neodděluje uzavřenou čarou. Generátor
tam vede hranici podle vzdálenosti od původních bodů obou provincií.
Úplná původní pravidla jsou dostupná z formuláře i detailu hry.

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

Produkční úpravy respektují pravidla konkrétní mapy. Known World navíc přidává
rozkaz `transform` s cílovým typem a případným pobřežím. Útok během stejného tahu
zablokuje přeměnu i při odražení; jednotka se při obraně chová jako při HOLD.
Neutrální armády dostávají automatický HOLD, nejsou hráči vyžadovanými pro
připravenost, při vytlačení se rozpustí a v zimě se obnovují pouze v původních
prázdných nevlastněných neutrálních centrech. Obnova si vynutí zimní fázi i při
nulových hráčských úpravách.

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

## Obnovení produkčních podkladů

Z kořene `backend` spusť v prostředí s Pillow:

```powershell
python -m apps.maps.prepare_variant_assets
```

Příkaz vytvoří `frontend/public/maps/variants/`: SVG, metadata, úplná původní
pravidla a licenci. Původní zdrojové soubory se neupravují. Pillow není potřeba
v produkčním kontejneru.

## Ověření

```powershell
cd backend
.\venv\Scripts\python.exe manage.py test --noinput
.\venv\Scripts\python.exe manage.py makemigrations --check --dry-run
cd ..\frontend
node --test tests/*.test.mjs src/components/game/chatUtils.test.js
npm.cmd run build
```

`apps.games.test_variants` ověřuje celý start a vyhodnocení všech pěti map,
kapacity, zákaz založení pro basic, veřejná i soukromá připojení, skutečné vklady,
vrácení tokenů, oddělení map, vítězství, výstavbu, patnáctičlenný draft,
přeměny a neutrální armády. Migrační test zachovává ID a vazby staré hry,
rozkazu, jednotky, centra a vkladu. Frontendové testy načítají skutečné SVG
všech variant a ověřují jejich ovládání, volbu kapacity a klávesnicový draft.
PostgreSQL testy souběhu se na SQLite přeskakují; SQLite neprokazuje řádkové zámky.
