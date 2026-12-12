## Hlavní menu {#menu}

- **Aktivní** ukazuje rozehrané hry, kterých se účastníš. Karty obsahují aktuální fázi a uzávěrku. Hry, kde je potřeba zadat rozkazy, mají přednost.
- **Čekající** ukazuje lobby, do kterých už jsi připojený. Tady najdeš hráče a případný draft národů.
- **Dokončené** ukazuje výsledky tvých dokončených her a her, kterých ses vzdal. Detail obsahuje výslednou mapu a dostupnou historii.
- **Veřejné hry** ukazují veřejná čekající lobby, do kterých ještě nejsi připojený. Připojit se můžeš, když je volné místo a máš dost tokenů.
- **Žebříček** porovnává deset hráčů podle součtu jejich dostupných a zmražených tokenů.

Vpravo nahoře vidíš zůstatky, typ účtu a odhlášení. Jazyk změníš u loga. V **Rychlých akcích** vytvoříš hru, použiješ pozvánku a nastavíš e-mailová upozornění nebo možnosti účtu. Na mobilu najdeš rychlé akce při dolním okraji hlavního menu.

![Hlavní navigace s pěti pohledy, zůstatkem tokenů a odkazy Ovládání a Pravidla](/guides/controls-cs-menu.webp)

## Vytvoření hry a pozvánky {#join}

V **Rychlých akcích** otevři **Vytvořit hru**. Vyber název, mapu, maximální počet hráčů, viditelnost, vklad, způsob bodování a délku jednotlivých fází. Národy lze přiřadit náhodně nebo podle preferencí. Režim **Gunboat** vypíná herní chat. Po vytvoření se zakladatel rovnou připojí a složí vklad.

Do veřejného lobby se připojíš z **Veřejných her**. Máš-li kód od jiného hráče, vlož ho do **Připojit se pomocí pozvánky**. Před potvrzením sleduj částku za připojení. U variant může být pro Basic účet vyšší než základní vklad hry.

## Lobby a draft národů {#lobby}

V lobby zkontroluj seznam hráčů, nastavení hry a vlastní vklad. Tlačítkem **Zkopírovat kód** získáš pozvánku, kterou můžeš předat dalším hráčům.

Pokud je zapnutý draft, seřaď národy podle preference a pořadí ulož. První volba má nejvyšší prioritu, o stejný národ ale může mít zájem více lidí. Označení u každého hráče ukazuje, jestli už své preference odevzdal.

Hru spouští zakladatel. Potřebuje alespoň dva hráče a při zapnutém draftu uložené preference všech připojených. Zakladatel může čekající lobby smazat a všem se vrátí vklady. Ke stejnému výsledku dojde, pokud se 48 hodin nepřipojí nový hráč a lobby mezitím nezačne.

![Čekající lobby se seznamem hráčů, kódem pozvánky a nastavením hry](/guides/controls-cs-lobby.webp)

## Mapa a zadávání rozkazů {#orders}

V záložce **Hra** najdeš mapu, sezónu, fázi a uzávěrku. Mapu přibliž kolečkem nebo posuvníkem **Přiblížení**. Po přiblížení ji na počítači posouvej tažením pravým tlačítkem a na dotykové obrazovce tažením prstem. **Celá mapa** vrátí původní zobrazení. Tlačítko **Mapa na celou obrazovku** zvětší plochu mapy.

Klikni na vlastní jednotku. Písmeno **A** uvnitř jednotky znamená armádu, **F** flotilu. Podle typu jednotky a fáze se nabídnou rozkazy:

- **H — HOLD.** Jednotka zůstane stát.
- **M — MOVE.** Po výběru rozkazu klikni na cílovou provincii. U flotily případně vyber konkrétní pobřeží.
- **S — SUPPORT.** Vyber jednotku, které pomáháš. Pak zvol, zda podporuješ držení pozice, nebo její pohyb. U pohybu vyber také jeho cíl.
- **V — pohyb armády konvojem.** Vyber cílovou pobřežní provincii. Potřebuješ odpovídající rozkazy **C — CONVOY** u flotil na trase. U flotily vyber armádu a stejný cíl.
- **T — TRANSFORM.** Kde to mapa dovoluje, přemění armádu na flotilu nebo naopak. Pro novou flotilu případně vyber pobřeží.

