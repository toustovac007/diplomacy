# Správa podnětů přes GitHub Issues

V nabídce **Správa podnětů** otevři detail hlášení. **Připravit Issue** zobrazí upravitelný návrh. Repozitář je veřejný. Před potvrzením odstraň z názvu i textu přezdívky, kódy, tajné rozkazy, osobní údaje, zmínky a soukromé odkazy. Do návrhu se automaticky nepřidává účet, ID hry, diskuse, interní poznámky ani přílohy. Samotné odeslání hlášení hráčem nic nezveřejní.

- **Připojit existující** přijímá číslo Issue v `toustovac007/diplomacy`. Jedno Issue může mít jeden hlavní podnět a další duplikáty. Ty nemění prioritu a zůstávají označené jako duplikáty.
- Při vytvoření se přidá typ, kategorie, `player-feedback` a priorita. Při změnách priority hra spravuje pouze své štítky `priority:low`, `priority:normal`, `priority:high` a `priority:critical`.
- Přiřazení řešitele nebo štítku `in-progress` přepne podnět do vývoje. Uzavření jej označí jako vyřešený, zamítnutý (`not_planned`) nebo duplicitní (`duplicate`). Znovuotevření jej vrátí ke kontrole. Hráč uvidí změnu stavu ve vlákně. Komentáře se nepřenášejí.
- Po výpadku použij **Synchronizovat s GitHubem**. Akce načte stav Issue a znovu nastaví jeho prioritu podle hry. Při nejistém výsledku vytvoření nejprve vyhledej číslo podnětu v Issues. Po dvou minutách lze nalezené Issue připojit. Zopakuj vytvoření pouze tehdy, když Issue skutečně nevzniklo.

## Jednorázová instalace pro školní cluster

Pokud už v namespace `diplomacy` existuje Secret `diplomacy-issues`, průvodce znovu nespouštěj. Pro běžnou aktualizaci stačí standardní nasazení s migracemi přes `deploy.ps1`.

1. V kořeni projektu spusť `.\backend\venv\Scripts\python.exe .\deploy\setup_issues.py`. Výchozí kubeconfig je `$HOME\Downloads\student-cluster.yaml`. Jinou cestu lze zadat přes `--kubeconfig`.
2. Přihlas se jako `toustovac007` a potvrď vytvoření soukromé GitHub App. Průvodce předá ID aplikace, soukromý klíč a tajemství webhooku do Kubernetes přes standardní vstup. Klíče nevkládej do Gitu ani do frontendu.
3. Na stránce s potvrzením uložení klikni na **Dokončit instalaci na GitHubu**. Vyber **Only select repositories** a pouze **toustovac007/diplomacy**. Aplikace čte metadata a spravuje Issues.
4. Nasaď obě nové image. Backend načítá `ISSUES_APP_ID`, `ISSUES_PRIVATE_KEY` a `ISSUES_WEBHOOK_SECRET` při startu. Bez nich zůstává správa podnětů funkční a publikování vypnuté.
5. V nastavení GitHub App ověř doručení události `issues` na `https://diplomacy.kube.sspu-opava.cz/api/feedback/github/webhook/`. Backend kontroluje podpis SHA-256 a název repozitáře. Úspěšná odpověď má stav 204. Úvodní ping před nasazením může selhat, po nasazení lze v GitHubu použít **Redeliver**.
