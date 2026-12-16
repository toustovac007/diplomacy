# Basic a premium účty

| Pravidlo | Basic | Premium |
| --- | --- | --- |
| Založení standardní hry | Ano | Ano |
| Založení variantní hry | Ne | Ano |
| Připojení do standardní hry | Základní vklad | Základní vklad |
| Připojení do variantní hry | 2× základní vklad | Základní vklad |
| Záchytná síť | 300 tokenů | 500 tokenů |

`User.account_type` má databázově omezené hodnoty `basic` a `premium`.
Migrace `users/0007` jednorázově nastaví existujícím účtům premium. Modelový
výchozí stav nových účtů je basic, včetně registrací přes OAuth. Registrace
nepřijímá typ účtu a profilové API jej vrací pouze pro čtení. Správce ho může
měnit v Django administraci. Jednorázový nákup lze vyzkoušet v testovacím
prostředí Stripe Checkout podle [návodu](PREMIUM_CHECKOUT.md).

Záchytná síť se nadále počítá z dostupných i zmražených tokenů. Vyhodnocuje se
po dokončení hry; další doplnění lze získat nejdříve za 48 hodin. Pokud doplnění
čeká, hodinový proces načte aktuální typ účtu. Změna typu sama nepřepisuje
zůstatky, předchozí doplnění ani již uložené vklady.

Veřejný seznam i detail hry vrací `join_token_stake` jako částku připojení pro
konkrétního žadatele. Vlastní vklad člena je uložený v `GameStake.amount` a
zobrazený v lobby. Změna typu účtu po připojení jej nepřepočítává.
Při smazání lobby nebo ve hře unranked se vrací skutečně složená částka.
V DSS a SoS tvoří bank součet skutečných vkladů, včetně dvojnásobných basic vkladů;
způsob rozdělení banku mezi vítěze se nemění.

Vytvoření hry, připojení, vrácení, vypořádání i doplnění používají stávající
transakce a řádkové zámky. Při vytvoření varianty se premium znovu ověří nad
zamčeným uživatelským řádkem; uložený stav klienta nepřiděluje oprávnění.

Testy: `apps.users.test_account_types`, `apps.games.test_variants`,
`apps.maps.test_migrations` a stávající tokenová, OAuth a bezpečnostní sada.
