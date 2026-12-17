"""Short Czech words. Both accented and unaccented keyboard input are accepted."""
import secrets
import unicodedata


def normalize(text):
    plain = "".join(c for c in unicodedata.normalize("NFD", text.casefold()) if not unicodedata.combining(c))
    return " ".join(plain.split())


WORDS = """
adresa akce akord akrobat album alej alpaka anděl anténa ananas angrešt archa armáda asfalt atlas auto
autobus bagr banka barva batoh bazén bedna beran beruška bezinka bič bílá bláto blecha blesk bludiště
bobr bochník bohatství bojovník bonbon borovice bouda bouře brada brána bratr brambor brusle brýle bříza
bublina buben budík budova bunda buk byt býk bylina cena cesta cibule cihla cíl citron cirkus cukr cuketa
cvik cvrček čaj čáp čas čepice červen česnek číslo článek člun člověk čokoláda čmelák čtverec čtvrtek
čočka dáma dárek datel déšť dělo den deska diamant divadlo dílna dobrota dopis dřevo duha dům důl dvůr
drak drát drozd dub duben duch dým dýně dlaň dlaždice dort družice echo elán elektrika energie erb etapa
evropa fanda fazole firma film flétna fotbal fotografie fialka fontána farma gól gorila gram grep guma
garáž glóbus had hala háj hák harmonika havran helma herec hmyz hodiny holub hora hořčice houba hrad
hruška hřeben hvězda hřiště hudba hůl husa hnízdo hranice hrozen hrnek chata chleba chlad chobotnice
chodba chodník chroust chvíle iglú ostrov ikona inkoust ilustrace internet jablko jahoda jáma jaro javor
jazyk jehla jeřáb jezero jezdec jelen ještěrka ježek jitro jídlo jízda kabát kabelka káva kámen kamna
kapitán kapka kapr karta kbelík kladivo klavír klíč klobouk klub klubko kniha kočka kohout kolej kolo
komín kometa kost kostka koza kožešina košík koruna kotel kotva koule kouř krab král kráva krokodýl
kroužek křeslo křída křídlo květ květen kůň kuře kufr kuchyně kužel labuť láhev lampa lano lavice led
leden léto letadlo lev les lesník lilie lípa list liška loď louka lžíce lopata loutka lucerna luk luna
lyže magnet malina mapa máslo maska mech med medvěd meloun město měsíc míč miska mlha mlýn mléko modrá
moře most motorka motýl mouka mrak mravenec mrkev muzeum mušle myš mýdlo nádraží náměstí nápoj nástroj
nebe neděle noc noha nos nosorožec nouze nůž nůžky noviny nit náklad obchod oblak obraz oběd okno oko
oliva oheň orel ořech osel ovce ovoce oves oceán opona osa oštěp ocel palác palma papír park parapet
pásek pátek pavouk pes písek pivo plán plachta plot pole policie polévka pomeranč pondělí ponorka pošta
pramen práce prach prase prsten prst přístav pták pusa puška pštros pstruh rak raketa ráno radost rádio
ruka rukavice růže ryba rybník rytíř rys rýže rodina roh rosa rovina řeka řetěz říjen řidič řádek sad sál
sáně sedlo semínko sestra síla silnice sirka skála sklenice slon slunce slovo smrk sníh sob sobota sokol
sova srna stan stín stůl střecha strom straka středa světlo sýr sůl sud svíčka šála šálek šatna šipka
škola šnek švestka šroub štít štěně šaty tábor talíř ticho tráva trubka tulipán tygr tužka těsto telefon
teplo třešeň tunel trůn trh tramvaj tvar ucho ulice umění úterý údolí úl uhlí úsměv uzel úkol včela vlak
vlajka vlk vlna vlas váza věž voda vítr vrabec vrata vůz vesnice výlet víno velbloud vejce vrána váha
zahrada zámek zeď země zima zlato zvon zvuk zub zajíc zelená zebra západ zápas zrcadlo žába želva židle
život žlutá žirafa železo žebřík žito admirál agent autor balkon balón branka baron básník broskev balík
borůvka brod bažant bouřka břeh cukrárna cedule cihlička cvičení chalupa chrám chlév činka čtenář čenich
čajník čelist čtvrť čára dalekohled delfín dopravce divák dálnice drahokam dráha dvířka důstojník výhra
dvorek fena fík historie hokej hrom hlas hůlka hračka hůra hlad hruď housle hokejka hostina hrana hřib
jablíčko jeskyně jméno jachta jiskra jádro jarmark jahůdka jízdenka jedle jantar kaktus kalendář kamera
kachna kalhoty králík karamel klenot kouzlo kopec kokos kamarád kaluž krtek kachnička kůra knoflík kabina
kašna koberec košile kufřík kluk klášter krb kočár kabel lednice louže let lístek lvice lesík letiště
lodička měna městečko mládě medaile motor maják mince moucha moučník mašle mříž mísa námořník nabídka
nákup nábytek nálada obálka obr obrana opice osada ostružina ostříž oříšek palec panenka ponožka polštář
prostor proud pračka plamen pára pláž podzim hrášek princ papoušek princezna puštík pero pruh netopýr
potok poledne přítel přání písmeno plod písnička pavučina robot rybář rámeček rybička rodič rozum rohlík
řepa skříň síť salaš stráž sláma snídaně schody snímek sněhulák sklo stroj stěna stuha svetr sloup svět
šachta šunka šavle šachy šťáva tanečník tanečnice teta traktor tričko tisk trať tučňák talířek úroda uhel
učení větev válec východ vosa věnec víla výška vozík vysílač září závod záhon zápis zvíře zrak
""".split()


def generate_phrase():
    return " ".join(secrets.choice(WORDS) for _ in range(4))
