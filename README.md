# Plateforme de tournois UFOLEP

Application web de gestion de tournois UFOLEP (Next.js, Supabase, Tailwind).

## Développement

```bash
pnpm install
cp .env.example .env.local   # puis renseigner les variables
pnpm dev                     # serveur de développement
pnpm lint                    # ESLint
pnpm typecheck               # tsc --noEmit
pnpm test:unit               # tests unitaires (Vitest)
pnpm test:db                 # tests base de données
pnpm test:e2e                # tests de bout en bout (Playwright)
pnpm build                   # build de production
```

`pnpm test:db` démarre un PostgreSQL jetable (16 ou plus récent, sous `/usr/lib/postgresql/<version>/bin`) avec l'extension `pg_cron` : installer aussi le paquet `postgresql-<version>-cron` de la même version (par exemple `sudo apt-get install postgresql-16-cron`), sans quoi le script s'arrête avec « pg_cron introuvable ».
