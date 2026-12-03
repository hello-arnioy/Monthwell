# Monthwell

Monthwell tracks take-home income, essential and discretionary spending, savings, and investment contributions. Its monthly budget starts with a 50/30/20 split and adapts to essential costs, emergency savings, and high-interest debt. The dashboard also compares actual entries with the suggested targets.

In the hosted app, select **Connect Drive**, choose a folder you own, then select **Save month**. A spreadsheet named `Monthwell · YYYY-MM` holds the totals, suggested rule, and transaction ledger. Reopen a month using the month selector or **Load from Drive**. The browser holds a local draft and can export the transactions as CSV. BDT is the initial currency, and you can change it in **Budget inputs** before entering transactions.

For development, run `node scripts/preview.mjs` and open the printed address. Drive access is supplied by the private hosted site through the visitor’s connection. Run `node scripts/build.mjs` to build and validate the deployment bundle.
