# Suivi financier et épargne

Application React + Tailwind CSS avec un petit serveur Node sans dépendance. Les données sont enregistrées dans un
fichier sur votre serveur et accessibles depuis tous les appareils du réseau local, après saisie d'un mot de passe.

## Installer sur Debian

```sh
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/dahufou/my-audio-palace.git suivi-financier
cd suivi-financier
sudo bash deploy/install.sh
```

Le script demande un mot de passe puis affiche l'adresse à ouvrir. Il installe sa propre version de Node, sans toucher
à celle du système.

| Action | Commande |
| --- | --- |
| Mettre à jour | `git pull && sudo bash deploy/install.sh` |
| Changer le mot de passe (déconnecte tous les appareils) | `sudo bash deploy/install.sh --mot-de-passe` |
| Voir l'état | `systemctl status suivi-financier` |
| Voir les journaux | `journalctl -u suivi-financier -n 50` |

Le port et le dossier de sauvegarde se règlent dans `/etc/default/suivi-financier`, puis
`sudo systemctl restart suivi-financier`.

## Données et sauvegardes

- Données : `/var/lib/suivi-financier/donnees.json`.
- Une copie par jour dans `/var/lib/suivi-financier/sauvegardes`, les 60 dernières étant conservées. Pour qu'elles
  survivent à une panne de disque, placez `BACKUP_DIR` sur un autre disque.
- « Mes données » dans l'application permet de télécharger ou de restaurer une sauvegarde, y compris une copie
  quotidienne du serveur.

## Sécurité

La connexion se fait en HTTP : elle convient à un réseau domestique de confiance. N'ouvrez pas le port sur Internet ;
pour un accès à distance, passez par un VPN.

## Développer

```sh
npm install
npm run password # une seule fois
npm run server   # API sur le port 8420, données dans ./data
npm run dev      # interface, dans un second terminal
npm test
```

Node 22.18 ou plus récent est nécessaire.

## Import CSV

Colonnes attendues : `Date`, `Libellé`, `Montant` (négatif pour une dépense). Un exemple se trouve dans
`public/exemple-releve.csv`.

- Séparateur `;`, `,`, tabulation ou `|` ; encodage UTF-8 ou Windows-1252.
- Dates `JJ/MM/AAAA` ou `AAAA-MM-JJ` ; montants `1 234,56`, `1.234,56` ou `1,234.56`.
- Un libellé contenant « livret », « épargne », « PEL », etc. est proposé comme virement d'épargne.
- Les opérations déjà enregistrées sont décochées dans l'aperçu.

## Règles de calcul

- **Solde total** = comptes courants + épargne. Un virement d'épargne ne le modifie pas.
- **Taux d'épargne mensuel** = (versements − retraits d'épargne) ÷ revenus du mois.
- Les montants sont stockés en centimes entiers.

## Plusieurs comptes

- Chaque compte courant a son nom et son solde de départ. Le compte du relevé se choisit au moment de l'import.
- Un virement entre deux comptes n'est ni un revenu ni une dépense. À l'import, il est reconnu si l'autre compte
  contient une opération de montant opposé, à trois jours près, et si les deux libellés mentionnent un virement.

## Livrets et placements

- « Mon épargne » liste chaque livret avec son solde à une date donnée. Leurs relevés ne s'importent pas.
- Seuls les virements postérieurs à cette date modifient le solde. Pour ajouter des intérêts, il suffit de saisir le
  nouveau solde : ils ne comptent pas comme revenus.
- À l'import, le livret est déduit du libellé (nom du livret, « Livret A », « LDD », « PEL »…).
- Un objectif suit soit le solde entier d'un livret, soit les virements qu'on lui affecte.
- Les plafonds des livrets réglementés se trouvent dans `src/lib/types.ts`.
