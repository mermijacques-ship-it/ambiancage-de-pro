# Ambiançage de pro — F1 & MotoGP Anti-Spoiler

Application web mobile (**PWA Android** + **Widget compact** + **Carte de Noël QR**) conçue pour **Stouf** et **Jacques**, alimentée par un bot Python sans dépendance externe (stdlib pure).

## Fonctionnalités
- **Bouclier Anti-Spoiler indépendant F1 & MotoGP** : check-list `Qualifs / Sprint / Course` par Grand Prix.
- **Classements recalculés à la volée** (Pilotes & Constructeurs), en respectant les vraies règles (somme des deux pilotes en F1 ; meilleur pilote par séance en MotoGP).
- **Actus françaises filtrées** (Motorsport.com FR, Nextgen-Auto, GP Inside, Paddock-GP) : tout article publié après le début d'une séance non vue est masqué côté interface (avec bouton de révélation manuelle explicite).
- **Note sans spoiler « Est-ce que le GP vaut le coup ? »** (1,5 à 5 ★ + tags neutres, jamais de nom de pilote ni d'écurie).
- **Onglet Statistiques complet** (100 % anti-spoiler) : graphique SVG d'évolution des points, KPIs, focus Charles Leclerc `#16` (F1), duels coéquipiers, plus belles remontées, focus pilotes français, tableau triable.
- **Pronos Stouf vs Jacques** : Pole + Podium (`P1 / P2 / P3`), barème dévoilé uniquement après visionnage, fonctionnant immédiatement en local (et synchro temps réel optionnelle via Supabase).
- **Mode Démo 2026** : vraie saison 2026 complète (23 GP F1 + 22 GP MotoGP), avec les 3 derniers GP verrouillés par défaut pour tester l'application dès Noël en attendant mars 2027.

## Tester en local (PC + Android sur le même Wi-Fi)
```powershell
.\start_local.ps1            # Lance le serveur sur http://0.0.0.0:8080
.\start_local.ps1 -Refresh   # Rafraîchit d'abord les données F1/MotoGP/RSS
```

## Mettre en ligne gratuitement 24h/24 (GitHub Pages + GitHub Actions)
1. Crée un dépôt GitHub (ex. `ambiancage-de-pro`) et pousse ce dossier dessus.
2. Va dans **Settings → Pages → Build and deployment → Source : `GitHub Actions`**.
3. Lance manuellement le workflow **Update F1 & MotoGP Data and Deploy Pages** une première fois (onglet *Actions*).
4. Ouvre `carte-noel.html` sur ton PC, colle ton lien `https://<ton-pseudo>.github.io/ambiancage-de-pro/?player=stouf`, et imprime la carte avec le QR code !

## Installer sur Android & Widget
- **Appli plein écran (PWA)** : ouvre le lien dans Chrome → menu `⋮` → **Ajouter à l'écran d'accueil**.
- **Widget d'écran d'accueil** : utilise une appli gratuite de widget web (ex. *Web Widget* ou *KWGT*) pointant vers `https://<ton-pseudo>.github.io/ambiancage-de-pro/widget.html` (format 4×2).

## Activer la synchro automatique des Pronos (optionnel, 2 min, 0 action pour Stouf)
1. Crée un projet gratuit sur Supabase et exécute `supabase_schema.sql` dans **SQL Editor**.
2. Colle ton `url` et ta `anonKey` dans `web/js/config.js`, puis redéploie sur GitHub.
3. Stouf ouvre son raccourci `?player=stouf`, Jacques ouvre `?player=jacques` — les pronos se synchronisent tout seuls.

## Tests
```powershell
python -m unittest discover -s bot/tests -v
node --test web/tests/test_spoiler_engine.mjs
```
