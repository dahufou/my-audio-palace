# Suivi financier et épargne

Application React + Tailwind CSS autonome, sans serveur : les données restent dans le `localStorage` du navigateur.

```sh
cd finance-app
npm install
npm run dev      # développement
npm test         # tests
npm run build    # version de production dans dist/
```

## Import CSV

Colonnes attendues : `Date`, `Libellé`, `Montant` (négatif pour une dépense). Un exemple se trouve dans
`public/exemple-releve.csv`.

- Séparateur `;`, `,`, tabulation ou `|` ; encodage UTF-8 ou Windows-1252.
- Dates `JJ/MM/AAAA` ou `AAAA-MM-JJ` ; montants `1 234,56`, `1.234,56` ou `1,234.56`.
- Un libellé contenant « livret », « épargne », « PEL », etc. est proposé comme virement d'épargne.
- Les opérations déjà enregistrées sont décochées dans l'aperçu.

## Règles de calcul

- **Solde total** = compte courant + épargne. Un virement d'épargne ne le modifie pas.
- **Taux d'épargne mensuel** = (versements − retraits d'épargne) ÷ revenus du mois.
- Les montants sont stockés en centimes entiers.
