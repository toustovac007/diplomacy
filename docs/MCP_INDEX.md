# MCP index kódu Diplomacie

Server `diplomacie_index` dává agentům přístup k vyhledávání ve zdrojovém kódu, testech, dokumentaci a konfiguraci. Pro každou shodu vrací cestu vůči kořeni repozitáře a u kódu také číslo řádku.

## Zapojení do Codexu

V kořeni repozitáře jednou nainstaluj vývojové závislosti do Pythonu, který používá příkaz `python`. Použij Python 3.12 nebo novější. Backend používá Python 3.13.

```powershell
python -m pip install -r tools/mcp_index/requirements.txt
```

Otevři důvěryhodný projekt v nové relaci Codexu spuštěné z kořene repozitáře. Codex použije konfiguraci z `.codex/config.toml`. Registraci ověříš příkazem `codex mcp list`. Pokud instaluješ závislosti do virtuálního prostředí, spusť Codex s tímto prostředím aktivním.

Pokud se server z projektové konfigurace nenačte, můžeš ho zaregistrovat pro svůj profil Codexu s absolutními cestami.

```powershell
$mcpPython = (Get-Command python -CommandType Application).Source
$mcpScript = (Resolve-Path tools/mcp_index/server.py).Path
codex mcp add diplomacie_index -- $mcpPython $mcpScript
```

Pro jiného klienta podporujícího MCP přes standardní vstup a výstup nastav příkaz `python`, argument `tools/mcp_index/server.py` a pracovní adresář na kořen repozitáře.

## Nástroje pro agenta

| Nástroj | Příklad argumentů | Výstup |
|---|---|---|
| `find_symbol` | `{"query":"GamePhase","path_prefix":"backend"}` | Deklarace v Pythonu a JavaScriptu včetně JSX. Přesná jména jsou první. |
| `search_text` | `{"query":"previousOrders","path_prefix":"frontend/src"}` | Řádky s doslovným výskytem textu. |
| `search_paths` | `{"query":"history"}` | Cesty odpovídajících souborů. |
| `read_source` | `{"path":"backend/apps/games/models.py","start_line":170,"line_count":25}` | Rozsah řádků, číslovaný od 1. |

Například při práci s koncem kola najde agent deklaraci služby přes `find_symbol`, dohledá její použití přes `search_text` a načte relevantní část přes `read_source`.

Index se drží v paměti lokálního procesu. Při dotazu si server od Gitu vyžádá seznam sledovaných souborů a znovu načte jen změněné. Obsah bere z pracovního stromu, takže úpravy sledovaných souborů uvidí před commitem a nové soubory po `git add`. Index zahrnuje běžné textové formáty do 256 KiB v UTF-8 a v UTF-16 se značkou kódování. Vynechává mapové podklady, `.env` a nesledované soubory. Cesty pro čtení musí pocházet z indexu.

Server používá lokální Python a Git. Běží přes standardní vstup a výstup, přístup má jen pro čtení a k vyhledávání nepotřebuje síť, API klíč ani běžící aplikaci.

Testy nástroje spustíš příkazem `python -m unittest discover -s tools/mcp_index`.