Alternativou je rozbalovací karta **Ruční zadávání rozkazů**, kde rozkaz potvrdíš tlačítkem **Uložit rozkaz**. Po uložení zkontroluj značku na mapě nebo uložený textový rozkaz. Výsledek tahů uvidíš až po vyhodnocení.

![Nabídka armády na mapě se čtyřmi akcemi H, M, S a V](/guides/controls-orders.webp)

## Ústupy, stavby a uzávěrka {#phase}

- **Ústup.** Vyber vytlačenou jednotku, stiskni **R** a vyber cílovou provincii. **D** jednotku rozpustí. Jakmile jsou zadaná rozhodnutí pro všechny vytlačené jednotky, ústupová fáze skončí automaticky.
- **Zimní úpravy.** Klikni na zeleně zvýrazněné centrum způsobilé ke stavbě a vyber **A** nebo **F**. Rozestavěnou jednotku poznáš podle bubliny s písmenem. Uloženou stavbu můžeš zrušit červeným křížkem. Při povinném rozpouštění vyber vlastní jednotku a **D**.
- **Rozkazy hotové.** Po zadání rozkazů klikni na **Označit rozkazy jako hotové**. Vlastní rozkazy se uzamknou. Dokud je fáze otevřená, můžeš kliknout na **Znovu upravovat rozkazy**. Jakmile jsou hotoví všichni hráči, od kterých fáze vyžaduje rozhodnutí, server ji může vyhodnotit před uzávěrkou.

Uzávěrka platí i se zavřenou aplikací. Po uplynutí lhůty fázi zpracuje server při nejbližší kontrole. V pohybové fázi jednotky bez rozkazu automaticky drží pozici. Stavby jsou volitelné. Povinná rozpuštění je potřeba zadat před označením připravenosti. Po uzávěrce chybějící povinná rozpuštění vybere server.

![Panel s uzávěrkou, počtem připravených hráčů a tlačítkem pro označení rozkazů jako hotové](/guides/controls-cs-phase.webp)

## Diplomacie, historie a konec hry {#history}

V záložce **Diplomacie** založ soukromou nebo skupinovou konverzaci přes **Nový chat**. Bublinka u záložky nebo u karty v hlavním menu značí nepřečtené zprávy. V režimu Gunboat je chat vypnutý.

**Zobrazit poslední rozkazy** ukáže poslední vyhodnocené rozkazy na mapě. V **Historii** vybereš konkrétní vyhodnocenou fázi a prohlédneš si její uložené rozkazy i stav mapy, pokud je k dispozici.

Tlačítko **Navrhnout sdílené vítězství** zahájí hlasování o dohodě. **Vzdát se** po potvrzení ukončí tvou účast. Vklad zůstane v banku a tvoje jednotky i centra přejdou pod neutrální správu. Pokud zůstane jediný aktivní hráč, hra skončí automaticky. Po deseti vyhodnocených fázích bez odevzdaného rozkazu následuje remíza přeživších.

## Tokeny a vyúčtování {#tokens}

**Dostupné tokeny** můžeš použít jako vklad. Po připojení se vklad přesune mezi **zmražené** a stane se součástí banku hry. Při zrušení čekajícího lobby se vrátí. Variantní hry může zakládat Premium účet. Basic hráč může do varianty vstoupit s dvojnásobným základním vkladem.

- **DSS.** Sólový vítěz získá celý bank. Při sdíleném vítězství se bank rozdělí mezi vybrané vítěze rovným dílem.
- **SoS.** Sólový vítěz získá celý bank. Při sdíleném vítězství se podíly počítají podle druhých mocnin počtu center. Při 8 a 4 centrech je poměr podílů 64 : 16, tedy 4 : 1.
- **Unranked.** Běžné vypořádání vrací skutečně složené vklady. V hodnocené hře vklad vyřazeného hráče zůstává v banku. Před vzdáním si přečti potvrzení, kde je uveden dopad vzdání na vklad.

Po dokončení hry může záchytná síť doplnit zůstatek podle typu účtu. Do minima se počítají i tokeny zmražené v jiných hrách. Mezi doplněními je nejméně 48 hodin. Podrobnosti o rozkazech a fungování map najdeš v [Pravidlech](/rules).
