# Testovací nákup Premium

Stripe Checkout nabízí jednorázový upgrade existujícího účtu. Formulář karty
poskytuje Stripe. Tlačítko nákupu se v aplikaci objeví po zapnutí testovací
konfigurace. Používej ji s oddělenou testovací databází, protože potvrzená
testovací platba přidělí Premium přihlášenému testovacímu účtu.

## Nastavení

1. Nainstaluj backendové závislosti a spusť `python manage.py migrate`.
2. Na backendu nastav `FRONTEND_BASE_URL` na adresu testovacího frontendu.
   Nastav `STRIPE_TEST_PREMIUM_CZK` na testovací cenu v celých Kč a
   `STRIPE_TEST_SECRET_KEY` na testovací klíč Stripe s přístupem k Checkout.
3. V testovacím režimu Stripe nastav doručování události
   `checkout.session.completed` na `/api/users/premium/webhook/`. Pro lokální
   vývoj můžeš použít:

   ```powershell
   stripe listen --events checkout.session.completed --forward-to http://127.0.0.1:8000/api/users/premium/webhook/
   ```

4. Podpisový klíč konkrétního webhooku ulož do `STRIPE_TEST_WEBHOOK_SECRET`.
   Nastav `STRIPE_TEST_CHECKOUT_ENABLED=true` a restartuj backend.
5. Ověřeným Basic účtem otevři **Premium · testovací nákup**, dokonči platbu
   testovací kartou Stripe a ověř změnu typu účtu po doručení webhooku.

Přihlašovací údaje patří do prostředí backendu, například do tajné konfigurace
testovacího nasazení. Výchozí hodnota přepínače je `false`.

Backend vybírá cenu a přiřazuje objednávku přihlášenému uživateli. Ověří
podpis a čas webhooku, následně načte relaci přímo ze Stripe a zkontroluje
identifikátor, objednávku, částku, měnu, testovací režim a stav platby.
Aktivace účtu a uzavření objednávky probíhají v jedné transakci. Opakované
doručení stejného webhooku aktivaci nezopakuje.

[Stripe Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment?ui=full-page) ·
[Stripe test cards](https://docs.stripe.com/testing)
