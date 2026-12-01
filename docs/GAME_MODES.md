# Herní režimy a preference národů

Při vytváření hry lze nezávisle zapnout `gunboat` a `country_draft`. Obě možnosti
jsou ve výchozím stavu vypnuté. Existující hry se migrací 0017 nemění kromě
doplnění těchto výchozích hodnot; sázky, účty, výsledky a tokeny se zachovávají.

## Gunboat

- Záložka Diplomacie je neaktivní, chat se nemountuje ani nepolluje.
- Ve fullscreen režimu mapa využije šířku bez pravého panelu chatu.
- Všechna chatová API vracejí členovi Gunboat hry HTTP 403, včetně čtení
  případných starých konverzací. Cizí uživatel stále dostane 404.
- Služby pro vytvoření konverzace a odeslání zprávy kontrolují nastavení
  také pod zámkem hry. Ostatní pravidla, rozkazy a hlasování se nemění.

## Draftování národů

Hráč v čekajícím lobby seřadí všech sedm národů od nejžádanějšího po nejméně
žádaný. Lze přetahovat myší, použít tlačítka šipek nebo šipky vlevo/vpravo
a Home/End na tlačítku národa. Po změně je nutné kliknout na Uložit preference.
Průběžné obnovování lobby rozepsané pořadí nepřepisuje.

`GET/PUT /api/games/{id}/country-preferences/` pracuje pouze s přihlášeným
hráčem dané hry. PUT přijímá `{"preferences":["AUS","ENG","FRA","GER","ITA","RUS","TUR"]}`:
právě jednu permutaci všech sedmi kódů. Úpravy fungují jen před spuštěním
a při zapnutém draftu. Pořadí jiných hráčů API nezveřejňuje; v seznamu hráčů
je jen `preferences_submitted`. Vlastní pořadí je dostupné ve vlastním lobby.

Před spuštěním musí preference uložit všichni připojení hráči. Zakladatel
může hru nadále spustit s 2–7 hráči, i když je nastavená vyšší maximální kapacita.
Server projde všechna různá přidělení národů (nejvýše 7! = 5040), minimalizuje
součet pořadí přidělených národů a mezi stejně dobrými výsledky náhodně vybere.
Každý hráč dostane jiný národ. Zakladatel ani dříve připojený hráč nemá
přednost; první volbu nelze zaručit. Neobsazené národy zůstanou bez hráče
stejně jako při dosavadním náhodném přidělení.

Uložení preferencí a spuštění používají stejný databázový zámek hry. Při souběhu
se buď použije uložené pořadí, nebo se úprava po spuštění odmítne. Spuštění
včetně přiřazení národů, jednotek, center a první fáze je atomické.

## Ověření a nasazení

Backend: `python manage.py test apps.games.test_game_modes apps.games.test_game_mode_concurrency apps.chats`.
Testy souběhu vyžadují skutečný PostgreSQL a na SQLite se explicitně přeskočí.
Frontend: `node --test tests/homeDashboard.test.mjs tests/gameChatLifecycle.test.mjs`.

Tato změna vyžaduje společné nasazení backendu a frontendu a provedení
migrace `0017_game_modes_country_preferences`. Samotná výměna frontendové
image, používaná u předchozí čistě grafické úpravy, nestačí.
