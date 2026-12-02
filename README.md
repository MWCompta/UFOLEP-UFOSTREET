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
